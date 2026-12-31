/**
 * Languages available for live captions.
 *
 * Each entry maps to one of the vendored TinyASR models under
 * `public/tinyasr/models/`. Several languages share a single model, so
 * switching between them reuses the same download.
 */

export interface CaptionLanguage {
  /** TinyASR language code (one language per recognition session). */
  code: string;
  /** Native language name shown in the selector. */
  label: string;
  /** Model file under `/tinyasr/models/`. */
  model: string;
  /** Approximate gzip download size in MiB (for progress when headers are missing). */
  modelSizeMb: number;
}

export const CAPTION_LANGUAGES: CaptionLanguage[] = [
  { code: "en", label: "English", model: "en-ru-uk.tzf.gz", modelSizeMb: 33.4 },
  { code: "ru", label: "Русский", model: "en-ru-uk.tzf.gz", modelSizeMb: 33.4 },
  { code: "uk", label: "Українська", model: "en-ru-uk.tzf.gz", modelSizeMb: 33.4 },
  { code: "es", label: "Español", model: "en-es-it-pt.tzf.gz", modelSizeMb: 32.2 },
  { code: "it", label: "Italiano", model: "en-es-it-pt.tzf.gz", modelSizeMb: 32.2 },
  { code: "pt", label: "Português", model: "en-es-it-pt.tzf.gz", modelSizeMb: 32.2 },
  { code: "fr", label: "Français", model: "fr-de.tzf.gz", modelSizeMb: 32.3 },
  { code: "de", label: "Deutsch", model: "fr-de.tzf.gz", modelSizeMb: 32.3 },
];

export const DEFAULT_CAPTION_LANGUAGE = "en";

export const CAPTION_LANGUAGE_STORAGE_KEY = "prepwise:caption-language";

export function findCaptionLanguage(
  code: string | null | undefined
): CaptionLanguage | null {
  if (!code) return null;
  const normalized = code.trim().toLowerCase();
  return (
    CAPTION_LANGUAGES.find((language) => language.code === normalized) ?? null
  );
}

export function resolveCaptionLanguage(code: string | null | undefined): CaptionLanguage {
  const match = findCaptionLanguage(code);
  return (
    match ??
    CAPTION_LANGUAGES.find((language) => language.code === DEFAULT_CAPTION_LANGUAGE) ??
    CAPTION_LANGUAGES[0]
  );
}
