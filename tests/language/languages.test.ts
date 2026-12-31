import { describe, expect, it } from "vitest";

import { findCaptionLanguage } from "@/lib/captions/languages";
import {
  LIVE_CAPTION_LANGUAGES,
  PRACTICE_LANGUAGES,
  TURN_CAPTION_LANGUAGES,
  findPracticeLanguage,
  isValidPracticeLevel,
  resolveNativeLanguageName,
  resolvePracticeLanguage,
  resolvePracticeLevel,
  resolvePracticeTopic,
} from "@/lib/language/languages";

describe("practice languages", () => {
  it("includes 20 unique languages split into 8 live and 12 turn-level", () => {
    expect(PRACTICE_LANGUAGES).toHaveLength(20);
    expect(new Set(PRACTICE_LANGUAGES.map((l) => l.code)).size).toBe(20);
    expect(LIVE_CAPTION_LANGUAGES).toHaveLength(8);
    expect(TURN_CAPTION_LANGUAGES).toHaveLength(12);
  });

  it("maps every live caption code to an available TinyASR language", () => {
    for (const language of LIVE_CAPTION_LANGUAGES) {
      expect(language.liveCaptionCode).toBeTruthy();
      const caption = findCaptionLanguage(language.liveCaptionCode);
      expect(caption).not.toBeNull();
      expect(caption?.code).toBe(language.liveCaptionCode);
    }
    for (const language of TURN_CAPTION_LANGUAGES) {
      expect(language.liveCaptionCode).toBeNull();
    }
  });

  it("resolves known languages and falls back to the default for unknown ones", () => {
    expect(findPracticeLanguage("ja")?.label).toBe("Japanese");
    expect(findPracticeLanguage("JA")?.code).toBe("ja");
    expect(findPracticeLanguage("xx")).toBeNull();
    expect(resolvePracticeLanguage("unknown").code).toBe("en");
    expect(resolvePracticeLanguage(undefined).code).toBe("en");
  });

  it("validates and resolves levels", () => {
    expect(isValidPracticeLevel("beginner")).toBe(true);
    expect(isValidPracticeLevel("intermediate")).toBe(true);
    expect(isValidPracticeLevel("advanced")).toBe(true);
    expect(isValidPracticeLevel("expert")).toBe(false);
    expect(resolvePracticeLevel("advanced")).toBe("advanced");
    expect(resolvePracticeLevel("nope")).toBe("beginner");
  });

  it("resolves topic options and custom topics", () => {
    expect(resolvePracticeTopic("travel", "")).toBe("Travel");
    expect(resolvePracticeTopic("free-talk", "")).toMatch(/Free talk/);
    expect(resolvePracticeTopic("custom", "Ordering coffee")).toBe(
      "Ordering coffee"
    );
    expect(resolvePracticeTopic("custom", "   ")).toBe("Free talk");
    expect(resolvePracticeTopic("nonsense", "")).toBe("Free talk");
  });

  it("resolves native language names", () => {
    expect(resolveNativeLanguageName("bn")).toBe("Bengali");
    expect(resolveNativeLanguageName("unknown")).toBe("Bengali");
    expect(resolveNativeLanguageName("en")).toBe("English");
  });
});
