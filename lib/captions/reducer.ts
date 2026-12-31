/**
 * Pure caption state reducer.
 *
 * TinyASR events and canonical provider transcripts arrive in arbitrary order;
 * this reducer turns them into two independent caption lines. Caption state is
 * strictly separate from the saved conversation messages.
 */

import type {
  CaptionChannel,
  CaptionEngineEvent,
  CaptionState,
  CaptionStatus,
  CaptionStatusInfo,
} from "./types";

interface CaptionLineState {
  committed: string;
  partial: string;
  /** True after an end-of-turn boundary; the next commit starts a new line. */
  closed: boolean;
}

export interface CaptionReducerState {
  user: CaptionLineState;
  assistant: CaptionLineState;
  status: CaptionStatus;
  progress: number | null;
  error: string | null;
}

export type CaptionAction =
  | { type: "reset" }
  | ({ type: "status" } & CaptionStatusInfo)
  | CaptionEngineEvent
  | { type: "final"; channel: CaptionChannel; text: string }
  | { type: "interrupt"; channel: CaptionChannel }
  | { type: "fallback"; channel: CaptionChannel; text: string };

const EMPTY_LINE: CaptionLineState = {
  committed: "",
  partial: "",
  closed: false,
};

export const initialCaptionState: CaptionReducerState = {
  user: { ...EMPTY_LINE },
  assistant: { ...EMPTY_LINE },
  status: "idle",
  progress: null,
  error: null,
};

function appendText(committed: string, addition: string): string {
  const next = addition.trim();
  if (!next) return committed;
  const current = committed.trim();
  if (!current) return next;
  return `${current} ${next}`;
}

function updateLine(
  state: CaptionReducerState,
  channel: CaptionChannel,
  update: (line: CaptionLineState) => CaptionLineState
): CaptionReducerState {
  return { ...state, [channel]: update(state[channel]) };
}

/**
 * Apply events from the caption engine (already generation/epoch filtered).
 */
export function applyEngineEvent(
  state: CaptionReducerState,
  event: CaptionEngineEvent
): CaptionReducerState {
  switch (event.type) {
    case "partial":
      return updateLine(state, event.channel, (line) => ({
        ...line,
        partial: event.text.trim(),
      }));
    case "commit":
      return updateLine(state, event.channel, (line) => ({
        ...line,
        committed: line.closed
          ? event.text.trim()
          : appendText(line.committed, event.text),
        partial: "",
        closed: false,
      }));
    case "replace":
      return updateLine(state, event.channel, (line) => ({
        ...line,
        committed: event.text.trim(),
        partial: "",
        closed: false,
      }));
    case "end-of-turn":
      return updateLine(state, event.channel, (line) => ({
        ...line,
        closed: true,
      }));
  }
}

export function captionReducer(
  state: CaptionReducerState,
  action: CaptionAction
): CaptionReducerState {
  switch (action.type) {
    case "reset":
      return { ...initialCaptionState, user: { ...EMPTY_LINE }, assistant: { ...EMPTY_LINE } };
    case "status":
      return {
        ...state,
        status: action.status,
        progress: action.progress ?? null,
        error: action.error ?? null,
      };
    case "partial":
    case "commit":
    case "replace":
    case "end-of-turn":
      return applyEngineEvent(state, action);
    case "final":
      // Canonical provider transcript replaces any live TinyASR text for the
      // matching turn. TinyASR output never reaches the saved messages.
      return updateLine(state, action.channel, (line) => ({
        ...line,
        committed: action.text.trim(),
        partial: "",
        closed: true,
      }));
    case "interrupt":
      // Discard the assistant's uncommitted caption; keep settled text.
      return updateLine(state, action.channel, (line) => ({
        ...line,
        partial: "",
        closed: true,
      }));
    case "fallback":
      // Text-driven captions (e.g. Groq's speechSynthesis assistant output).
      return updateLine(state, action.channel, (line) => ({
        ...line,
        committed: action.text.trim(),
        partial: "",
        closed: true,
      }));
  }
}

/** Text to render for a channel: settled text followed by the live partial. */
export function displayCaptionText(line: {
  committed: string;
  partial: string;
}): string {
  const committed = line.committed.trim();
  const partial = line.partial.trim();
  if (committed && partial) return `${committed} ${partial}`;
  return committed || partial;
}

export type { CaptionState };
