import { NextResponse } from 'next/server';
import {
  ALLOWED_AVATAR_ENGINES,
  clampDuration,
  type HeyGenEngineType,
} from '@/lib/workflowConfig';

export const maxDuration = 800;

export async function POST(req: Request) {
  try {
    const { audioUrl, selectedAvatar, avatarEngine, targetDuration, actualDuration } = await req.json();

    if (!audioUrl) {
      return NextResponse.json({ error: 'Missing audioUrl' }, { status: 400 });
    }

    const heygenApiKey = process.env.HEYGEN_API_KEY;

    // Map the selected string to specific environment variables
    const avatarEnvMap: Record<string, string | undefined> = {
      "Casual": process.env.HEYGEN_AVATAR_ID_CASUAL,
      "Scrub": process.env.HEYGEN_AVATAR_ID_SCRUB,
      "Formal": process.env.HEYGEN_AVATAR_ID_FORMAL,
      "Studio": process.env.HEYGEN_AVATAR_ID_STUDIO,
    };

    // Use the specific ID if it exists, otherwise fallback to the default ID
    const heygenAvatarId = (selectedAvatar ? avatarEnvMap[selectedAvatar] : null)
      || process.env.NEXT_PUBLIC_HEYGEN_AVATAR_ID
      || process.env.HEYGEN_AVATAR_ID;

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
