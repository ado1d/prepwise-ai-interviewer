import { describe, expect, it, vi } from "vitest";

import { CaptionEngine } from "@/lib/captions/engine";
import { resolveCaptionLanguage } from "@/lib/captions/languages";
import type {
  CaptionEngineEvent,
  CaptionStatusInfo,
} from "@/lib/captions/types";

class FakeWorker {
  messages: Record<string, unknown>[] = [];
  terminated = false;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;

  postMessage(message: Record<string, unknown>) {
    this.messages.push(message);
  }

  terminate() {
    this.terminated = true;
  }

  emit(data: Record<string, unknown>) {
    this.onmessage?.({ data } as MessageEvent);
  }

  ofType(type: string) {
    return this.messages.filter((message) => message.type === type);
  }
}

const okBody = (bytes = 16) => new Uint8Array(bytes).fill(7);

function fakeFetch(options: { failModel?: boolean } = {}) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/tinyasr-relaxed.wasm")) {
      // Not valid wasm -> the engine falls back to the baseline build.
      return new Response(new Uint8Array([0, 97, 115, 109]), { status: 200 });
    }
    if (url.endsWith("/tinyasr.wasm")) {
      return new Response(new Uint8Array([0, 97, 115, 109]), { status: 200 });
    }
    if (url.endsWith("silero_vad.onnx.gz")) {
      return new Response(okBody(), { status: 200 });
    }
    if (url.includes("/models/")) {
      if (options.failModel) {
        return new Response("nope", { status: 404 });
      }
      return new Response(okBody(64), {
        status: 200,
        headers: { "content-length": "64" },
      });
    }
    return new Response("not found", { status: 404 });
  }) as unknown as typeof fetch;
}

function makeEngine(overrides: {
  failModel?: boolean;
  worker?: FakeWorker;
} = {}) {
  const worker = overrides.worker ?? new FakeWorker();
  const statuses: CaptionStatusInfo[] = [];
  const events: CaptionEngineEvent[] = [];
  const engine = new CaptionEngine({
    language: resolveCaptionLanguage("en"),
    workerFactory: () => worker as unknown as Worker,
    fetcher: fakeFetch({ failModel: overrides.failModel }),
    onStatus: (status) => statuses.push(status),
    onEvent: (event) => events.push(event),
  });
  return { engine, worker, statuses, events };
}

async function readyEngine() {
  const ctx = makeEngine();
  await ctx.engine.start();
  const init = ctx.worker.ofType("init")[0];
  const generation = init.generation as number;
  ctx.worker.emit({ type: "ready", generation });
  return { ...ctx, generation };
}

