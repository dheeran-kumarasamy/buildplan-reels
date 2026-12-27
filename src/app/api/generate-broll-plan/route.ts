import { NextResponse } from 'next/server';
import { generateTextWithFallback } from '@/lib/gemini';
import fs from 'fs';
import path from 'path';
import {
  clampDuration,
  getBrollTimingBounds,
  getLanguageOption,
  getProductOption,
} from '@/lib/workflowConfig';

interface BrollClip {
  start_second: number;
  end_second: number;
  duration_seconds: number;
  media_type: 'video' | 'image';
  scene: string;
  veo_prompt: string;
  negative_prompt: string;
  caption_text: string | null;
}

export async function POST(req: Request) {
  try {
    const {
      script,
      timestamps,
      actualDuration,
      targetDuration,
      brollFrequency,
      editorInstructions,
      product,
      language,
    } = await req.json();

    if (!script) {
      return NextResponse.json({ error: 'Missing script' }, { status: 400 });
    }

    const lastTimestampEnd =
      Array.isArray(timestamps) && timestamps.length > 0
        ? Number(timestamps[timestamps.length - 1]?.end)
        : NaN;
    const clampedTarget = targetDuration ? clampDuration(targetDuration) : null;
    const parsedActual = Number(actualDuration);
    const effectiveActualDuration = Number(
      (
        Number.isFinite(parsedActual) && parsedActual > 0
          ? parsedActual
          : Number.isFinite(lastTimestampEnd) && lastTimestampEnd > 0
            ? lastTimestampEnd
            : clampedTarget ?? 45
      ).toFixed(1)
    );

    const bounds = getBrollTimingBounds(effectiveActualDuration);
    const productOption = getProductOption(product);
    const languageOption = getLanguageOption(language);
    const frequency = brollFrequency || 'Standard';

    const frequencyGuidance: Record<string, string> = {
      Minimal: 'Target ~20-25% B-roll coverage (fewer, higher-impact clips).',
      Standard: 'Target ~35-45% B-roll coverage (balanced avatar and visual cutaways).',
      High: 'Target ~50-65% B-roll coverage (frequent visual cutaways for high pacing).',
    };

    // Read the Creative Director prompt
    const promptPath = path.join(process.cwd(), 'public', 'dr_kiran_creative_director_promptv2.md');
    let systemInstruction = '';
    try {
      systemInstruction = fs.readFileSync(promptPath, 'utf-8');
    } catch {
      console.warn("Could not find dr_kiran_creative_director_promptv2.md in public folder. Using default prompt.");
      systemInstruction = "You are the Creative Director. Output the edit_timeline JSON.";
    }

    // Override any hardcoded 46s CTA cutoff with dynamic duration bounds.
    systemInstruction += `

DYNAMIC DURATION RULES (OVERRIDE ANY HARDCODED 46-SECOND LIMIT ABOVE):
- Original selected target duration: ${clampedTarget ? `${clampedTarget} seconds` : 'Not specified'}
- Actual approved voice narration duration: ${effectiveActualDuration} seconds (USE THIS as the timeline length!)
- First B-roll must start by second ${bounds.firstClipLatestStart}
- NO B-roll after second ${bounds.lastClipLatestEnd} (reserve the final ${bounds.ctaReserveSeconds}s as avatar-only CTA zone)
- Every clip's start_second must be >= 0 and end_second must be <= ${bounds.lastClipLatestEnd}
- B-roll density preference (${frequency}): ${frequencyGuidance[frequency] || frequencyGuidance.Standard}
${productOption ? `- ${productOption.promptContext}` : ''}
${editorInstructions ? `- Editor instructions (MUST follow): ${editorInstructions}` : ''}

CRITICAL INSTRUCTION: Your entire response must be a SINGLE valid JSON array. Do not include markdown code blocks, do not include the human-readable shot map, just pure JSON array.
Use this format exactly:
[
  {
    "start_second": 4,
    "end_second": 9,
    "duration_seconds": 5,
    "media_type": "video",
    "scene": "plain English — what the shot shows",
    "veo_prompt": "full Indian B-roll prompt goes here",
    "negative_prompt": "cartoon, CGI, 3D render, illustration, Western-looking baby, pale skin, blonde hair, blue eyes, studio lighting, ring light, bright white walls, IKEA-style furniture, stock photo aesthetic, watermark, text in frame, logo, distorted hands, extra fingers, hospital white room, smiling when context is serious",
    "caption_text": "${languageOption.captionInstruction}"
  }
]`;

    const userPrompt = `Generate the B-Roll cut list and edit_timeline JSON for the following script:\n\n${script}
    
Target video duration: ${clampedTarget ? `${clampedTarget}s` : 'N/A'}
Actual voice narration duration: ${effectiveActualDuration}s
Latest allowed B-roll end time: ${bounds.lastClipLatestEnd}s

Here is the exact mathematically calculated audio timeline for the script (in seconds).
You MUST use these exact 'start' and 'end' values when assigning B-rolls to specific sentences so they sync perfectly:
${timestamps ? JSON.stringify(timestamps, null, 2) : "No precise timestamps available."}`;

    const responseText = await generateTextWithFallback({
      prompt: userPrompt,
      systemInstruction,
      generationConfig: {
        responseMimeType: "application/json",
      },
    });
    
    let rawPlan: unknown;
    try {
      rawPlan = JSON.parse(responseText);
    } catch {
      console.error("Failed to parse JSON from Creative Director:", responseText);
      throw new Error("Creative Director did not return valid JSON");
    }

    const rawItems: Array<Record<string, unknown>> = Array.isArray(rawPlan)
      ? rawPlan
      : rawPlan && typeof rawPlan === 'object' && Array.isArray((rawPlan as { broll?: unknown[] }).broll)
        ? ((rawPlan as { broll: Array<Record<string, unknown>> }).broll)
        : rawPlan && typeof rawPlan === 'object'
          ? [rawPlan as Record<string, unknown>]
          : [];

    const validatedPlan: BrollClip[] = rawItems
      .map((item) => {
        const rawStart = Number(item.start_second ?? item.start ?? 0);
        const rawEnd = Number(item.end_second ?? item.end ?? 0);
        if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) return null;

        const start = Math.max(0, Math.min(bounds.lastClipLatestEnd, Number(rawStart.toFixed(1))));
        const end = Math.max(start, Math.min(bounds.lastClipLatestEnd, Number(rawEnd.toFixed(1))));
        if (end - start < 0.5) return null;

        return {
          start_second: start,
          end_second: end,
          duration_seconds: Number((end - start).toFixed(1)),
          media_type: item.media_type === 'image' ? 'image' : 'video',
          scene: String(item.scene ?? ''),
          veo_prompt: String(item.veo_prompt ?? item.prompt ?? ''),
          negative_prompt: String(item.negative_prompt ?? ''),
          caption_text: item.caption_text ? String(item.caption_text) : null,
        };
      })
      .filter((clip): clip is BrollClip => clip !== null)
      .sort((a, b) => a.start_second - b.start_second);

    return NextResponse.json({
      success: true,
      plan: validatedPlan,
      actualDuration: effectiveActualDuration,
      targetDuration: clampedTarget,
      ctaCutoffSecond: bounds.lastClipLatestEnd,
    });

  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Creative Director Error:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
