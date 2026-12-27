export type ProductId = 'buildohub' | 'planohub';
export type LanguageId = 'en' | 'ta' | 'hi' | 'en-ta' | 'en-hi';
export type AvatarVersion = '3' | '4' | '5' | '6';
export type HeyGenEngineType =
  | 'avatar_iii'
  | 'avatar_iv'
  | 'avatar_v'
  | 'heygen-avatar-6'
  | 'heygen-avatar-6-turbo';

export interface ProductOption {
  id: ProductId;
  name: string;
  tagline: string;
  promptContext: string;
}

export interface LanguageOption {
  id: LanguageId;
  label: string;
  shortLabel: string;
  description: string;
  /** Passed to HeyGen TTS `language` field; omit for code-switched languages so TTS auto-detects. */
  ttsLanguage?: 'en' | 'ta' | 'hi';
  /** Approximate spoken words per second multiplier relative to baseline English. */
  wordsPerSecondFactor: number;
  scriptInstruction: string;
  captionInstruction: string;
}

export interface AvatarEngineOption {
  version: AvatarVersion;
  label: string;
  engineType: HeyGenEngineType;
  description: string;
  rateLabel: string;
}

export interface WordRange {
  min: number;
  max: number;
  midpoint: number;
}

export interface DurationVariance {
  targetDuration: number;
  actualDuration: number;
  diffSeconds: number;
  diffPercent: number;
  thresholdSeconds: number;
  direction: 'over' | 'under' | 'match';
  isMaterial: boolean;
}

// Configurable product definitions — adjust tagline/promptContext as needed.
export const PRODUCTS: ProductOption[] = [
  {
    id: 'buildohub',
    name: 'Buildohub',
    tagline: 'Construction material procurement & supply chain platform',
    promptContext:
      'Product: Buildohub (construction material procurement & supply chain platform in India). Focus on topics relevant to builders, contractors, civil engineers, procurement teams, and site managers: sourcing steel/cement/aggregates/finishing materials, supplier price benchmarking, avoiding material cost overruns, reordering & grade selection, quality checks, waste reduction, site-wise consumption tracking, and procurement delays. Tone: practical, authoritative, relatable. Do NOT mention pediatrics, babies, parenting, or medical topics.',
  },
  {
    id: 'planohub',
    name: 'Planohub',
    tagline: 'Planning & project workflow platform (editable profile)',
    promptContext:
      'Product: Planohub (configurable planning & project workflow profile). Focus on topics relevant to teams managing project planning, budgeting, scheduling, resource allocation, milestone tracking, cost estimation, approvals, collaboration, and avoiding delays/rework — avoid inventing unverified product-specific claims. Tone: structured, clear, practical. Do NOT mention pediatrics, babies, parenting, or medical topics.',
  },
];

export const LANGUAGES: LanguageOption[] = [
  {
    id: 'en',
    label: 'English',
    shortLabel: 'English',
    description: 'Pure English narration',
    ttsLanguage: 'en',
    wordsPerSecondFactor: 1.0,
    scriptInstruction:
      'Write strictly in crisp, natural spoken English. Do NOT include Hindi, Tamil, or any non-English words.',
    captionInstruction: 'short English caption or null',
  },
  {
    id: 'ta',
    label: 'Tamil',
    shortLabel: 'Tamil',
    description: 'Natural spoken Tamil narration',
    ttsLanguage: 'ta',
    wordsPerSecondFactor: 0.82,
    scriptInstruction:
      'Write strictly in natural, modern spoken Tamil (in Tamil script, தமிழ்) suitable for voiceover. Keep sentences clear and conversational — avoid overly formal literary Tamil and avoid mixing English sentences.',
    captionInstruction: 'short Tamil caption or null',
  },
  {
    id: 'hi',
    label: 'Hindi',
    shortLabel: 'Hindi',
    description: 'Natural spoken Hindi narration',
    ttsLanguage: 'hi',
    wordsPerSecondFactor: 0.92,
    scriptInstruction:
      'Write strictly in natural, conversational spoken Hindi (in Devanagari script) suitable for voiceover. Avoid overly formal textbook Hindi and avoid mixing English sentences.',
    captionInstruction: 'short Hindi caption or null',
  },
  {
    id: 'en-ta',
    label: 'English + Tamil',
    shortLabel: 'Eng + Tamil',
    description: 'Conversational Tanglish mix',
    wordsPerSecondFactor: 0.9,
    scriptInstruction:
      'Write in natural conversational Tanglish (English + Tamil code-switching written in Roman script so it reads smoothly for creators and TTS). Keep product/technical terms and key numbers in English, with everyday framing and hooks blending Tamil and English naturally.',
    captionInstruction: 'short English+Tamil (Tanglish) caption or null',
  },
  {
    id: 'en-hi',
    label: 'English + Hindi',
    shortLabel: 'Eng + Hindi',
    description: 'Conversational Hinglish mix',
    wordsPerSecondFactor: 1.0,
    scriptInstruction:
      'Write in natural conversational Hinglish (English + Hindi code-switching written in Roman script). Keep product/technical terms and key numbers in English, with everyday framing and transitions blending Hindi and English naturally.',
    captionInstruction: 'short English+Hindi (Hinglish) caption or null',
  },
];

export function getLanguageOption(languageId?: string | null): LanguageOption {
  return LANGUAGES.find((l) => l.id === languageId) ?? LANGUAGES[0];
}

