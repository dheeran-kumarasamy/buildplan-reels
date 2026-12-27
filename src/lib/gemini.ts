import {
  GoogleGenerativeAI,
  type GenerationConfig,
} from '@google/generative-ai';

const DEFAULT_MODEL_CHAIN = [
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];

function getModelChain(): string[] {
  const configured = [
    process.env.GEMINI_MODEL,
    process.env.GEMINI_FALLBACK_MODEL,
    ...DEFAULT_MODEL_CHAIN,
  ].filter((m): m is string => Boolean(m && m.trim()));

  return [...new Set(configured)];
}

function isRetryableModelError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('429') ||
    msg.includes('404') ||
    msg.toLowerCase().includes('high demand') ||
    msg.toLowerCase().includes('overloaded') ||
    msg.toLowerCase().includes('no longer available')
  );
}

export async function generateTextWithFallback(options: {
  prompt: string;
  systemInstruction?: string;
  generationConfig?: GenerationConfig;
}): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing in .env.local');
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const models = getModelChain();
  let lastError: unknown;

  for (const modelName of models) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        ...(options.systemInstruction
          ? { systemInstruction: options.systemInstruction }
          : {}),
        ...(options.generationConfig
          ? { generationConfig: options.generationConfig }
          : {}),
      });
      const result = await model.generateContent(options.prompt);
      return result.response.text();
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`Gemini model ${modelName} failed: ${msg}`);
      if (!isRetryableModelError(err)) {
        throw err;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All Gemini models failed.');
}

