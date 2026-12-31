/**
 * Debounced, coalescing caption translation queue.
 *
 * Pure and framework-free: the React hook feeds the latest text per channel
 * and receives translation updates. Behaviour:
 *   - waits `debounceMs` after text stops changing before translating;
 *   - coalesces dirty channels into one request;
 *   - allows only one in-flight request at a time;
 *   - ignores results that arrive after a reset or for stale text;
 *   - remembers successful translations in a bounded content cache;
 *   - never retries a failing text until it changes.
 */

export type TranslationChannel = "user" | "assistant";

export type TranslationStatus = "idle" | "loading" | "ready" | "error";

export interface TranslationItem {
  id: string;
  text: string;
}

export type TranslateFn = (
  items: TranslationItem[]
) => Promise<Record<string, string>>;

export interface CaptionTranslatorOptions {
  translate: TranslateFn;
  debounceMs?: number;
  cacheLimit?: number;
  onTranslation?: (channel: TranslationChannel, text: string) => void;
  onStatus?: (status: TranslationStatus) => void;
}

const CHANNELS: TranslationChannel[] = ["user", "assistant"];
const DEFAULT_DEBOUNCE_MS = 700;
const DEFAULT_CACHE_LIMIT = 200;

export class CaptionTranslator {
  private translate: TranslateFn;
  private debounceMs: number;
  private cacheLimit: number;
  private onTranslation?: CaptionTranslatorOptions["onTranslation"];
  private onStatus?: CaptionTranslatorOptions["onStatus"];

  private cache = new Map<string, string>();

  private latest: Partial<Record<TranslationChannel, string>> = {};
  private displayed: Partial<Record<TranslationChannel, string>> = {};
  private translatedFor: Partial<Record<TranslationChannel, string>> = {};
  private failedFor: Partial<Record<TranslationChannel, string>> = {};
  private inFlightTexts: Partial<Record<TranslationChannel, string>> = {};

  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private sequence = 0;
  private disposed = false;

  constructor(options: CaptionTranslatorOptions) {
    this.translate = options.translate;
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    this.cacheLimit = options.cacheLimit ?? DEFAULT_CACHE_LIMIT;
    this.onTranslation = options.onTranslation;
    this.onStatus = options.onStatus;
  }

  /** Queue the latest caption text for a channel. Empty text clears it. */
  update(channel: TranslationChannel, rawText: string): void {
    if (this.disposed) return;
    const text = rawText.trim();

    if (!text) {
      if (this.latest[channel]) {
        this.latest[channel] = "";
        this.translatedFor[channel] = "";
        this.failedFor[channel] = "";
        if (this.displayed[channel]) {
          this.displayed[channel] = "";
          this.onTranslation?.(channel, "");
        }
      }
      return;
    }

    if (this.latest[channel] === text) return;
    this.latest[channel] = text;

    // Immediate hit from the content cache: no API call needed.
    const cached = this.cache.get(text);
    if (cached !== undefined) {
      this.translatedFor[channel] = text;
      this.displayed[channel] = cached;
      this.onTranslation?.(channel, cached);
    }

    this.schedule();
  }

  /** Translate pending text immediately (skips the remaining debounce). */
  async flush(): Promise<void> {
    if (this.disposed || this.inFlight) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    const items: TranslationItem[] = [];
    const targets: Partial<Record<TranslationChannel, string>> = {};

    for (const channel of CHANNELS) {
      const text = this.latest[channel];
      if (!text) continue;
      if (this.translatedFor[channel] === text) continue;
      if (this.failedFor[channel] === text) continue;

      const cached = this.cache.get(text);
      if (cached !== undefined) {
        this.translatedFor[channel] = text;
        this.displayed[channel] = cached;
        this.onTranslation?.(channel, cached);
        continue;
      }

      items.push({ id: channel, text });
      targets[channel] = text;
    }

    if (items.length === 0) {
      this.onStatus?.(this.hasAnyText() ? "ready" : "idle");
      return;
    }

    const sequence = ++this.sequence;
    this.inFlight = true;
    this.inFlightTexts = targets;
    this.onStatus?.("loading");

    try {
      const result = await this.translate(items);
      if (this.disposed || sequence !== this.sequence) return;

      for (const channel of CHANNELS) {
        const target = targets[channel];
        if (!target) continue;
        const value =
          typeof result[channel] === "string" ? result[channel].trim() : "";
        if (!value) continue;

        this.cacheSet(target, value);
        // Only show a result if the caption has not moved on meanwhile.
        if (this.latest[channel] === target) {
          this.translatedFor[channel] = target;
          this.displayed[channel] = value;
          this.onTranslation?.(channel, value);
        }
      }
      this.onStatus?.(this.needsTranslation() ? "loading" : "ready");
    } catch {
      if (this.disposed || sequence !== this.sequence) return;
      // Don't retry automatically; the channel is retried when its text changes.
      for (const channel of CHANNELS) {
        const target = targets[channel];
        if (target) this.failedFor[channel] = target;
      }
      this.onStatus?.("error");
    } finally {
      if (sequence === this.sequence) {
        this.inFlight = false;
        this.inFlightTexts = {};
        if (!this.disposed) this.schedule();
      }
    }
  }

  /** Cancel pending/in-flight work and drop all current text. */
  reset(): void {
    this.sequence += 1;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.latest = {};
    this.displayed = {};
    this.translatedFor = {};
    this.failedFor = {};
    this.inFlightTexts = {};
    this.inFlight = false;
    this.onStatus?.("idle");
  }

  /** Release timers and ignore any late results. */
  dispose(): void {
    if (this.disposed) return;
    this.reset();
    this.disposed = true;
  }

  /** Latest translation emitted for a channel ("" if none). */
  getTranslation(channel: TranslationChannel): string {
    return this.displayed[channel] ?? "";
  }

  private hasAnyText(): boolean {
    return CHANNELS.some((channel) => !!this.latest[channel]);
  }

  private needsTranslation(): boolean {
    return CHANNELS.some((channel) => {
      const text = this.latest[channel];
      if (!text) return false;
      if (this.translatedFor[channel] === text) return false;
      if (this.failedFor[channel] === text) return false;
      if (this.inFlightTexts[channel] === text) return false;
      return true;
    });
  }

  private schedule(): void {
    if (this.disposed || this.timer || this.inFlight) return;
    if (!this.needsTranslation()) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.debounceMs);
  }

  private cacheSet(text: string, translation: string): void {
    this.cache.set(text, translation);
    if (this.cache.size > this.cacheLimit) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
  }
}
