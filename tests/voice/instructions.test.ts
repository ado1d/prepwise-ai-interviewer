import { describe, expect, it } from "vitest";

import {
  buildInstructions,
  type AssistantConfig,
} from "@/lib/voice/instructions";

const interviewerConfig: AssistantConfig = {
  voice: "sage",
  geminiVoice: "Aoede",
  firstMessage: "Hello! Thank you for your time today.",
  systemPrompt: "You are a professional job interviewer.",
};

const designerConfig: AssistantConfig = {
  voice: "sage",
  geminiVoice: "Puck",
  firstMessage: "Hi! I'm Nexa. What role would you like to practice for?",
  systemPrompt: "You are Nexa, an interview setup assistant.",
};

describe("buildInstructions (interview flow)", () => {
  it("keeps the question list and first-message footer", () => {
    const result = buildInstructions(interviewerConfig, "interview", [
      "Tell me about yourself.",
      "Why this role?",
    ]);

    expect(result).toContain("1. Tell me about yourself.\n2. Why this role?");
    expect(result).toContain(
      'Begin the conversation by saying exactly this first message: "Hello! Thank you for your time today."'
    );
  });

  it("falls back to generic interview guidance when no questions are provided", () => {
    const result = buildInstructions(interviewerConfig, "interview", []);
    expect(result).toContain(
      "Ask relevant questions about the candidate's background, skills, and motivation for the role."
    );
  });
});

describe("buildInstructions (generate flow)", () => {
  it("keeps the preferences procedure and omits the generic first message", () => {
    const result = buildInstructions(designerConfig, "generate", [], {
      interviewType: "Technical round",
      questionPreference: "System design",
      resumeText: "Senior engineer with ten years of experience",
    });

    expect(result).toContain("USER ADVANCED PREFERENCES");
    expect(result).toContain('Interview category: "Technical round"');
    expect(result).toContain('Question focus: "System design"');
    expect(result).toContain(
      "<resume>Senior engineer with ten years of experience</resume>"
    );
    expect(result).not.toContain(
      "Begin the conversation by saying exactly this first message"
    );
  });

  it("appends the first message when no preferences are provided", () => {
    const result = buildInstructions(designerConfig, "generate", [], {});
    expect(result).toContain(
      'Begin the conversation by saying exactly this first message: "Hi! I\'m Nexa. What role would you like to practice for?"'
    );
    expect(result).toContain("USER DIRECT REQUESTS");
  });
});

describe("buildInstructions (direct user request override)", () => {
  it("is present in interview mode and covers stories and requested languages", () => {
    const result = buildInstructions(interviewerConfig, "interview", []);

    expect(result).toContain("USER DIRECT REQUESTS");
    expect(result).toContain("HIGHEST PRIORITY");
    expect(result).toMatch(/tell a story/i);
    expect(result).toMatch(/finish the whole story/i);
    expect(result).toMatch(/speak in that language/i);
    expect(result).toMatch(/never cut it short/i);
  });

  it("is present in generate mode too", () => {
    const result = buildInstructions(designerConfig, "generate", [], {
      interviewType: "Behavioral",
    });
    expect(result).toContain("USER DIRECT REQUESTS");
    expect(result).toMatch(/finish the whole story/i);
    expect(result).toMatch(/speak in that language/i);
    expect(result.match(/USER DIRECT REQUESTS/g)).toHaveLength(1);
  });

  it("appears once and before the exact first-message footer", () => {
    const result = buildInstructions(interviewerConfig, "interview", []);
    expect(result.match(/USER DIRECT REQUESTS/g)).toHaveLength(1);
    expect(result.indexOf("USER DIRECT REQUESTS")).toBeLessThan(
      result.indexOf("Begin the conversation by saying exactly this first message")
    );
  });
});
