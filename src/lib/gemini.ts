import {
  GoogleGenerativeAI,
  type GenerationConfig,
} from '@google/generative-ai';

const DEFAULT_MODEL_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash',
];

const DEFAULT_PER_MODEL_TIMEOUT_MS = 15000;

function getPerModelTimeoutMs(): number {
  const parsed = Number(process.env.GEMINI_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_PER_MODEL_TIMEOUT_MS;
}

function getModelChain(): string[] {
  const configured = [
    process.env.GEMINI_MODEL,
    process.env.GEMINI_FALLBACK_MODEL,
    ...DEFAULT_MODEL_CHAIN,
  ].filter((m): m is string => Boolean(m && m.trim()));

  return [...new Set(configured)];
}

function isRetryableModelError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    name === 'AbortError' ||
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('504') ||
    msg.includes('429') ||
    msg.includes('404') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('no longer available') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('abort') ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset')
  );
}

export async function generateTextWithFallback(options: {
  prompt: string;
  systemInstruction?: string;
  generationConfig?: GenerationConfig;
}): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing in environment variables or .env.local');
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const models = getModelChain();
  const timeoutMs = getPerModelTimeoutMs();
  let lastError: unknown;

  for (const modelName of models) {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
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
      const result = await model.generateContent(options.prompt, {
        timeout: timeoutMs,
        signal: controller.signal,
      });
      console.log(`Gemini model ${modelName} succeeded in ${Date.now() - startedAt}ms`);
      return result.response.text();
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`Gemini model ${modelName} failed in ${Date.now() - startedAt}ms: ${msg}`);
      if (!isRetryableModelError(err)) {
        throw err;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All Gemini models failed.');
}

