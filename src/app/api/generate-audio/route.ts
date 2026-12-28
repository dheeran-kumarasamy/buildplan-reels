import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import os from 'os';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegStatic from 'ffmpeg-static';
import { v2 as cloudinary } from 'cloudinary';
import { clampDuration, evaluateDurationVariance } from '@/lib/workflowConfig';

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

export const maxDuration = 300;

// Prefer explicit FFMPEG_PATH (e.g., system ffmpeg in Docker), falling back to ffmpeg-static.
let resolvedFfmpegPath = process.env.FFMPEG_PATH || (ffmpegStatic as string);
if (!process.env.FFMPEG_PATH && resolvedFfmpegPath && resolvedFfmpegPath.includes('ROOT')) {
  const ffmpegBinary = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  resolvedFfmpegPath = path.join(process.cwd(), 'node_modules', 'ffmpeg-static', ffmpegBinary);
}

if (resolvedFfmpegPath) {
  ffmpeg.setFfmpegPath(resolvedFfmpegPath);
}

export async function POST(req: Request) {
  let tempDir = '';
  try {
    const body = await req.json();
    let text: string = body.text || '';
    const globalSpeed = parseFloat(body.globalSpeed) || 1.0;
    const targetDuration = body.targetDuration ? clampDuration(body.targetDuration) : null;

    if (!text) {
      return NextResponse.json({ error: 'Text is required' }, { status: 400 });
    }

    const apiKey = process.env.ELEVENLABS_API_KEY;
    const voiceId = process.env.ELEVENLABS_VOICE_ID;
    if (!apiKey || !voiceId) {
      throw new Error('ElevenLabs keys missing (ELEVENLABS_API_KEY / ELEVENLABS_VOICE_ID).');
    }

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'elevenlabs-native-'));

    // --- PRE-PROCESS TEXT ---
    // 1. Remove ALL UI section headers (e.g., THE HOOK:, EXPLANATION:, PROBLEM SETUP:)
    text = text.replace(/^[A-Z0-9\s]+:/gm, '').trim();

    // 2. Strip manual emotion/pause brackets and XML tags so they are never spoken literally.
    text = text.replace(/\[.*?\]/g, '');
    text = text.replace(/<break[^>]*\/?>/gi, ' ');
    text = text.replace(/<\/?emphasis>/gi, '');

    // 3. Remove excessive whitespace that might confuse the parser
    text = text.replace(/\s+/g, ' ').trim();

    // --- ELEVENLABS NATIVE WITH-TIMESTAMPS API CALL ---
    const modelId = process.env.ELEVENLABS_MODEL_ID || 'eleven_v3';
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/with-timestamps`, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'xi-api-key': apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        text,
        model_id: modelId,
        voice_settings: {
          stability: 0.5
        }
      })
    });

    if (!response.ok) {
      throw new Error(`ElevenLabs error (${response.status}): ${await response.text()}`);
    }

    const data = await response.json();
    const audioBase64: string = data.audio_base64;
    const alignment = data.alignment || {
      characters: [] as string[],
      character_start_times_seconds: [] as number[],
      character_end_times_seconds: [] as number[],
    };

    // --- PARSE ALIGNMENT INTO SENTENCES ---
    const timestamps: Array<{ text: string; start: number; end: number; marker: string }> = [];
    let currentText = '';
    let currentStart = -1;

    for (let i = 0; i < alignment.characters.length; i++) {
      const char = alignment.characters[i];
      const startSec = Number(alignment.character_start_times_seconds[i] ?? 0);
      const endSec = Number(alignment.character_end_times_seconds[i] ?? startSec);

      if (currentStart === -1 && char.trim() !== '') {
        currentStart = startSec;
      }

      currentText += char;

      const isPunctuation = ['.', '!', '?', '\n'].includes(char);
      const isEnd = i === alignment.characters.length - 1;
      const nextIsSpaceOrEnd = isEnd || [' ', '\n'].includes(alignment.characters[i + 1]);

      if ((isPunctuation && nextIsSpaceOrEnd) || isEnd) {
        if (currentText.trim() !== '') {
          const safeStart = currentStart === -1 ? 0 : currentStart;
          timestamps.push({
            text: currentText.trim(),
            start: parseFloat((safeStart / globalSpeed).toFixed(2)),
            end: parseFloat((endSec / globalSpeed).toFixed(2)),
            marker: 'default'
          });
        }
        currentText = '';
        currentStart = -1;
      }
    }

    // --- SAVE AND PROCESS AUDIO VIA FFMPEG ---
    const rawMp3Path = path.join(tempDir, 'raw.mp3');
    const finalMp3Path = path.join(tempDir, 'final.mp3');

    fs.writeFileSync(rawMp3Path, Buffer.from(audioBase64, 'base64'));

    let ffmpegDurationSeconds: number | null = null;
    await new Promise((resolve, reject) => {
      ffmpeg(rawMp3Path)
        .audioFilter([
          `atempo=${globalSpeed.toFixed(4)}`,
          'loudnorm=I=-16:TP=-1.5:LRA=11'
        ])
        .audioBitrate('128k')
        .on('stderr', (line: string) => {
          const match = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
          if (match) {
            const parsed =
              Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
            if (Number.isFinite(parsed) && parsed > 0) {
              ffmpegDurationSeconds = parsed;
            }
          }
        })
        .on('end', resolve)
        .on('error', reject)
        .save(finalMp3Path);
    });

    const rawEndTimes: number[] = Array.isArray(alignment.character_end_times_seconds)
      ? alignment.character_end_times_seconds
      : [];
    const alignmentDurationScaled =
      rawEndTimes.length > 0 ? Number(rawEndTimes[rawEndTimes.length - 1]) / globalSpeed : null;
    const lastTimestampEnd =
      timestamps.length > 0 ? timestamps[timestamps.length - 1].end : null;
    const actualDurationRaw =
      (Number.isFinite(alignmentDurationScaled) && alignmentDurationScaled! > 0
        ? alignmentDurationScaled
        : null) ??
      ffmpegDurationSeconds ??
      lastTimestampEnd ??
      0;
    const actualDuration = Number(actualDurationRaw.toFixed(1));
    const durationVariance =
      targetDuration && actualDuration > 0
        ? evaluateDurationVariance(targetDuration, actualDuration)
        : null;

    const finalBuffer = fs.readFileSync(finalMp3Path);

    // Upload to Cloudinary
    const audioUrl = await new Promise<string>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        { resource_type: 'video', folder: 'ohub_reels_audio' },
        (error, result) => {
          if (error) return reject(error);
          if (result) return resolve(result.secure_url);
          reject(new Error('Unknown Cloudinary error'));
        }
      );
      uploadStream.end(finalBuffer);
    });

    return NextResponse.json({
      success: true,
      audioUrl,
      timestamps,
      actualDuration,
      targetDuration,
      durationVariance,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Audio Generation Error:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  } finally {
    if (tempDir) {
      try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
    }
  }
}
