import { NextResponse } from 'next/server';
import {
  ALLOWED_AVATAR_ENGINES,
  clampDuration,
  type HeyGenEngineType,
} from '@/lib/workflowConfig';

export const maxDuration = 800;

export async function POST(req: Request) {
  try {
    const { audioUrl, selectedAvatar, avatarEngine, targetDuration, actualDuration, product } = await req.json();

    if (!audioUrl) {
      return NextResponse.json({ error: 'Missing audioUrl' }, { status: 400 });
    }

    const heygenApiKey = process.env.HEYGEN_API_KEY;

    const normalizedProduct =
      product === 'buildohub' || product === 'planohub' ? product : null;
    const productKey = normalizedProduct ? normalizedProduct.toUpperCase() : null;
    const normalizedLook = typeof selectedAvatar === 'string' ? selectedAvatar.trim().toLowerCase() : '';
    // Map legacy "scrub" look name to "site" while keeping legacy env var fallback.
    const lookKey =
      normalizedLook === 'casual' || normalizedLook === 'formal' || normalizedLook === 'studio'
        ? normalizedLook.toUpperCase()
        : normalizedLook === 'site' || normalizedLook === 'scrub'
          ? 'SITE'
          : null;

    // Precedence: product+look -> product default -> global look (incl. legacy SCRUB) -> global default
    const candidateAvatarIds: Array<string | undefined> = [];
    if (productKey && lookKey) {
      candidateAvatarIds.push(process.env[`HEYGEN_AVATAR_ID_${productKey}_${lookKey}`]);
      if (lookKey === 'SITE') {
        candidateAvatarIds.push(process.env[`HEYGEN_AVATAR_ID_${productKey}_SCRUB`]);
      }
    }
    if (productKey) {
      candidateAvatarIds.push(process.env[`HEYGEN_AVATAR_ID_${productKey}`]);
    }
    if (lookKey) {
      candidateAvatarIds.push(process.env[`HEYGEN_AVATAR_ID_${lookKey}`]);
      if (lookKey === 'SITE') {
        candidateAvatarIds.push(process.env.HEYGEN_AVATAR_ID_SCRUB);
      }
    }
    candidateAvatarIds.push(
      process.env.NEXT_PUBLIC_HEYGEN_AVATAR_ID,
      process.env.HEYGEN_AVATAR_ID,
    );

    const heygenAvatarId = candidateAvatarIds.find((id) => Boolean(id && id.trim()))?.trim();

    if (!heygenApiKey || !heygenAvatarId) {
      return NextResponse.json({ error: 'HeyGen API Key or Avatar ID missing' }, { status: 500 });
    }

    // Step 1: Submit generation request via HeyGen v3 API
    const requestedEngine = typeof avatarEngine === 'string' ? avatarEngine : '';
    const envEngine = process.env.HEYGEN_AVATAR_ENGINE || 'heygen-avatar-6';
    const engineType: HeyGenEngineType = ALLOWED_AVATAR_ENGINES.has(requestedEngine as HeyGenEngineType)
      ? (requestedEngine as HeyGenEngineType)
      : ALLOWED_AVATAR_ENGINES.has(envEngine as HeyGenEngineType)
        ? (envEngine as HeyGenEngineType)
        : 'heygen-avatar-6';
    const generateRes = await fetch('https://api.heygen.com/v3/videos', {
      method: 'POST',
      headers: {
        'X-Api-Key': heygenApiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'avatar',
        avatar_id: heygenAvatarId,
        engine: { type: engineType },
        audio_url: audioUrl,
        aspect_ratio: '9:16',
        resolution: '1080p',
      }),
    });

    const generateData = await generateRes.json();
    if (!generateRes.ok || generateData.error || !generateData.data?.video_id) {
      throw new Error(
        generateData.error?.message
        || generateData.message
        || `Failed to submit HeyGen video generation (${generateRes.status})`
      );
    }

    const videoId = generateData.data.video_id;

    // Step 2: Poll GET /v3/videos/{video_id} until completed (up to ~5 mins)
    let videoUrl: string | null = null;
    let attempts = 0;
    const maxAttempts = 60; // 60 * 5s = 5 minutes

    while (attempts < maxAttempts) {
      await new Promise(resolve => setTimeout(resolve, 5000));

      const statusRes = await fetch(`https://api.heygen.com/v3/videos/${videoId}`, {
        method: 'GET',
        headers: {
          'X-Api-Key': heygenApiKey,
        },
      });

      const statusData = await statusRes.json();
      if (!statusRes.ok) {
        throw new Error(
          statusData.error?.message
          || statusData.message
          || `HeyGen status check failed (${statusRes.status})`
        );
      }

      const status = statusData.data?.status;
      if (status === 'completed') {
        videoUrl = statusData.data.video_url;
        break;
      } else if (status === 'failed') {
        throw new Error(
          statusData.data?.failure_message
          || statusData.data?.failure_code
          || 'HeyGen video generation failed'
        );
      }

      attempts++;
    }

    if (!videoUrl) {
      throw new Error('HeyGen video generation timed out');
    }

    return NextResponse.json({
      success: true,
      avatarVideoUrl: videoUrl,
      avatarEngine: engineType,
      targetDuration: targetDuration ? clampDuration(targetDuration) : null,
      actualDuration: Number.isFinite(Number(actualDuration)) ? Number(actualDuration) : null,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('HeyGen API Error:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
