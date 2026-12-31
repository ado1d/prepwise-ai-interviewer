/**
 * Caption engine.
 *
 * Owns the TinyASR worker, loads the pinned model, and routes 16 kHz mono
 * audio for the `user` and `assistant` channels into two recognition sessions.
 * The engine never throws into the call flow: any failure surfaces as an
 * `error` status so the voice call can continue without captions.
 */

import type { CaptionLanguage } from "./languages";
import {
  joinWords,
  type CaptionChannel,
  type CaptionEngineEvent,
  type CaptionStatusInfo,
  type TinyAsrEvent,
} from "./types";

const ASSET_BASE = "/tinyasr";
const WORKER_URL = `${ASSET_BASE}/caption-worker.js`;
const CHANNELS: CaptionChannel[] = ["user", "assistant"];

let nextGeneration = 0;

interface EngineCallbacks {
  onEvent?: (event: CaptionEngineEvent) => void;
  onStatus?: (status: CaptionStatusInfo) => void;
}

export interface CaptionEngineOptions extends EngineCallbacks {
  language: CaptionLanguage;
  /** Test seam: inject a worker instead of creating a real one. */
  workerFactory?: () => Worker;
  /** Test seam: inject fetch. */
  fetcher?: typeof fetch;
  /** Override the static asset base (defaults to /tinyasr). */
  assetBase?: string;
}

interface WorkerReadyMessage {
  type: "ready";
  generation: number;
}

interface WorkerEventsMessage {
  type: "events";
  generation: number;
  channel: CaptionChannel;
  epoch: number;
  events: TinyAsrEvent[];
}

interface WorkerErrorMessage {
  type: "error";
  generation: number;
  channel?: CaptionChannel;
  message: string;
}

type WorkerMessage = WorkerReadyMessage | WorkerEventsMessage | WorkerErrorMessage;

function isSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof WebAssembly !== "undefined" &&
    typeof Worker !== "undefined" &&
    typeof AudioWorkletNode !== "undefined"
  );
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}

async function gunzip(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const header = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (header.length < 2 || header[0] !== 0x1f || header[1] !== 0x8b) {
    return buffer;
  }
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser cannot decompress the caption model");
  }
  const stream = new Blob([buffer])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

export class CaptionEngine {
  private language: CaptionLanguage;
  private callbacks: EngineCallbacks;
  private workerFactory?: () => Worker;
  private fetcher: typeof fetch;
  private assetBase: string;

  private worker: Worker | null = null;
  private generation = -1;
  private started = false;
  private stopped = false;
  private ready = false;

  private channelEpoch: Record<CaptionChannel, number> = {
    user: 0,
    assistant: 0,
  };
  private suppressed: Record<CaptionChannel, boolean> = {
    user: false,
    assistant: false,
  };

  constructor(options: CaptionEngineOptions) {
    this.language = options.language;
    this.callbacks = options;
    this.workerFactory = options.workerFactory;
    this.fetcher =
      options.fetcher ??
      ((...args: Parameters<typeof fetch>) => fetch(...args));
    this.assetBase = options.assetBase ?? ASSET_BASE;
  }

  /**
   * Start loading the runtime and model, then open the worker. Resolves once
   * the load has been initiated; readiness arrives through `onStatus`.
   */
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.generation = ++nextGeneration;

    if (!this.workerFactory && !isSupported()) {
      this.emitStatus({
        status: "unsupported",
        progress: null,
        error: "Live captions are not supported in this browser.",
      });
      return;
    }

