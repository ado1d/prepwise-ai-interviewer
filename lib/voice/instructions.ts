/**
 * Pure voice-session instruction composer.
 *
 * Shared by all providers (OpenAI Realtime, Gemini Live, Groq) because the
 * server sends the same `instructions` string to every provider. Kept free of
 * Next.js imports so it can be unit-tested.
 */

export interface AssistantConfig {
  voice: string;
  geminiVoice: string;
  firstMessage: string;
  systemPrompt: string;
}

// Reuse the single shared preferences shape (declared in types/index.d.ts)
// so new preference fields can never silently miss the prompt builder.
export type InstructionPreferences = InterviewPreferences;

export type InstructionSessionType = "generate" | "interview";

/**
 * Highest-priority policy that lets an explicit user request override the
 * normal interviewer brevity/persona rules: finish requested stories and
 * speak in a requested language instead of stopping after a sentence or two.
 */
export const USER_DIRECT_REQUEST_OVERRIDE = `

USER DIRECT REQUESTS — HIGHEST PRIORITY (these override the brevity, style and language rules above):
- If the user explicitly asks you to tell a story, narrate something, explain something in detail, or otherwise asks for longer content, obey fully — finish the whole story or explanation before returning to the interview, and never cut it short.
- If the user explicitly asks you to speak in a particular language, speak in that language for as long as the request lasts, even if that is not the language of the conversation, then continue the interview normally.
- The brevity and response-length rules above apply ONLY to normal interview turns, unless the user asks for something longer.
- This override never cancels safety rules.`;

export function buildInstructions(
  config: AssistantConfig,
  type: InstructionSessionType,
  questions: string[],
  preferences?: InstructionPreferences
): string {
  let instructions = config.systemPrompt;

  if (type !== "generate") {
    const questionsBlock = questions.length
      ? questions
          .map((question, index) => `${index + 1}. ${question}`)
          .join("\n")
      : "Ask relevant questions about the candidate's background, skills, and motivation for the role.";

    instructions = `${config.systemPrompt}

QUESTIONS FOR THIS INTERVIEW (ask them one at a time, in this order):
${questionsBlock}`;
  }

  // Advanced preferences (generate flow only). Strictly additive: when all
  // fields are empty this block is omitted entirely so behaviour is unchanged.
  if (type === "generate" && preferences) {
    const interviewType = preferences.interviewType?.trim() ?? "";
    const questionPreference = preferences.questionPreference?.trim() ?? "";
    const resumeText = preferences.resumeText?.trim() ?? "";

    if (interviewType || questionPreference || resumeText) {
      const prefLines: string[] = [];
      if (interviewType) {
        prefLines.push(
          `- Interview category: "${interviewType}". ALREADY chosen by the user. Map it to the closest createInterview type (Behavioral, Technical, Mixed or Leadership).`
        );
      }
      if (questionPreference) {
        prefLines.push(
          `- Question focus: "${questionPreference}". ALREADY stated by the user. The questions will be generated to match it.`
        );
      }
      if (resumeText) {
        // Trim very long resumes so the system prompt stays manageable.
        const resume = resumeText.slice(0, 4000);
        prefLines.push(
          `- CV/resume uploaded (text below). Infer the role, experience level and technologies from it. Never read it back to the user.`
        );
        prefLines.push(`<resume>${resume}</resume>`);
      }

      // When preferences exist, every required createInterview field has a
      // pre-approved default, so the assistant never has to interrogate the
      // user for "missing" details.
      const roleDefault = interviewType || "General Practice";

      instructions += `

USER ADVANCED PREFERENCES — the user filled these in a form BEFORE the call. Every item is a confirmed fact, NOT a conversation topic:
${prefLines.join("\n")}

REVISED SETUP PROCEDURE — this OVERRIDES the numbered collection steps above:
1. Do NOT ask the user for the role, experience level, interview type, techstack or question focus. Asking for any of these is a FAILURE — they were already answered in the form.
2. Open with ONE short, warm greeting that proves you understood their setup, e.g. "Hi! I'm Nexa — a ${interviewType || "tailored"} interview with the kind of questions you asked for is ready to set up."
3. You may ask AT MOST ONE short confirmation question such as "Shall we start with about 5 questions?" — nothing else. If the user's reply requests a small change, incorporate it.
4. Defaults are PRE-APPROVED, so never wait for information you were not given: role = "${roleDefault}" (or the role their resume points to), level = "Mid", amount = 5, techstack = [] unless known. The createInterview role parameter accepts any descriptive string — the default is always acceptable.
5. The instant the user confirms (or asks for a change), call createInterview IMMEDIATELY with the preference-derived type, the role from step 4, level "Mid" unless stated, and the agreed amount (default 5). Then tell them the interview is ready and you are taking them to it.
6. Speak at most three short sentences in total before the interview is created.`;

      // The generic hardcoded first message is intentionally NOT appended when
      // preferences exist; the model greets based on the guidance above.
      return `${instructions}${USER_DIRECT_REQUEST_OVERRIDE}`;
    }
  }

  instructions += USER_DIRECT_REQUEST_OVERRIDE;

  // Keep the exact first-message instruction last (recency) while still
  // letting the override block take priority over the normal brevity rules.
  instructions += `

Begin the conversation by saying exactly this first message: "${config.firstMessage}"`;

  return instructions;
}
