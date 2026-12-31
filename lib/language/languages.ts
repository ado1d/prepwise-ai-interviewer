/**
 * Target languages and setup options for Language Practice mode.
 *
 * The first eight languages have TinyASR-backed word-by-word live captions
 * (`liveCaptionCode` points into `lib/captions/languages.ts`). The remaining
 * languages have no on-device model, so captions fall back to the provider's
 * end-of-turn transcripts.
 */

export interface PracticeLanguage {
  /** ISO-639-1 language code. */
  code: string;
  /** English name. */
  label: string;
  /** Name in the language itself. */
  nativeLabel: string;
  /** BCP-47 speech code used to pick a TTS voice (e.g. "ja-JP"). */
  speechCode: string;
  /** TinyASR caption language code, or null when no live model exists. */
  liveCaptionCode: string | null;
}

export const PRACTICE_LANGUAGES: PracticeLanguage[] = [
  // Live word-by-word captions (TinyASR models vendored in public/tinyasr).
  { code: "en", label: "English", nativeLabel: "English", speechCode: "en-US", liveCaptionCode: "en" },
  { code: "ru", label: "Russian", nativeLabel: "Русский", speechCode: "ru-RU", liveCaptionCode: "ru" },
  { code: "uk", label: "Ukrainian", nativeLabel: "Українська", speechCode: "uk-UA", liveCaptionCode: "uk" },
  { code: "es", label: "Spanish", nativeLabel: "Español", speechCode: "es-ES", liveCaptionCode: "es" },
  { code: "it", label: "Italian", nativeLabel: "Italiano", speechCode: "it-IT", liveCaptionCode: "it" },
  { code: "pt", label: "Portuguese", nativeLabel: "Português", speechCode: "pt-PT", liveCaptionCode: "pt" },
  { code: "fr", label: "French", nativeLabel: "Français", speechCode: "fr-FR", liveCaptionCode: "fr" },
  { code: "de", label: "German", nativeLabel: "Deutsch", speechCode: "de-DE", liveCaptionCode: "de" },
  // Turn-by-turn captions (provider transcripts; still translated to Bengali).
  { code: "ja", label: "Japanese", nativeLabel: "日本語", speechCode: "ja-JP", liveCaptionCode: null },
  { code: "ko", label: "Korean", nativeLabel: "한국어", speechCode: "ko-KR", liveCaptionCode: null },
  { code: "zh", label: "Chinese (Mandarin)", nativeLabel: "中文", speechCode: "zh-CN", liveCaptionCode: null },
  { code: "ar", label: "Arabic", nativeLabel: "العربية", speechCode: "ar-SA", liveCaptionCode: null },
  { code: "hi", label: "Hindi", nativeLabel: "हिन्दी", speechCode: "hi-IN", liveCaptionCode: null },
  { code: "tr", label: "Turkish", nativeLabel: "Türkçe", speechCode: "tr-TR", liveCaptionCode: null },
  { code: "nl", label: "Dutch", nativeLabel: "Nederlands", speechCode: "nl-NL", liveCaptionCode: null },
  { code: "pl", label: "Polish", nativeLabel: "Polski", speechCode: "pl-PL", liveCaptionCode: null },
  { code: "vi", label: "Vietnamese", nativeLabel: "Tiếng Việt", speechCode: "vi-VN", liveCaptionCode: null },
  { code: "id", label: "Indonesian", nativeLabel: "Bahasa Indonesia", speechCode: "id-ID", liveCaptionCode: null },
  { code: "th", label: "Thai", nativeLabel: "ไทย", speechCode: "th-TH", liveCaptionCode: null },
  { code: "bn", label: "Bengali", nativeLabel: "বাংলা", speechCode: "bn-BD", liveCaptionCode: null },
];

export const DEFAULT_PRACTICE_LANGUAGE = "en";

export function findPracticeLanguage(
  code: string | null | undefined
): PracticeLanguage | null {
  if (!code) return null;
  const normalized = code.trim().toLowerCase();
  return (
    PRACTICE_LANGUAGES.find((language) => language.code === normalized) ?? null
  );
}

