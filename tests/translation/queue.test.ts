import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CaptionTranslator,
  type TranslationChannel,
} from "@/lib/translation/queue";

type Update = [TranslationChannel, string];

function collectUpdates(updates: Update[]) {
  return (channel: TranslationChannel, text: string) => {
    updates.push([channel, text]);
  };
}

function echoTranslate() {
  return vi.fn(async (items: { id: string; text: string }[]) =>
    Object.fromEntries(items.map((item) => [item.id, `bn:${item.text}`]))
  );
}

function deferredTranslate(
  resolvers: Array<(value: Record<string, string>) => void>
) {
  return vi.fn((items: { id: string; text: string }[]) => {
    void items;
    return new Promise<Record<string, string>>((resolve) => {
      resolvers.push(resolve);
    });
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("CaptionTranslator", () => {
  it("debounces text changes and coalesces both channels into one request", async () => {
    const translate = echoTranslate();
    const updates: Update[] = [];
    const translator = new CaptionTranslator({
      translate,
      debounceMs: 700,
      onTranslation: collectUpdates(updates),
    });

    translator.update("user", "hello");
    translator.update("assistant", "hi there");
    translator.update("user", "hello world");

    expect(translate).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(699);
    expect(translate).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(translate).toHaveBeenCalledTimes(1);
    expect(translate.mock.calls[0][0]).toEqual([
      { id: "user", text: "hello world" },
      { id: "assistant", text: "hi there" },
    ]);
    expect(updates).toContainEqual(["user", "bn:hello world"]);
    expect(updates).toContainEqual(["assistant", "bn:hi there"]);
    expect(translator.getTranslation("user")).toBe("bn:hello world");
  });

  it("serves repeated text from cache without another request", async () => {
    const translate = echoTranslate();
    const updates: Update[] = [];
    const translator = new CaptionTranslator({
      translate,
      onTranslation: collectUpdates(updates),
    });

    translator.update("user", "hello");
    await vi.advanceTimersByTimeAsync(700);
    expect(translate).toHaveBeenCalledTimes(1);

    translator.update("user", "");
    translator.update("user", "hello");

    expect(updates.at(-1)).toEqual(["user", "bn:hello"]);
    await vi.advanceTimersByTimeAsync(700);
    expect(translate).toHaveBeenCalledTimes(1);
  });

  it("clears the translation when the caption text becomes empty", async () => {
    const translate = echoTranslate();
    const updates: Update[] = [];
    const translator = new CaptionTranslator({
      translate,
      onTranslation: collectUpdates(updates),
    });

    translator.update("user", "hello");
    await vi.advanceTimersByTimeAsync(700);
    translator.update("user", "   ");

    expect(updates.at(-1)).toEqual(["user", ""]);
    expect(translator.getTranslation("user")).toBe("");
  });

  it("keeps one in-flight request and ignores stale results", async () => {
    const resolvers: Array<(value: Record<string, string>) => void> = [];
    const translate = deferredTranslate(resolvers);
    const updates: Update[] = [];
    const translator = new CaptionTranslator({
      translate,
      debounceMs: 700,
      onTranslation: collectUpdates(updates),
    });

    translator.update("user", "one");
    await vi.advanceTimersByTimeAsync(700);
    expect(translate).toHaveBeenCalledTimes(1);

    // New text arrives while the first request is still in flight.
    translator.update("user", "two");
    await vi.advanceTimersByTimeAsync(700);
    expect(translate).toHaveBeenCalledTimes(1);

    // The first response is now stale and must not be displayed.
    resolvers[0]({ user: "bn:one" });
    await vi.advanceTimersByTimeAsync(0);
    expect(updates).toEqual([]);

    // The new text is requested once the in-flight request finished.
    await vi.advanceTimersByTimeAsync(700);
    expect(translate).toHaveBeenCalledTimes(2);
    expect(translate.mock.calls[1][0]).toEqual([
      { id: "user", text: "two" },
    ]);

    resolvers[1]({ user: "bn:two" });
    await vi.advanceTimersByTimeAsync(0);
    expect(updates).toContainEqual(["user", "bn:two"]);
  });

  it("ignores in-flight results after reset", async () => {
    const resolvers: Array<(value: Record<string, string>) => void> = [];
    const translate = deferredTranslate(resolvers);
    const updates: Update[] = [];
    const translator = new CaptionTranslator({
      translate,
      debounceMs: 700,
      onTranslation: collectUpdates(updates),
    });

    translator.update("user", "hello");
    await vi.advanceTimersByTimeAsync(700);
    expect(translate).toHaveBeenCalledTimes(1);

    translator.reset();
    resolvers[0]({ user: "bn:hello" });
    await vi.advanceTimersByTimeAsync(0);
    expect(updates).toEqual([]);

    translator.update("user", "again");
    await vi.advanceTimersByTimeAsync(700);
    expect(translate).toHaveBeenCalledTimes(2);
    expect(translate.mock.calls[1][0]).toEqual([
      { id: "user", text: "again" },
    ]);
  });

  it("does not retry a failed text until it changes", async () => {
    const translate = vi.fn(async () => {
      throw new Error("upstream failed");
    });
    const statuses: string[] = [];
    const translator = new CaptionTranslator({
      translate,
      debounceMs: 700,
      onStatus: (status) => statuses.push(status),
    });

    translator.update("user", "hello");
    await vi.advanceTimersByTimeAsync(700);
    expect(translate).toHaveBeenCalledTimes(1);
    expect(statuses.at(-1)).toBe("error");

    await vi.advanceTimersByTimeAsync(5000);
    expect(translate).toHaveBeenCalledTimes(1);

    translator.update("user", "hello there");
    await vi.advanceTimersByTimeAsync(700);
    expect(translate).toHaveBeenCalledTimes(2);
  });

  it("flushes immediately when asked", async () => {
    const translate = echoTranslate();
    const updates: Update[] = [];
    const translator = new CaptionTranslator({
      translate,
      onTranslation: collectUpdates(updates),
    });

    translator.update("assistant", "quick");
    await translator.flush();
    expect(translate).toHaveBeenCalledTimes(1);
    expect(updates).toContainEqual(["assistant", "bn:quick"]);
  });
});
