/**
 * Provider-agnostic types for the realtime voice layer.
 *
 * The Agent component talks to a {@link VoiceSession} no matter which
 * backend (OpenAI Realtime or Gemini Live) is actually connected. Each
 * provider implements the same callback contract so the UI logic
 * (transcripts, speaking indicator, interruptions, function calls,
 * feedback generation) stays identical.
 */

export type VoiceProvider = "openai" | "gemini" | "groq";

export interface VoiceSessionConfig {
  type: "generate" | "interview" | "language";
  questions?: string[];
}

/**
 * Provider-agnostic audio tap for live captions.
 *
 * Providers push 16 kHz mono chunks for each speaker; they know nothing about
 * how (or whether) the audio is transcribed. Caption failures never affect
 * the call itself.
 */
export type VoiceAudioChannel = "user" | "assistant";

export interface VoiceAudioTap {
  /** Receives a 16 kHz mono chunk for the given speaker. */
  push(channel: VoiceAudioChannel, samples: Float32Array): void;
}

/**
 * Payload returned by /api/realtime-session.
 *
 * - OpenAI: only `clientSecret` is needed (the browser uses it to do the
 *   WebRTC handshake with OpenAI; the real API key never leaves the server).
 * - Gemini: the server prepares the instructions / voice / tools and sends
 *   them down. The browser opens the Gemini Live WebSocket itself using the
 *   `NEXT_PUBLIC_GEMINI_API_KEY` (Google AI Studio keys are designed for
 *   client-side use; OpenAI keys are not, hence the different models).
 */
export interface VoiceSetupPayload {
  provider: VoiceProvider;
  model?: string;
  instructions?: string;
  voice?: string;
  tools?: GeminiToolList;
  /** OpenAI only */
  clientSecret?: string;
  /** BCP-47 speech code used to select a TTS voice (language practice). */
  speechLanguage?: string;
  /** ISO-639-1 target language code used as a speech-recognition hint. */
  targetLanguage?: string;
}

/** Gemini tools format: a list of `tools`, each with `function_declarations`. */
export interface GeminiToolList {
  function_declarations: GeminiFunctionDeclaration[];
}

export interface GeminiFunctionDeclaration {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
}

export interface VoiceSessionCallbacks {
  /** Session is fully established and the assistant has been asked to greet. */
  onReady?: () => void;
  /** Final transcript of the candidate's speech for this turn. */
  onUserMessage: (text: string) => void;
  /** Final transcript of the assistant's speech for this turn. */
  onAssistantMessage: (text: string) => void;
  /** Assistant started producing audio. */
  onSpeakingStart: () => void;
  /** Assistant finished producing audio for this turn. */
  onSpeakingEnd: () => void;
  /** Candidate interrupted the assistant. */
  onInterrupted: () => void;
  /** The model invoked a function (e.g. createInterview). */
  onFunctionCall: (name: string, args: string, callId?: string) => void;
  /** Non-fatal error surfaced to the UI. */
  onError: (message: string) => void;
  /**
   * Optional progress of assistant text for caption fallback. Used by
   * providers whose assistant voice cannot be captured as audio (Groq's
   * speechSynthesis): the text is revealed in step with playback.
   */
  onAssistantCaption?: (text: string) => void;
}

export interface VoiceSession {
  /** Establish the connection. Resolves once the session is ready to talk. */
  connect(): Promise<void>;
  /** Respond to a function call so the model can continue. */
  sendToolResult(callId: string, result: unknown): void;
  /** Tear everything down (WebRTC / WebSocket / mic / audio graphs). */
  disconnect(): void;
  /**
   * Attach (or detach) a caption audio tap. Call before connect() so the
   * provider can include capture in its single audio graph. Providers ignore
   * this when no tap is attached.
   */
  setAudioTap?(tap: VoiceAudioTap | null): void;
}
