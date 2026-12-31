import { describe, expect, it } from "vitest";

import { buildLanguagePracticeInstructions } from "@/lib/language/prompt";

describe("buildLanguagePracticeInstructions", () => {
  it("locks the coach to the target language and names the topic", () => {
    const prompt = buildLanguagePracticeInstructions({
      targetLanguageName: "Japanese",
      targetLanguageCode: "ja",
      level: "beginner",
      topic: "Travel",
    });

    expect(prompt).toContain("Speak ONLY in Japanese (ja)");
    expect(prompt).toContain("TOPIC: Travel");
    expect(prompt).toContain("Never reply in English or Bengali");
    expect(prompt).toContain("1–3 sentences");
    expect(prompt).toContain("LEARNER LEVEL — beginner");
  });

  it("uses level-specific guidance", () => {
    const beginner = buildLanguagePracticeInstructions({
      targetLanguageName: "Spanish",
      targetLanguageCode: "es",
      level: "beginner",
      topic: "Food",
    });
    const advanced = buildLanguagePracticeInstructions({
      targetLanguageName: "Spanish",
      targetLanguageCode: "es",
      level: "advanced",
      topic: "Food",
    });

    expect(beginner).toContain("simple, high-frequency words");
    expect(advanced).toContain("fluent, nuanced language");
    expect(beginner).not.toContain("fluent, nuanced language");
  });

  it("respects a custom native language name without repeating it", () => {
    const prompt = buildLanguagePracticeInstructions({
      targetLanguageName: "French",
      targetLanguageCode: "fr",
      level: "intermediate",
      topic: "Daily life",
      nativeLanguageName: "English",
    });
    expect(prompt).toContain("Never reply in English, even if the learner does.");
    expect(prompt).not.toContain("English or English");
  });

  it("never forbids the target language itself (English default)", () => {
    const prompt = buildLanguagePracticeInstructions({
      targetLanguageName: "English",
      targetLanguageCode: "en",
      level: "beginner",
      topic: "Free talk",
      nativeLanguageName: "Bengali",
    });
    expect(prompt).toContain("Speak ONLY in English (en).");
    expect(prompt).toContain("Never reply in Bengali");
    expect(prompt).not.toMatch(/Never reply in[^\n]*English/);
  });

  it("allows explicit requests to finish a story or demonstrate another language", () => {
    const prompt = buildLanguagePracticeInstructions({
      targetLanguageName: "Japanese",
      targetLanguageCode: "ja",
      level: "beginner",
      topic: "Travel",
    });

    expect(prompt).toContain("EXPLICIT USER REQUESTS");
    expect(prompt).toMatch(/finish the whole story/i);
    expect(prompt).toMatch(/say something in another language/i);
    expect(prompt).toMatch(/return to speaking only Japanese/i);
    // The default target-language lock must still be present.
    expect(prompt).toContain("Speak ONLY in Japanese (ja)");
  });
});