    try {
      this.emitStatus({ status: "loading", progress: 0, error: null });

      const base = this.assetBase;
      const [wasm, vad] = await Promise.all([
        this.loadWasm(base),
        this.loadGzip(`${base}/silero_vad.onnx.gz`),
      ]);
      if (this.stopped) return;

      const model = await this.loadModel(
        `${base}/models/${this.language.model}`,
        (progress) => {
          if (!this.stopped) {
            this.emitStatus({ status: "loading", progress, error: null });
          }
        }
      );
      if (this.stopped) return;

      const worker = this.workerFactory
        ? this.workerFactory()
        : new Worker(WORKER_URL);
      this.worker = worker;
      worker.onmessage = (event: MessageEvent) =>
        this.handleWorkerMessage(event.data as WorkerMessage);
      worker.onerror = () =>
        this.fail("The caption engine failed to start.");

      worker.postMessage(
        {
          type: "init",
          generation: this.generation,
          wasm,
          vad,
          model,
          language: this.language.code,
        },
        [wasm, vad, model]
      );
    } catch (error) {
      this.fail(errorMessage(error, "Captions are unavailable."));
    }
  }

  /** Feed a 16 kHz mono chunk from a provider's audio tap. */
  pushAudio(channel: CaptionChannel, samples: Float32Array): void {
    if (!this.ready || this.stopped || !this.worker) return;
    if (this.suppressed[channel]) return;
    if (!samples || samples.length === 0) return;

    const copy = samples.slice();
    this.worker.postMessage(
      {
        type: "audio",
        generation: this.generation,
        channel,
        epoch: this.channelEpoch[channel],
        samples: copy,
      },
      [copy.buffer]
    );
  }

  /**
   * Assistant was interrupted: stop feeding its channel and drop the open
   * TinyASR session so no stale partial text survives.
   */
  interrupt(channel: CaptionChannel): void {
    if (this.stopped) return;
    this.suppressed[channel] = true;
    this.resetChannel(channel);
  }

  /** Assistant started speaking again after an interruption. */
  resume(channel: CaptionChannel): void {
    if (this.stopped) return;
    if (!this.suppressed[channel]) return;
    this.suppressed[channel] = false;
    this.resetChannel(channel);
  }

  /**
   * A canonical provider transcript for the channel arrived. Reset the TinyASR
   * session so later events from that turn cannot append to the final text.
   */
  finalize(channel: CaptionChannel): void {
    if (this.stopped) return;
    this.resetChannel(channel);
  }

  /** Tear down the worker and release resources. Safe to call repeatedly. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.ready = false;
    const worker = this.worker;
    this.worker = null;
    if (worker) {
      try {
        worker.postMessage({ type: "close" });
      } catch {
        /* worker already gone */
      }
      try {
        worker.terminate();
      } catch {
        /* already terminated */
      }
    }
  }

  private resetChannel(channel: CaptionChannel): void {
    this.channelEpoch[channel] += 1;
    if (!this.ready || !this.worker) return;
    try {
      this.worker.postMessage({
        type: "reset",
        generation: this.generation,
        channel,
        epoch: this.channelEpoch[channel],
      });
    } catch {
      /* worker unavailable */
    }
  }

  private handleWorkerMessage(message: WorkerMessage): void {
    if (this.stopped || !message || typeof message !== "object") return;
    if (message.generation !== this.generation) return;

    switch (message.type) {
      case "ready":
        this.ready = true;
        this.emitStatus({ status: "ready", progress: null, error: null });
        break;
      case "events": {
        if (message.epoch !== this.channelEpoch[message.channel]) return;
        if (!Array.isArray(message.events)) return;
        for (const event of message.events) {
          this.handleTinyAsrEvent(message.channel, event);
        }
        break;
      }
      case "error":
        this.fail(message.message || "Captions are unavailable.");
        break;
    }
  }

  private handleTinyAsrEvent(channel: CaptionChannel, event: TinyAsrEvent): void {
    if (!event || typeof event !== "object") return;

    switch (event.type) {
      case "partial": {
        const text = joinWords([...(event.open ?? []), ...(event.tail ?? [])]);
        this.callbacks.onEvent?.({
          type: "partial",
          channel,
          text,
        });
        break;
      }
      case "commit": {
        const text = joinWords(event.words);
        if (text) this.callbacks.onEvent?.({ type: "commit", channel, text });
        break;
      }
      case "replace": {
        const text = joinWords(event.words);
        this.callbacks.onEvent?.({ type: "replace", channel, text });
        break;
      }
      case "eou": {
        if ((event.p ?? 0) > 0.5) {
          this.callbacks.onEvent?.({ type: "end-of-turn", channel });
        }
        break;
      }
    }
  }

  private fail(message: string): void {
    if (this.stopped) return;
    this.ready = false;
    const worker = this.worker;
    this.worker = null;
    if (worker) {
      try {
        worker.terminate();
      } catch {
        /* already terminated */
      }
    }
    this.emitStatus({ status: "error", progress: null, error: message });
  }

  private emitStatus(status: CaptionStatusInfo): void {
    this.callbacks.onStatus?.(status);
  }

  private async loadWasm(base: string): Promise<ArrayBuffer> {
    // Prefer the relaxed-SIMD build where the browser validates it.
    try {
      const relaxed = await this.fetcher(`${base}/tinyasr-relaxed.wasm`);
      if (relaxed.ok) {
        const buffer = await relaxed.arrayBuffer();
        if (WebAssembly.validate(buffer)) return buffer;
      }
    } catch {
      /* fall back to the baseline build */
    }

    const response = await this.fetcher(`${base}/tinyasr.wasm`);
    if (!response.ok) {
      throw new Error(`Failed to load the caption runtime (HTTP ${response.status})`);
    }
    return response.arrayBuffer();
  }

  private async loadGzip(url: string): Promise<ArrayBuffer> {
    const response = await this.fetcher(url);
    if (!response.ok) {
      throw new Error(`Failed to load caption assets (HTTP ${response.status})`);
    }
    return gunzip(await response.arrayBuffer());
  }

  private async loadModel(
    url: string,
    onProgress: (progress: number) => void
  ): Promise<ArrayBuffer> {
    const response = await this.fetcher(url);
    if (!response.ok) {
      throw new Error(`Failed to download the caption model (HTTP ${response.status})`);
    }

    const fallbackTotal = this.language.modelSizeMb * 1024 * 1024;
    const total = Number(response.headers?.get("content-length")) || fallbackTotal;

    if (!response.body) {
      return gunzip(await response.arrayBuffer());
    }

    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        parts.push(value);
        received += value.byteLength;
        onProgress(total > 0 ? Math.min(1, received / total) : 0);
      }
    }

    const merged = new Uint8Array(received);
    let offset = 0;
    for (const part of parts) {
      merged.set(part, offset);
      offset += part.byteLength;
    }
    return gunzip(merged.buffer);
  }
}

export { CHANNELS as CAPTION_CHANNELS };