export const AVATAR_ENGINES: AvatarEngineOption[] = [
  {
    version: '3',
    label: 'Avatar 3',
    engineType: 'avatar_iii',
    description: 'Photo-to-video pipeline (lowest cost)',
    rateLabel: '~$0.99/min',
  },
  {
    version: '4',
    label: 'Avatar 4',
    engineType: 'avatar_iv',
    description: 'Balanced motion & expressiveness',
    rateLabel: '~$2.31/min',
  },
  {
    version: '5',
    label: 'Avatar 5',
    engineType: 'avatar_v',
    description: 'Higher-fidelity reference-driven animation',
    rateLabel: '~$7.20/min',
  },
  {
    version: '6',
    label: 'Avatar 6',
    engineType: 'heygen-avatar-6',
    description: 'Newest HeyGen engine (up to 2K)',
    rateLabel: '$6.00/min',
  },
];

export const ALLOWED_AVATAR_ENGINES = new Set<HeyGenEngineType>([
  'avatar_iii',
  'avatar_iv',
  'avatar_v',
  'heygen-avatar-6',
  'heygen-avatar-6-turbo',
]);

export const DURATION_PRESETS = [30, 45, 60, 90] as const;
export const MIN_CUSTOM_DURATION = 15;
export const MAX_CUSTOM_DURATION = 180;

export const PRESET_WORD_RANGES: Record<number, WordRange> = {
  30: { min: 60, max: 75, midpoint: 68 },
  45: { min: 90, max: 110, midpoint: 100 },
  60: { min: 120, max: 145, midpoint: 133 },
  90: { min: 180, max: 210, midpoint: 195 },
};

export function clampDuration(value: unknown, fallback = 45): number {
  const parsed = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(MAX_CUSTOM_DURATION, Math.max(MIN_CUSTOM_DURATION, Math.round(parsed)));
}

export function getTargetWordRange(durationSeconds: number, languageId?: string | null): WordRange {
  const clamped = clampDuration(durationSeconds);
  const factor = languageId ? getLanguageOption(languageId).wordsPerSecondFactor : 1.0;

  let base: WordRange;
  if (PRESET_WORD_RANGES[clamped]) {
    base = PRESET_WORD_RANGES[clamped];
  } else {
    const min = Math.round(clamped * 2.0);
    const max = Math.round(clamped * 2.4);
    base = { min, max, midpoint: Math.round((min + max) / 2) };
  }

  if (factor === 1.0) return base;
  const min = Math.max(15, Math.round(base.min * factor));
  const max = Math.max(min + 5, Math.round(base.max * factor));
  return { min, max, midpoint: Math.round((min + max) / 2) };
}

export function getProductOption(productId?: string | null): ProductOption | null {
  if (!productId) return null;
  return PRODUCTS.find((p) => p.id === productId) ?? null;
}

export function getAvatarEngineOption(version?: string | null): AvatarEngineOption {
  return AVATAR_ENGINES.find((a) => a.version === version) ?? AVATAR_ENGINES[3];
}

export function countSpokenWords(scriptText: string): number {
  const cleaned = scriptText
    .replace(/^[A-Z0-9\s]+:/gm, '')
    .replace(/\[.*?\]/g, '')
    .replace(/<[^>]+>/g, ' ')
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function estimateDurationSecondsFromWords(
  wordCount: number,
  languageId?: string | null
): number {
  if (wordCount <= 0) return 0;
  const factor = languageId ? getLanguageOption(languageId).wordsPerSecondFactor : 1.0;
  // Baseline speaking speed ~2.2 words/sec adjusted per selected language.
  return Math.round(wordCount / (2.2 * factor));
}

/**
 * Flags material drift when actual voice duration exceeds ±15% or ±5s
 * (whichever is larger) from the originally selected target duration.
 */
export function evaluateDurationVariance(
  targetDurationSeconds: number,
  actualDurationSeconds: number
): DurationVariance {
  const target = clampDuration(targetDurationSeconds);
  const actual = Number(actualDurationSeconds.toFixed(1));
  const diffSeconds = Number((actual - target).toFixed(1));
  const absDiff = Math.abs(diffSeconds);
  const thresholdSeconds = Number(Math.max(5, target * 0.15).toFixed(1));
  const diffPercent = target > 0 ? Math.round((diffSeconds / target) * 100) : 0;
  const isMaterial = absDiff > thresholdSeconds;

  let direction: 'over' | 'under' | 'match' = 'match';
  if (isMaterial) {
    direction = diffSeconds > 0 ? 'over' : 'under';
  }

  return {
    targetDuration: target,
    actualDuration: actual,
    diffSeconds,
    diffPercent,
    thresholdSeconds,
    direction,
    isMaterial,
  };
}

export function getBrollTimingBounds(actualDurationSeconds: number): {
  firstClipLatestStart: number;
  ctaReserveSeconds: number;
  lastClipLatestEnd: number;
} {
  const safeDuration = Math.max(5, Number(actualDurationSeconds) || 45);
  const firstClipLatestStart = Math.min(4, Math.max(1, Math.round(safeDuration * 0.1)));
  const ctaReserveSeconds = Math.min(6, Math.max(3, Math.round(safeDuration * 0.1)));
  const lastClipLatestEnd = Math.max(firstClipLatestStart + 2, Number((safeDuration - ctaReserveSeconds).toFixed(1)));
  return { firstClipLatestStart, ctaReserveSeconds, lastClipLatestEnd };
}

