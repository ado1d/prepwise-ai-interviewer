/**
 * Shared types for live, speaker-labelled captions.
 *
 * Captions are a display aid only. Provider transcripts stay canonical and
 * are the only text saved for feedback.
 */

export type CaptionChannel = "user" | "assistant";

export interface CaptionLine {
  /** Settled text for the current line (TinyASR commits or provider transcript). */
  committed: string;
  /** Live, not-yet-final text for the current line. */
  partial: string;
}

export type CaptionStatus = "idle" | "loading" | "ready" | "error" | "unsupported";

export interface CaptionStatusInfo {
  status: CaptionStatus;
  /** Model download progress 0..1 while loading; null when unknown. */
  progress?: number | null;
  /** Human-readable reason when status is "error" or "unsupported". */
  error?: string | null;
}

export interface CaptionState {
  user: CaptionLine;
  assistant: CaptionLine;
  status: CaptionStatus;
  progress: number | null;
  error: string | null;
}

/** Events the TinyASR engine emits for the reducer. */
export type CaptionEngineEvent =
  | { type: "partial"; channel: CaptionChannel; text: string }
  | { type: "commit"; channel: CaptionChannel; text: string }
  | { type: "replace"; channel: CaptionChannel; text: string }
  | { type: "end-of-turn"; channel: CaptionChannel };

/** Raw TinyASR word emitted in session event JSON. */
export interface TinyAsrWord {
  text: string;
  start?: number;
  end?: number;
}

/** Raw TinyASR session event shapes. */
export type TinyAsrEvent =
  | { type: "commit"; words?: TinyAsrWord[] }
  | { type: "replace"; words?: TinyAsrWord[] }
  | { type: "partial"; open?: TinyAsrWord[]; tail?: TinyAsrWord[] }
  | { type: "eou"; at?: number; p?: number };

export function joinWords(words: TinyAsrWord[] | undefined): string {
  if (!words || words.length === 0) return "";
  return words
    .map((word) => (word && typeof word.text === "string" ? word.text : ""))
    .filter(Boolean)
    .join(" ")
    .trim();
}
