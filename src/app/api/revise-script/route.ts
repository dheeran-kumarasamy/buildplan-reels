import { NextResponse } from 'next/server';
import { generateTextWithFallback } from '@/lib/gemini';
import {
  clampDuration,
  countSpokenWords,
  getLanguageOption,
  getProductOption,
  getTargetWordRange,
} from '@/lib/workflowConfig';

export async function POST(req: Request) {
  try {
    const { script, prompt, targetDuration, product, language } = await req.json();

    if (!script) {
      return NextResponse.json({ error: 'Script is required' }, { status: 400 });
    }

    const languageOption = getLanguageOption(language);
    const durationNum = targetDuration ? clampDuration(targetDuration) : null;
    const wordRange = durationNum ? getTargetWordRange(durationNum, languageOption.id) : null;
    const productOption = getProductOption(product);

    const geminiPrompt = `
You are an expert short-form video scriptwriter${productOption ? ` for ${productOption.name}` : ''}.
${productOption ? `PRODUCT CONTEXT (CRITICAL): Write strictly for ${productOption.name} — do NOT add medical, baby, pediatric, or Dr. Kiran references.\n${productOption.promptContext}\n` : ''}
LANGUAGE (STRICT — MANDATORY): ${languageOption.label}. ${languageOption.scriptInstruction}
Here is the current working script:
"""
${script}
"""

=== TASK ===
The user has requested the following revision/enhancement:
"${prompt}"

${durationNum && wordRange ? `DURATION TARGET (STRICT): Keep the final spoken narration within ${wordRange.min}–${wordRange.max} words (aim near ${wordRange.midpoint} words) to fit a ${durationNum}-second video.` : ''}

Rewrite the script to apply these changes perfectly. 
Keep all emotion markers like [excited_surprised], [serious], [concerned], [urgent], [informative], [reassuring], [instructive], [neutral] intact or add them where appropriate based on the changes.
Keep the script strictly in ${languageOption.label}. Do not add any conversational text or markdown blocks, just return the raw text of the revised script.
`;

    let revisedScript = (await generateTextWithFallback({
      prompt: geminiPrompt,
    })).trim();
    
    // Cleanup markdown
    revisedScript = revisedScript.replace(/```/g, '').trim();
    const wordCount = countSpokenWords(revisedScript);

    return NextResponse.json({ success: true, revisedScript, wordCount });
  } catch (error: any) {
    console.error('Error revising script:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
