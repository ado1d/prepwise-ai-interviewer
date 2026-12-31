"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { CaptionChannel } from "@/lib/captions/types";
import {
  CaptionTranslator,
  type TranslationStatus,
} from "@/lib/translation/queue";

export interface UseCaptionTranslationOptions {
  /** Current displayed caption text per channel (committed + partial). */
  texts: Record<CaptionChannel, string>;
  /** Set false to disable translation (e.g. target language is Bengali). */
  enabled: boolean;
  /** Target translation language code; currently always "bn". */
  targetLanguage?: string;
}

export interface UseCaptionTranslationResult {
  translations: Partial<Record<CaptionChannel, string>>;
  status: TranslationStatus;
  reset: () => void;
}

/**
 * Drives a {@link CaptionTranslator} for the live caption text and exposes
 * per-channel Bengali translations. Disabled automatically when the target
 * language is already Bengali.
 */
export function useCaptionTranslation({
  texts,
  enabled,
  targetLanguage = "bn",
}: UseCaptionTranslationOptions): UseCaptionTranslationResult {
  const [translations, setTranslations] = useState<
    Partial<Record<CaptionChannel, string>>
  >({});
  const [status, setStatus] = useState<TranslationStatus>("idle");
  const translatorRef = useRef<CaptionTranslator | null>(null);

  useEffect(() => {
    if (!enabled) {
      setTranslations({});
      setStatus("idle");
      return;
    }

    const translator = new CaptionTranslator({
      debounceMs: 700,
      translate: async (items) => {
        const response = await fetch("/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items, targetLanguage }),
        });
        if (!response.ok) {
          throw new Error("Translation request failed");
        }
        const data = (await response.json()) as {
          translations?: Record<string, string>;
        };
        return data.translations ?? {};
      },
      onTranslation: (channel, text) => {
        setTranslations((previous) => ({ ...previous, [channel]: text }));
      },
      onStatus: (next) => setStatus(next),
    });
    translatorRef.current = translator;

    return () => {
      translator.dispose();
      translatorRef.current = null;
    };
  }, [enabled, targetLanguage]);

  const userText = texts.user;
  const assistantText = texts.assistant;

  useEffect(() => {
    const translator = translatorRef.current;
    if (!translator) return;
    translator.update("user", userText);
    translator.update("assistant", assistantText);
  }, [userText, assistantText, enabled]);

  const reset = useCallback(() => {
    translatorRef.current?.reset();
    setTranslations({});
    setStatus("idle");
  }, []);

  return { translations, status, reset };
}
