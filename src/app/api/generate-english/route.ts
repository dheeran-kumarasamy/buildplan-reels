import { NextResponse } from 'next/server';
import { generateTextWithFallback } from '@/lib/gemini';
import { RESEARCH_DOC } from '@/lib/researchDoc';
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
    const { topic, forceTemplate, targetDuration, revisionNotes, product, language } = await req.json();

    if (!topic) {
      return NextResponse.json({ error: 'Topic is required' }, { status: 400 });
    }

    const languageOption = getLanguageOption(language);
    const durationNum = clampDuration(targetDuration, 45);
    const wordRange = getTargetWordRange(durationNum, languageOption.id);
    const productOption = getProductOption(product);

    const geminiPrompt = productOption
      ? `You are an expert short-form Instagram Reels scriptwriter.

=== SELECTED PRODUCT (CRITICAL) ===
${productOption.promptContext}

=== TASK ===
Topic: "${topic}"
Write a high-retention, structured short-form reel script in English strictly aligned with ${productOption.name}'s domain. Do NOT mention medical, baby, pediatric, or parenting advice.
${forceTemplate
  ? `CRITICAL: Follow the "${forceTemplate}" format structure.`
  : `Choose the best format from: Warning / Red Flag, Myth vs Fact, The 3 Mistakes, Case Study / Transformation, Quick Hack / DIY, Q&A Session, or Behind the Scenes.`
}

${revisionNotes ? `USER REVISION NOTES (CRITICAL): "${revisionNotes}". Apply these instructions exactly.` : ''}

STRUCTURE:
- THE HOOK (first 3 seconds — scroll-stopper)
- PROBLEM SETUP (quick relatable pain point)
- EXPLANATION (core insight, proof, or numbered points)
- SOLUTION (practical, actionable takeaway)
- CLOSE (strong Share/Save/Follow CTA)

DURATION TARGET (STRICT):
The final spoken narration must target exactly ${durationNum} seconds.
Target word count: ${wordRange.min}–${wordRange.max} spoken words (aim around ${wordRange.midpoint} words, excluding section headers).
Do NOT pad with fluff or exceed the upper bound.

OUTPUT FORMAT:
Return ONLY a strictly valid JSON object matching this exact structure (do NOT wrap in markdown \`\`\`json):
{
  "chosenTemplate": "Name of the template used",
  "reasoning": "1 sentence explaining why this template fits the topic.",
  "englishScript": "The raw script text separated by uppercase section headers (e.g., THE HOOK:, PROBLEM SETUP:, EXPLANATION:, SOLUTION:, CLOSE:)."
}`
      : `${RESEARCH_DOC}
    
=== TASK ===
You are an expert scriptwriter for Buildohub and Planohub short-form videos.
Topic: "${topic}"

Your task is to generate a highly engaging, structural reel script in English based on the Research Document.
${forceTemplate 
  ? `CRITICAL: You MUST strictly use the "${forceTemplate}" template structure from the Research Doc.` 
  : `First, choose the most appropriate template from the 7 templates listed in the Research Doc for this topic.`
}

${revisionNotes ? `USER REVISION NOTES (CRITICAL): The user requested the following changes to the script: "${revisionNotes}". You MUST apply these instructions exactly.` : ``}

DURATION TARGET (STRICT):
The final spoken narration must target exactly ${durationNum} seconds.
Target word count: ${wordRange.min}–${wordRange.max} spoken words (aim around ${wordRange.midpoint} words, excluding section headers).
Do NOT pad with fluff or exceed the upper bound. Compress or expand depth naturally to fit ${durationNum} seconds.

Write the script entirely in English. 

OUTPUT FORMAT:
Return ONLY a strictly valid JSON object matching this exact structure (do NOT wrap in markdown \`\`\`json):
{
  "chosenTemplate": "Name of the template used",
  "reasoning": "1 sentence explaining why this template and tone fits the topic perfectly.",
  "englishScript": "The raw script text separated by the section headers (e.g., THE HOOK, EXPLANATION, etc). Do not use JSON for the script itself, just a single formatted string with line breaks."
}
`;

    let text = (await generateTextWithFallback({
      prompt: geminiPrompt,
      generationConfig: { responseMimeType: "application/json" },
    })).trim();
    
    // Clean up potential markdown formatting and conversational text
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      text = match[0];
    } else {
      text = text.replace(/```json/g, '').replace(/```/g, '').trim();
    }
    
    const parsed = JSON.parse(text);
    const computedWords = countSpokenWords(parsed.englishScript || '');

    return NextResponse.json({ 
      success: true, 
      chosenTemplate: parsed.chosenTemplate,
      reasoning: parsed.reasoning,
      englishScript: parsed.englishScript,
      wordCount: computedWords,
      estimatedDuration: `${estimateDurationSecondsFromWords(computedWords, 'en')} sec`,
      targetDuration: durationNum,
      language: languageOption.id,
    });
  } catch (error: any) {
    console.error('Error generating english script:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
