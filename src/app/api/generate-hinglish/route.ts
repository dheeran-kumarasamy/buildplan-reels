import { NextResponse } from 'next/server';
import { generateTextWithFallback } from '@/lib/gemini';
import { MASTER_PROMPT } from '@/lib/masterPrompt';
import {
  clampDuration,
  countSpokenWords,
  estimateDurationSecondsFromWords,
  getLanguageOption,
  getProductOption,
  getTargetWordRange,
} from '@/lib/workflowConfig';

export async function POST(req: Request) {
  try {
    const { englishScript, topic, targetDuration, product, language } = await req.json();

    if (!englishScript) {
      return NextResponse.json({ error: 'English Script is required' }, { status: 400 });
    }

    const languageOption = getLanguageOption(language);
    const durationNum = clampDuration(targetDuration, 45);
    const wordRange = getTargetWordRange(durationNum, languageOption.id);
    const productOption = getProductOption(product);

    // If pure English is requested, return the script directly without translating.
    if (languageOption.id === 'en') {
      const computedWords = countSpokenWords(englishScript);
      return NextResponse.json({
        success: true,
        script: {
          topic: topic || '',
          template: 'Auto',
          hookType: 'A',
          severity: 'everyday',
          wordCount: computedWords,
          targetDuration: durationNum,
          estimatedDuration: `${estimateDurationSecondsFromWords(computedWords, 'en')} sec`,
          hasCTA: true,
          language: 'en',
          fullScript: englishScript,
        },
      });
    }

    const isHinglish = languageOption.id === 'en-hi';
    const baseStyleGuide = isHinglish && !productOption ? `${MASTER_PROMPT}\n` : '';

    const geminiPrompt = `${baseStyleGuide}
=== SELECTED LANGUAGE (STRICT — MANDATORY) ===
Language: ${languageOption.label} (${languageOption.description})
${languageOption.scriptInstruction}

${productOption ? `=== SELECTED PRODUCT (CRITICAL) ===\n${productOption.promptContext}\nIgnore any pediatric, medical, baby, or Dr. Kiran references. Write strictly for ${productOption.name}.\n` : ''}

=== TASK ===
Adapt the following English script into ${languageOption.label} for a short-form video voiceover.
Original Topic: "${topic || ''}"

DURATION TARGET (STRICT):
The adapted narration MUST target ${durationNum} seconds when spoken aloud in ${languageOption.label}.
Keep spoken words (excluding uppercase section headers, bracketed cues, and XML tags) strictly within ${wordRange.min}–${wordRange.max} words (aim near ${wordRange.midpoint} words).

FORMATTING:
- Separate sections with uppercase headers followed by a colon (e.g., "THE HOOK:", "PROBLEM SETUP:", "EXPLANATION:", "SOLUTION:", "CLOSE:").
- Optionally place approved emotion cues in square brackets where helpful: [excited_surprised], [serious], [concerned], [urgent], [informative], [reassuring], [instructive], [neutral].

Base English Script:
${englishScript}

OUTPUT FORMAT (return ONLY strictly valid JSON, no markdown code blocks):
{
  "topic": "${(topic || '').replace(/"/g, '\\"')}",
  "template": "template name",
  "hookType": "A | B | C",
  "severity": "everyday | serious",
  "wordCount": ${wordRange.midpoint},
  "estimatedDuration": "${durationNum} sec",
  "hasCTA": true,
  "fullScript": "complete adapted script text in ${languageOption.label}"
}`;

    let text = await generateTextWithFallback({
      prompt: geminiPrompt,
      generationConfig: { responseMimeType: "application/json" },
    });

    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      text = match[0];
    } else {
      text = text.replace(/```json/g, '').replace(/```/g, '').trim();
    }

    const finalScript = JSON.parse(text);
    const computedWords = countSpokenWords(finalScript.fullScript || '');
    finalScript.wordCount = computedWords;
    finalScript.targetDuration = durationNum;
    finalScript.language = languageOption.id;
    finalScript.estimatedDuration = `${estimateDurationSecondsFromWords(computedWords, languageOption.id)} sec`;

    return NextResponse.json({ success: true, script: finalScript });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    console.error('Error adapting script language:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
