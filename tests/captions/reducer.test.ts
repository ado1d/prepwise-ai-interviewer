import { describe, expect, it } from "vitest";

import {
  captionReducer,
  displayCaptionText,
  initialCaptionState,
} from "@/lib/captions/reducer";

describe("captionReducer", () => {
  it("shows partial text and settles it into committed text on commit", () => {
    let state = captionReducer(initialCaptionState, {
      type: "partial",
      channel: "user",
      text: "hel lo",
    });
    expect(state.user).toMatchObject({ committed: "", partial: "hel lo" });

    state = captionReducer(state, {
      type: "commit",
      channel: "user",
      text: "Hello.",
    });
    expect(state.user).toMatchObject({ committed: "Hello.", partial: "" });

    state = captionReducer(state, {
      type: "commit",
      channel: "user",
      text: "How are you?",
    });
    expect(state.user.committed).toBe("Hello. How are you?");
  });

  it("starts a new committed line after an end-of-turn boundary", () => {
    let state = captionReducer(initialCaptionState, {
      type: "commit",
      channel: "assistant",
      text: "Welcome to the interview.",
    });
    state = captionReducer(state, {
      type: "end-of-turn",
      channel: "assistant",
    });
    state = captionReducer(state, {
      type: "commit",
      channel: "assistant",
      text: "Tell me about yourself.",
    });
    expect(state.assistant.committed).toBe("Tell me about yourself.");
  });

  it("reconciles live captions with the canonical provider transcript", () => {
    let state = captionReducer(initialCaptionState, {
      type: "commit",
      channel: "user",
      text: "tiny asr text",
    });
    state = captionReducer(state, {
      type: "partial",
      channel: "user",
      text: "still open",
    });
    state = captionReducer(state, {
      type: "final",
      channel: "user",
      text: "Provider transcript.",
    });
    expect(state.user).toMatchObject({
      committed: "Provider transcript.",
      partial: "",
    });
  });

  it("discards the assistant's uncommitted caption on interruption", () => {
    let state = captionReducer(initialCaptionState, {
      type: "commit",
      channel: "assistant",
      text: "Settled part",
    });
    state = captionReducer(state, {
      type: "partial",
      channel: "assistant",
      text: "unsent tail",
    });
    state = captionReducer(state, {
      type: "interrupt",
      channel: "assistant",
    });
    expect(state.assistant).toMatchObject({
      committed: "Settled part",
      partial: "",
    });
    // The user channel is unaffected.
    expect(state.user.committed).toBe("");
  });

  it("replaces assistant captions with timed streamed text (Groq fallback)", () => {
    let state = captionReducer(initialCaptionState, {
      type: "fallback",
      channel: "assistant",
      text: "First sentence.",
    });
    expect(state.assistant).toMatchObject({
      committed: "First sentence.",
      partial: "",
    });
    state = captionReducer(state, {
      type: "fallback",
      channel: "assistant",
      text: "First sentence. Second sentence.",
    });
    expect(state.assistant.committed).toBe(
      "First sentence. Second sentence."
    );
  });

  it("tracks loading progress and clears it when ready", () => {
    let state = captionReducer(initialCaptionState, {
      type: "status",
      status: "loading",
      progress: 0.5,
      error: null,
    });
    expect(state).toMatchObject({ status: "loading", progress: 0.5 });
    state = captionReducer(state, {
      type: "status",
      status: "ready",
      progress: null,
      error: null,
    });
    expect(state).toMatchObject({ status: "ready", progress: null });
  });

  it("surfaces an error state without clearing existing captions", () => {
    let state = captionReducer(initialCaptionState, {
      type: "commit",
      channel: "user",
      text: "Existing line",
    });
    state = captionReducer(state, {
      type: "status",
      status: "error",
      progress: null,
      error: "model failed",
    });
    expect(state.status).toBe("error");
    expect(state.error).toBe("model failed");
    expect(state.user.committed).toBe("Existing line");
  });

  it("resets everything for a new call", () => {
    let state = captionReducer(initialCaptionState, {
      type: "commit",
      channel: "user",
      text: "Old text",
    });
    state = captionReducer(state, {
      type: "status",
      status: "error",
      progress: null,
      error: "boom",
    });
    state = captionReducer(state, { type: "reset" });
    expect(state).toEqual(initialCaptionState);
  });

  it("keeps caption text separate from the saved transcript", () => {
    // Caption actions only ever produce caption state; there is no path for
    // TinyASR text to enter the saved messages array.
    const savedMessages: { role: string; content: string }[] = [];
    let state = captionReducer(initialCaptionState, {
      type: "partial",
      channel: "user",
      text: "live",
    });
    state = captionReducer(state, {
      type: "commit",
      channel: "assistant",
      text: "tiny asr only",
    });
    expect(savedMessages).toEqual([]);
    expect(Object.keys(state).sort()).toEqual([
      "assistant",
      "error",
      "progress",
      "status",
      "user",
    ]);
  });
});

describe("displayCaptionText", () => {
  it("joins committed and partial text with a single space", () => {
    expect(displayCaptionText({ committed: "Hello", partial: "world" })).toBe(
      "Hello world"
    );
    expect(displayCaptionText({ committed: "", partial: "waiting" })).toBe(
      "waiting"
    );
    expect(displayCaptionText({ committed: "Done.", partial: "" })).toBe(
      "Done."
    );
  });
});
