"use client";

import Image from "next/image";
import { useEffect, useReducer, useRef, useState } from "react";

import CaptionPanel from "@/components/CaptionPanel";
import { useCaptionTranslation } from "@/hooks/useCaptionTranslation";
import { CaptionEngine } from "@/lib/captions/engine";
import { findCaptionLanguage } from "@/lib/captions/languages";
import {
  captionReducer,
  displayCaptionText,
  initialCaptionState,
} from "@/lib/captions/reducer";
import type {
  PracticeLanguage,
  PracticeLevel,
} from "@/lib/language/languages";
import { cn } from "@/lib/utils";
import {
  DEFAULT_VOICE_PROVIDER,
  createVoiceSession,
  resolveProvider,
} from "@/lib/voice";
import type {
  VoiceProvider,
  VoiceSession,
  VoiceSetupPayload,
} from "@/lib/voice/types";

enum CallStatus {
  INACTIVE = "INACTIVE",
  CONNECTING = "CONNECTING",
  ACTIVE = "ACTIVE",
  FINISHED = "FINISHED",
}

const PROVIDER_LABELS: Record<VoiceProvider, string> = {
  openai: "OpenAI Realtime",
  gemini: "Gemini Live",
  groq: "Groq Voice",
};

interface LanguageCoachProps {
  userName: string;
  language: PracticeLanguage;
  level: PracticeLevel;
  topic: string;
  onCallStateChange?: (active: boolean) => void;
}

/**
 * Live voice session with a language coach. Mirrors the interview Agent's
 * lifecycle but is dedicated to language practice: no interview tools, a
 * target-language prompt on the server, and bilingual Bengali captions.
 */