describe("CaptionEngine", () => {
  it("loads assets, sends init with the selected language, and becomes ready", async () => {
    const { engine, worker, statuses } = makeEngine();
    await engine.start();

    expect(statuses[0]).toMatchObject({ status: "loading" });
    const init = worker.ofType("init");
    expect(init).toHaveLength(1);
    expect(init[0].language).toBe("en");
    expect(init[0].wasm).toBeInstanceOf(ArrayBuffer);
    expect(init[0].vad).toBeInstanceOf(ArrayBuffer);
    expect(init[0].model).toBeInstanceOf(ArrayBuffer);

    worker.emit({ type: "ready", generation: init[0].generation as number });
    expect(statuses.at(-1)?.status).toBe("ready");
  });

  it("drops audio until ready and tags chunks with channel and epoch", async () => {
    const { engine, worker, generation } = await readyEngine();

    engine.pushAudio("user", new Float32Array([0.1, 0.2]));
    const audio = worker.ofType("audio");
    expect(audio).toHaveLength(1);
    expect(audio[0]).toMatchObject({
      channel: "user",
      epoch: 0,
      generation,
    });
    expect(audio[0].samples).toBeInstanceOf(Float32Array);

    engine.pushAudio("assistant", new Float32Array([0.3]));
    expect(worker.ofType("audio")[1]).toMatchObject({
      channel: "assistant",
      epoch: 0,
    });
  });

  it("turns TinyASR session events into caption events", async () => {
    const { worker, events, generation } = await readyEngine();

    worker.emit({
      type: "events",
      generation,
      channel: "user",
      epoch: 0,
      events: [
        { type: "partial", open: [{ text: "hel" }], tail: [{ text: "lo" }] },
        { type: "commit", words: [{ text: "Hello." }] },
        { type: "eou", at: 1, p: 0.2 },
        { type: "eou", at: 2, p: 0.9 },
        { type: "replace", words: [{ text: "Hello.", start: 0, end: 1 }] },
      ],
    });

    expect(events).toEqual([
      { type: "partial", channel: "user", text: "hel lo" },
      { type: "commit", channel: "user", text: "Hello." },
      { type: "end-of-turn", channel: "user" },
      { type: "replace", channel: "user", text: "Hello." },
    ]);
  });

  it("ignores events from stale epochs and generations", async () => {
    const { worker, events, generation } = await readyEngine();

    worker.emit({
      type: "events",
      generation: generation + 1,
      channel: "user",
      epoch: 0,
      events: [{ type: "commit", words: [{ text: "stale gen" }] }],
    });
    worker.emit({
      type: "events",
      generation,
      channel: "user",
      epoch: 5,
      events: [{ type: "commit", words: [{ text: "stale epoch" }] }],
    });
    expect(events).toEqual([]);
  });

  it("interrupts the assistant: suppresses audio, clears the session, and resumes with a new epoch", async () => {
    const { engine, worker, events, generation } = await readyEngine();

    engine.interrupt("assistant");
    expect(worker.ofType("reset")).toHaveLength(1);
    expect(worker.ofType("reset")[0]).toMatchObject({
      channel: "assistant",
      epoch: 1,
    });

    // Audio is dropped while suppressed.
    engine.pushAudio("assistant", new Float32Array([0.1]));
    expect(worker.ofType("audio")).toHaveLength(0);

    // Late events from the old epoch are discarded.
    worker.emit({
      type: "events",
      generation,
      channel: "assistant",
      epoch: 0,
      events: [{ type: "commit", words: [{ text: "late" }] }],
    });
    expect(events).toEqual([]);

    engine.resume("assistant");
    expect(worker.ofType("reset")[1]).toMatchObject({
      channel: "assistant",
      epoch: 2,
    });

    engine.pushAudio("assistant", new Float32Array([0.2]));
    const audio = worker.ofType("audio");
    expect(audio).toHaveLength(1);
    expect(audio[0]).toMatchObject({ channel: "assistant", epoch: 2 });
  });

  it("resets the session when a canonical provider transcript settles", async () => {
    const { engine, worker, events, generation } = await readyEngine();

    engine.finalize("user");
    expect(worker.ofType("reset")[0]).toMatchObject({
      channel: "user",
      epoch: 1,
    });

    worker.emit({
      type: "events",
      generation,
      channel: "user",
      epoch: 0,
      events: [{ type: "commit", words: [{ text: "late" }] }],
    });
    expect(events).toEqual([]);

    engine.pushAudio("user", new Float32Array([0.1]));
    expect(worker.ofType("audio")[0]).toMatchObject({ epoch: 1 });
  });

  it("reports an error without throwing when the model cannot be downloaded", async () => {
    const { engine, worker, statuses } = makeEngine({ failModel: true });
    await expect(engine.start()).resolves.toBeUndefined();
    expect(statuses.at(-1)?.status).toBe("error");
    expect(statuses.at(-1)?.error).toMatch(/caption model/i);
    expect(worker.terminated).toBe(false);

    // Subsequent audio is a no-op rather than an exception.
    expect(() => engine.pushAudio("user", new Float32Array([0.1]))).not.toThrow();
  });

  it("stops the worker and ignores audio after stop", async () => {
    const { engine, worker } = await readyEngine();
    engine.stop();
    expect(worker.ofType("close")).toHaveLength(1);
    expect(worker.terminated).toBe(true);

    engine.pushAudio("user", new Float32Array([0.1]));
    expect(worker.ofType("audio")).toHaveLength(0);
  });

  it("terminates the worker if the worker reports an error", async () => {
    const { worker, statuses, generation } = await readyEngine();
    worker.emit({
      type: "error",
      generation,
      message: "wasm trap",
    });
    expect(statuses.at(-1)).toMatchObject({
      status: "error",
      error: "wasm trap",
    });
    expect(worker.terminated).toBe(true);
  });
});