export function resolvePracticeLanguage(
  code: string | null | undefined
): PracticeLanguage {
  return (
    findPracticeLanguage(code) ??
    PRACTICE_LANGUAGES.find(
      (language) => language.code === DEFAULT_PRACTICE_LANGUAGE
    ) ??
    PRACTICE_LANGUAGES[0]
  );
}

export const LIVE_CAPTION_LANGUAGES = PRACTICE_LANGUAGES.filter(
  (language) => language.liveCaptionCode !== null
);

export const TURN_CAPTION_LANGUAGES = PRACTICE_LANGUAGES.filter(
  (language) => language.liveCaptionCode === null
);

/* ------------------------------- levels ------------------------------- */

export type PracticeLevel = "beginner" | "intermediate" | "advanced";

export interface PracticeLevelOption {
  value: PracticeLevel;
  label: string;
  description: string;
}

export const PRACTICE_LEVELS: PracticeLevelOption[] = [
  {
    value: "beginner",
    label: "Beginner",
    description: "Simple words, short sentences, slower pace",
  },
  {
    value: "intermediate",
    label: "Intermediate",
    description: "Everyday conversation at a natural pace",
  },
  {
    value: "advanced",
    label: "Advanced",
    description: "Fluent, nuanced discussion",
  },
];

export const DEFAULT_PRACTICE_LEVEL: PracticeLevel = "beginner";

export function isValidPracticeLevel(
  value: unknown
): value is PracticeLevel {
  return (
    value === "beginner" ||
    value === "intermediate" ||
    value === "advanced"
  );
}

export function resolvePracticeLevel(value: unknown): PracticeLevel {
  return isValidPracticeLevel(value) ? value : DEFAULT_PRACTICE_LEVEL;
}

/* ------------------------------- topics ------------------------------- */

export interface PracticeTopicOption {
  value: string;
  label: string;
  description: string;
}

export const PRACTICE_TOPICS: PracticeTopicOption[] = [
  { value: "free-talk", label: "Free talk", description: "Talk about anything" },
  { value: "travel", label: "Travel", description: "Airports, hotels, directions" },
  { value: "food", label: "Food & ordering", description: "Restaurants, groceries, cooking" },
  { value: "daily-life", label: "Daily life", description: "Routines, family, hobbies" },
  { value: "job-interview", label: "Job interview", description: "Work and professional topics" },
  { value: "custom", label: "Custom topic…", description: "Type your own scenario" },
];

export const DEFAULT_PRACTICE_TOPIC = "free-talk";

export function findPracticeTopic(
  value: string | null | undefined
): PracticeTopicOption | null {
  if (!value) return null;
  return PRACTICE_TOPICS.find((topic) => topic.value === value) ?? null;
}

/**
 * Turn the selected topic option (plus optional custom text) into the topic
 * description used in the coach prompt.
 */
export function resolvePracticeTopic(
  value: string | null | undefined,
  customTopic?: string | null
): string {
  if (value === "custom") {
    const custom = (customTopic ?? "").trim().slice(0, 120);
    return custom || "Free talk";
  }
  const topic = findPracticeTopic(value);
  if (!topic) return "Free talk";
  return topic.value === "free-talk" ? "Free talk (any topic the learner prefers)" : topic.label;
}

/* --------------------------- native languages --------------------------- */

export const NATIVE_LANGUAGE_LABELS: Record<string, string> = {
  bn: "Bengali",
  en: "English",
};

export const DEFAULT_NATIVE_LANGUAGE = "bn";

export function resolveNativeLanguageName(code: string | null | undefined): string {
  const normalized = (code ?? DEFAULT_NATIVE_LANGUAGE).trim().toLowerCase();
  return NATIVE_LANGUAGE_LABELS[normalized] ?? NATIVE_LANGUAGE_LABELS[DEFAULT_NATIVE_LANGUAGE];
}