const LanguageCoach = ({
  userName,
  language,
  level,
  topic,
  onCallStateChange,
}: LanguageCoachProps) => {
  const [callStatus, setCallStatus] = useState<CallStatus>(
    CallStatus.INACTIVE
  );
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [provider, setProvider] = useState<VoiceProvider>(
    DEFAULT_VOICE_PROVIDER
  );
  const [captionState, dispatchCaption] = useReducer(
    captionReducer,
    initialCaptionState
  );
  const [notice, setNotice] = useState<string | null>(null);

  const sessionRef = useRef<VoiceSession | null>(null);
  const captionEngineRef = useRef<CaptionEngine | null>(null);

  useEffect(() => {
    const saved =
      typeof window !== "undefined"
        ? window.localStorage.getItem("voice-provider")
        : null;
    setProvider(resolveProvider(saved ?? undefined));
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem("voice-provider", provider);
    }
  }, [provider]);

  useEffect(() => {
    const active =
      callStatus === CallStatus.CONNECTING ||
      callStatus === CallStatus.ACTIVE;
    onCallStateChange?.(active);
  }, [callStatus, onCallStateChange]);

  // Clean up the voice session and captions on unmount.
  useEffect(() => {
    return () => {
      sessionRef.current?.disconnect();
      sessionRef.current = null;
      captionEngineRef.current?.stop();
      captionEngineRef.current = null;
    };
  }, []);

  const liveCaptionLanguage = language.liveCaptionCode
    ? findCaptionLanguage(language.liveCaptionCode)
    : null;
  const captionNotice = liveCaptionLanguage
    ? null
    : `Live word-by-word captions aren't available for ${language.label}. Captions update after each turn.`;

  const translationEnabled = language.code !== "bn";
  const userText = displayCaptionText(captionState.user);
  const assistantText = displayCaptionText(captionState.assistant);
  const { translations, reset: resetTranslations } = useCaptionTranslation({
    texts: { user: userText, assistant: assistantText },
    enabled: translationEnabled,
    targetLanguage: "bn",
  });

  const stopCaptions = () => {
    captionEngineRef.current?.stop();
    captionEngineRef.current = null;
  };

  const handleCall = async () => {
    if (
      callStatus === CallStatus.CONNECTING ||
      callStatus === CallStatus.ACTIVE
    ) {
      return;
    }

    setNotice(null);
    setCallStatus(CallStatus.CONNECTING);
    dispatchCaption({ type: "reset" });
    resetTranslations();

    try {
      // 1. Ask the server for the language-mode setup payload.
      const sessionResponse = await fetch("/api/realtime-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "language",
          provider,
          language: language.code,
          level,
          topic,
          nativeLanguage: "bn",
        }),
      });

      if (!sessionResponse.ok) {
        const data = await sessionResponse.json().catch(() => ({}));
        throw new Error(data.error || "Failed to start the session");
      }

      const payload = (await sessionResponse.json()) as VoiceSetupPayload;

      // 2. Start the caption engine when this language has a TinyASR model.
      stopCaptions();
      let captionEngine: CaptionEngine | null = null;
      if (liveCaptionLanguage) {
        captionEngine = new CaptionEngine({
          language: liveCaptionLanguage,
          onEvent: (event) => dispatchCaption(event),
          onStatus: (status) =>
            dispatchCaption({ type: "status", ...status }),
        });
        captionEngineRef.current = captionEngine;
        void captionEngine.start();
      }

      // 3. Build the provider session. Provider transcripts remain canonical.
      const session = createVoiceSession(provider, payload, {
        onUserMessage: (text) => {
          captionEngine?.finalize("user");
          dispatchCaption({ type: "final", channel: "user", text });
        },
        onAssistantMessage: (text) => {
          captionEngine?.finalize("assistant");
          dispatchCaption({ type: "final", channel: "assistant", text });
        },
        onSpeakingStart: () => {
          setIsSpeaking(true);
          captionEngine?.resume("assistant");
        },
        onSpeakingEnd: () => setIsSpeaking(false),
        onInterrupted: () => {
          setIsSpeaking(false);
          captionEngine?.interrupt("assistant");
          dispatchCaption({ type: "interrupt", channel: "assistant" });
        },
        onFunctionCall: () => {
          /* language practice has no tools */
        },
        onError: (message) => {
          console.error("Voice error:", message);
          setNotice(message);
        },
        onAssistantCaption: (text) =>
          dispatchCaption({ type: "fallback", channel: "assistant", text }),
      });

      // 4. Attach the caption tap before connecting.
      if (captionEngine) {
        session.setAudioTap?.({
          push: (channel, samples) =>
            captionEngine?.pushAudio(channel, samples),
        });
      }
      sessionRef.current = session;

      // 5. Establish the connection.
      await session.connect();
      setCallStatus(CallStatus.ACTIVE);
    } catch (error) {
      console.error("Failed to start practice call:", error);
      sessionRef.current?.disconnect();
      sessionRef.current = null;
      stopCaptions();
      setCallStatus(CallStatus.INACTIVE);

      const message =
        error instanceof Error ? error.message : "Unknown error";
      if (message.toLowerCase().includes("permission")) {
        alert(
          "Microphone access was denied. Allow microphone access in your browser and try again."
        );
      } else {
        alert(`Could not start the practice call.\n\n${message}`);
      }
    }
  };

  const handleDisconnect = () => {
    setCallStatus(CallStatus.FINISHED);
    sessionRef.current?.disconnect();
    sessionRef.current = null;
    stopCaptions();
  };

  const toggleDisabled =
    callStatus === CallStatus.CONNECTING || callStatus === CallStatus.ACTIVE;

  return (
    <>
      <div className="call-view">
        {/* AI language coach card */}
        <div className="card-interviewer">
          <div className="avatar">
            <Image
              src="/ai-avatar.png"
              alt="AI language coach"
              width={65}
              height={54}
              className="object-cover"
            />
            {isSpeaking && <span className="animate-speak" />}
          </div>
          <h3>{language.label} Coach</h3>
          <p className="text-center text-sm text-light-100/70">
            {level} · {topic}
          </p>
        </div>

        {/* User profile card */}
        <div className="card-border">
          <div className="card-content">
            <Image
              src="/user-avatar.png"
              alt="profile-image"
              width={539}
              height={539}
              className="rounded-full object-cover size-[120px]"
            />
            <h3>{userName}</h3>
          </div>
        </div>
      </div>

      {/* Bilingual captions: original + Bengali translation */}
      {callStatus !== CallStatus.INACTIVE && (
        <CaptionPanel
          state={captionState}
          translations={translations}
          channelLabels={{ user: "You", assistant: "AI coach" }}
          translationLabel="বাংলা"
          notice={captionNotice}
        />
      )}

      {notice && (
        <p role="status" className="w-full max-w-3xl mt-3 text-sm text-yellow-200/90">
          {notice}
        </p>
      )}

      {/* Provider switch */}
      <div className="w-full flex justify-center mt-4">
        <div
          role="group"
          aria-label="Voice provider"
          className="inline-flex items-center rounded-full border border-input bg-dark-200 p-1"
        >
          {(Object.keys(PROVIDER_LABELS) as VoiceProvider[]).map((p) => (
            <button
              key={p}
              type="button"
              disabled={toggleDisabled}
              onClick={() => setProvider(p)}
              className={cn(
                "px-3 py-1.5 text-xs font-medium rounded-full transition-colors cursor-pointer",
                toggleDisabled && "cursor-not-allowed opacity-50",
                provider === p
                  ? "bg-primary-200 text-dark-100"
                  : "text-light-100 hover:text-primary-100"
              )}
            >
              {PROVIDER_LABELS[p]}
            </button>
          ))}
        </div>
      </div>

      <div className="w-full flex justify-center">
        {callStatus !== CallStatus.ACTIVE ? (
          <button className="relative btn-call" onClick={() => handleCall()}>
            <span
              className={cn(
                "absolute animate-ping rounded-full opacity-75",
                callStatus !== CallStatus.CONNECTING && "hidden"
              )}
            />

            <span className="relative">
              {callStatus === CallStatus.INACTIVE ||
              callStatus === CallStatus.FINISHED
                ? "Call"
                : ". . ."}
            </span>
          </button>
        ) : (
          <button
            className="btn-disconnect"
            onClick={() => handleDisconnect()}
          >
            End
          </button>
        )}
      </div>
    </>
  );
};

export default LanguageCoach;
