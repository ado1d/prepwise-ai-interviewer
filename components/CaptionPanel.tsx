"use client";

import type { CaptionReducerState } from "@/lib/captions/reducer";
import type { CaptionChannel } from "@/lib/captions/types";

interface CaptionPanelProps {
  state: CaptionReducerState;
  /** Translations per channel (e.g. Bengali), rendered under the original. */
  translations?: Partial<Record<CaptionChannel, string>>;
  /** Channel labels; defaults to "You" and "AI interviewer". */
  channelLabels?: Partial<Record<CaptionChannel, string>>;
  /** Accessible label for the translation line (default "বাংলা"). */
  translationLabel?: string;
  /** Optional hint shown under the status line (e.g. turn-level captions). */
  notice?: string | null;
}

const DEFAULT_LABELS: Record<CaptionChannel, string> = {
  user: "You",
  assistant: "AI interviewer",
};

const CHANNELS: CaptionChannel[] = ["user", "assistant"];

/**
 * Live, speaker-labelled captions, optionally with a translation line under
 * each channel. Settled lines are announced politely to screen readers; live
 * partial text is visual only so it does not spam assistive technology.
 */
const CaptionPanel = ({
  state,
  translations = {},
  channelLabels = {},
  translationLabel = "বাংলা",
  notice = null,
}: CaptionPanelProps) => {
  const loading = state.status === "loading";
  const unavailable = state.status === "error" || state.status === "unsupported";
  const ready = state.status === "ready";

  return (
    <section
      aria-label="Live captions"
      className="w-full max-w-3xl mt-4 rounded-lg border border-input bg-dark-200/60 p-4"
    >
      {loading && (
        <p role="status" className="mb-2 text-xs text-light-100/70">
          Loading live captions
          {typeof state.progress === "number" && state.progress > 0
            ? `… ${Math.round(state.progress * 100)}%`
            : "…"}
        </p>
      )}
      {unavailable && (
        <p role="status" className="mb-2 text-xs text-light-100/70">
          Captions unavailable — the call continues without captions.
        </p>
      )}
      {notice && (
        <p role="status" className="mb-2 text-xs text-light-100/70">
          {notice}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {CHANNELS.map((channel) => {
          const line = state[channel];
          const committed = line.committed.trim();
          const partial = line.partial.trim();
          const translation = (translations[channel] ?? "").trim();
          const label = channelLabels[channel] ?? DEFAULT_LABELS[channel];
          return (
            <div key={channel} className="rounded-md bg-dark-200 p-3 min-w-0">
              <div className="mb-1 text-xs font-medium uppercase tracking-wide text-primary-200">
                {label}
              </div>
              <p className="min-h-[1.5rem] text-sm leading-relaxed text-light-100 break-words">
                <span aria-live="polite" aria-atomic="true">
                  {committed}
                </span>
                {committed && partial ? " " : null}
                {partial ? (
                  <span aria-hidden="true" className="text-light-100/60">
                    {partial}
                  </span>
                ) : null}
                {!committed && !partial && ready ? (
                  <span aria-hidden="true" className="text-light-100/40">
                    …
                  </span>
                ) : null}
              </p>
              {translation ? (
                <p
                  lang="bn"
                  aria-live="polite"
                  className="mt-2 border-t border-input/60 pt-2 text-sm leading-relaxed text-primary-100/80 break-words"
                >
                  <span className="sr-only">{translationLabel}: </span>
                  {translation}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default CaptionPanel;
