import { NextResponse } from 'next/server';
import { generateTextWithFallback } from '@/lib/gemini';
import { RESEARCH_DOC } from '@/lib/researchDoc';
import {
  clampDuration,
  getLanguageOption,
  getProductOption,
  getTargetWordRange,
} from '@/lib/workflowConfig';

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const query = url.searchParams.get('query') || '';
    const product = getProductOption(url.searchParams.get('product'));
    const language = getLanguageOption(url.searchParams.get('language'));
    const durationParam = url.searchParams.get('duration');
    const selectedDuration = durationParam ? clampDuration(durationParam) : null;
    const wordRange = selectedDuration ? getTargetWordRange(selectedDuration, language.id) : null;
    const currentMonth = new Date().toLocaleString('default', { month: 'long', year: 'numeric' });
    
    const prompt = product
      ? `You are a short-form Instagram Reels strategist specializing in high-retention educational reels.

=== SELECTED PRODUCT (CRITICAL) ===
${product.promptContext}

=== CONTEXT ===
Current month/year: ${currentMonth} (India market context where relevant).
Video narration language: ${language.label} (${language.description}). Write topic titles in clear English so they are easy to review, angled for ${language.label}-speaking audiences.
${selectedDuration && wordRange ? `Target video duration: ${selectedDuration} seconds (~${wordRange.min}-${wordRange.max} spoken words). Scope each topic so it can be explained sharply within ${selectedDuration} seconds.` : ''}
${query ? `The user wants topics angled around: "${query}". Generate 3 specific, high-retention reel angles connecting "${query}" strictly to ${product.name}'s domain.` : `Generate 3 distinct, high-retention, practical reel topics strictly relevant to ${product.name}'s target audience.`}

STRICT RULE: Every single topic, example, and reasoning point MUST be 100% about ${product.name}'s domain. NEVER suggest medical, baby, pediatric, or parenting topics.

Choose each topic's template from these 7 formats:
- Warning / Red Flag (Hook: Type B, Close: ALWAYS Share CTA)
- Myth vs Fact (Hook: Type A or B, Close: Share CTA if high-stakes, else Save/Follow CTA)
- The 3 Mistakes (Hook: Type B, Close: Share CTA if costly, else Save CTA)
- Case Study / Transformation (Hook: Type B, Close: ALWAYS Share CTA)
- Quick Hack / DIY (Hook: Type A, Close: Save / Try-this CTA)
- Q&A Session (Hook: Type A, Close: Reassuring / Follow CTA)
- Behind the Scenes (Hook: Type C, Close: Reflective / Follow CTA)

Requirements:
1. Provide exactly 3 short, punchy topic ideas (maximum 1 sentence each).
2. Provide reasoning mapping "perfectForYou" (array of 2-3 points specific to ${product.name}'s audience) and "audienceWantsThis" (1-2 sentences).
3. Output exact "primaryTemplate", optional "secondaryTemplate" (or null), "hookType", "closeType", and "templateReasoning".
4. ${selectedDuration ? `Set "suggestedDuration" to "${selectedDuration}".` : 'Suggest a target duration in seconds from "30", "45", "60", or "90".'}
5. Return ONLY a valid JSON array of 3 objects. Do NOT wrap in markdown blocks.

Output Format:
[
  {
    "topic": "Stop losing 10% on steel orders: 3 supplier quotes aren't enough",
    "reasoning": {
      "perfectForYou": ["...", "..."],
      "audienceWantsThis": "..."
    },
    "primaryTemplate": "The 3 Mistakes",
    "secondaryTemplate": null,
    "templateReasoning": "Calls out common buyer errors with high financial impact.",
    "hookType": "Type B",
    "closeType": "Share CTA",
    "suggestedDuration": "${selectedDuration ?? 45}"
  }
]`
      : `${RESEARCH_DOC}

=== TASK ===
Based on the research document above and the current date/season in India (${currentMonth}), generate 3 highly viral reel topics for Dr. Kiran.
${selectedDuration && wordRange ? `SELECTED VIDEO DURATION:\nThe user targets a ${selectedDuration}-second video (~${wordRange.min}-${wordRange.max} spoken words). Tailor topic scope and complexity so it fits comfortably inside ${selectedDuration} seconds.` : ''}
${query ? `The user is interested in the broad topic: "${query}". Generate 3 specific, highly viral angles/hooks specifically related to this topic.` : `Pick topics from Tier 1 or Tier 2 that are most relevant to the current season (e.g., summer heat, monsoon prep, seasonal illnesses) or universally highly viral (e.g., safety warnings).`}

CRITICAL STEP: For EACH topic, you MUST run this 4-step analysis to determine the exact template mapping.

STEP 1 — Topic Analysis
Before recommending a template, analyze the topic on these 4 dimensions:
1. DANGER LEVEL: High (risk to baby's life/health) or Low (everyday/reassurance).
2. TOPIC TYPE: Myth, Story, Signs, Action, Tip, or Question.
3. EMOTIONAL TONE: Urgent, Curious, Reassuring, or Inspiring.
4. CTA TYPE: Share, Save, or None.

STEP 2 — Template Decision Tree
Use this exact logic to recommend the Primary template:
- IF danger level HIGH AND topic type ACTION/SIGNS -> Warning / Red Flag
- IF common wrong belief AND topic type MYTH -> Myth vs Fact
- IF 3 wrong parent actions AND topic type ACTION -> The 3 Mistakes
- IF real patient case AND danger HIGH AND topic type STORY -> Patient Transformation
- IF simple one-step fix AND danger LOW AND topic type TIP -> Quick Hack / DIY
- IF direct parent question AND starts with Doctor/Kya/Kab/Kitna/Kyun -> Q&A Session
- IF doctor's experience/insight AND danger LOW -> Behind the Scenes

STEP 3 — Mixed Template Check
Check if a secondary template improves it:
- IF primary Warning AND busts a myth -> Add Myth vs Fact
- IF primary Q&A AND involves danger signs -> Add Warning
- IF primary Patient Transformation AND has warning signs -> Add Warning
- IF primary Myth vs Fact AND has a quick fix -> Add Quick Hack
- IF primary The 3 Mistakes AND each has a quick fix -> Add Quick Hack
OTHERWISE -> Single template only (secondary is null).

STEP 4 — Extract Hook & Close
Read the rules for the Primary Template in the RESEARCH DOC to determine the exact Hook Type (A, B, or C) and Close Rule (e.g., "ALWAYS Share CTA").

Requirements:
1. Provide exactly 3 short, punchy topic ideas (maximum 1 sentence each).
2. Provide reasoning mapping "perfectForYou" (array of 2-3 points) and "audienceWantsThis" (1-2 sentences).
3. Output the exact template names you decided on in Step 2 & 3.
4. Output the hookType and closeType from Step 4.
5. Provide a "templateReasoning" string (1-2 sentences) justifying why this specific template combination fits the topic.
6. ${selectedDuration ? `Set "suggestedDuration" to "${selectedDuration}".` : 'Suggest a target duration in seconds from "30", "45", "60", or "90".'}
7. Return ONLY a valid JSON array of objects. Do NOT wrap in markdown blocks.

Output Format:
[
  {
    "topic": "Baby walker dangers: why it delays walking",
    "reasoning": {
      "perfectForYou": ["..."],
      "audienceWantsThis": "..."
    },
    "primaryTemplate": "Warning / Red Flag",
    "secondaryTemplate": null,
    "templateReasoning": "This topic involves parent action with HIGH danger, so it triggers the Warning primary template.",
    "hookType": "Type B",
    "closeType": "ALWAYS Share CTA",
    "suggestedDuration": "60"
  }
]`;

    let text = await generateTextWithFallback({
      prompt,
      generationConfig: { responseMimeType: "application/json" },
    });
    
    // Clean up potential markdown formatting and conversational text
    const match = text.match(/\[[\s\S]*\]/);
    if (match) {
      text = match[0];
    } else {
      text = text.replace(/```json/g, '').replace(/```/g, '').trim();
    }
    
    const topics = JSON.parse(text);

    if (!Array.isArray(topics) || topics.length === 0) {
      throw new Error('Invalid response format from AI');
    }

    return NextResponse.json({ success: true, topics });
  } catch (error: any) {
    console.error('Error generating topics:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
