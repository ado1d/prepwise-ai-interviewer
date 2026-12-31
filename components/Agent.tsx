"use client";

import Image from "next/image";
import { useEffect, useReducer, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { cn } from "@/lib/utils";
import { createFeedback } from "@/lib/actions/general.action";
import CaptionPanel from "@/components/CaptionPanel";
import { CaptionEngine } from "@/lib/captions/engine";
import {
  CAPTION_LANGUAGES,
  CAPTION_LANGUAGE_STORAGE_KEY,
  DEFAULT_CAPTION_LANGUAGE,
  resolveCaptionLanguage,
} from "@/lib/captions/languages";
import {
  captionReducer,
  initialCaptionState,
} from "@/lib/captions/reducer";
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

interface SavedMessage {
  role: "user" | "system" | "assistant";
  content: string;
}

const PROVIDER_LABELS: Record<VoiceProvider, string> = {
  openai: "OpenAI Realtime",
  gemini: "Gemini Live",
  groq: "Groq Voice",
};

const Agent = ({
  userName,
  userId,
  interviewId,
  feedbackId,
  type,
  questions,
  preferences,
  onCallStateChange,
}: AgentProps) => {
  const router = useRouter();
  const [callStatus, setCallStatus] = useState<CallStatus>(CallStatus.INACTIVE);
  const [messages, setMessages] = useState<SavedMessage[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [lastMessage, setLastMessage] = useState<string>("");
  const [provider, setProvider] = useState<VoiceProvider>(DEFAULT_VOICE_PROVIDER);
  const [captionState, dispatchCaption] = useReducer(
    captionReducer,
    initialCaptionState
  );
  const [captionLanguage, setCaptionLanguage] = useState<string>(
    DEFAULT_CAPTION_LANGUAGE
  );

  const sessionRef = useRef<VoiceSession | null>(null);
  const captionEngineRef = useRef<CaptionEngine | null>(null);

  const messagesRef = useRef<SavedMessage[]>([]);
  const callStatusRef = useRef<CallStatus>(CallStatus.INACTIVE);
  const feedbackTriggeredRef = useRef(false);
  const processedCallsRef = useRef<Set<string>>(new Set());
  const newInterviewIdRef = useRef<string | null>(null);
  const navigateAfterResponseRef = useRef(false);

  useEffect(() => {
    callStatusRef.current = callStatus;
  }, [callStatus]);

  // Notify the parent (InterviewGenerator) when the call is active so it can
  // lock the advanced-preferences form. No-op for the interview flow.
  useEffect(() => {
    const active =
      callStatus === CallStatus.CONNECTING ||
      callStatus === CallStatus.ACTIVE;
    onCallStateChange?.(active);
  }, [callStatus, onCallStateChange]);

  useEffect(() => {
    if (messages.length > 0) {
      setLastMessage(messages[messages.length - 1].content);
    }
  }, [messages]);

  // Restore the last-used provider from localStorage (overrides the env default).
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

  // Restore the last-used caption language.
  useEffect(() => {
    const saved =
      typeof window !== "undefined"
        ? window.localStorage.getItem(CAPTION_LANGUAGE_STORAGE_KEY)
        : null;
    if (saved) setCaptionLanguage(resolveCaptionLanguage(saved).code);
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(
        CAPTION_LANGUAGE_STORAGE_KEY,
        captionLanguage
      );
    }
  }, [captionLanguage]);

  // Clean up the voice session and captions when the component unmounts.
  useEffect(() => {
    return () => {
      sessionRef.current?.disconnect();
      sessionRef.current = null;
      captionEngineRef.current?.stop();
      captionEngineRef.current = null;
    };
  }, []);

  const addMessage = (role: SavedMessage["role"], content: string) => {
    const message = { role, content };
    messagesRef.current = [...messagesRef.current, message];
    setMessages(messagesRef.current);
  };

  // Called when the voice-setup assistant finishes creating an interview.
  const handleCreateInterviewCall = async (
    name: string,
    args: string,
    callId?: string
  ) => {
    const dedupeKey = callId ?? `${name}:${args}`;
    if (processedCallsRef.current.has(dedupeKey)) return;
    processedCallsRef.current.add(dedupeKey);

    if (name !== "createInterview") return;

    let result: { success: boolean; interviewId: string | null } = {
      success: false,
      interviewId: null,
    };

    try {
      const parsed = JSON.parse(args || "{}");

      const response = await fetch("/api/interviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: parsed.role,
          level: parsed.level,
          type: parsed.type,
          techstack: Array.isArray(parsed.techstack)
            ? parsed.techstack.join(", ")
            : parsed.techstack,
          amount: parsed.amount,
          // Advanced preferences (generate flow only). Forwarded so question
          // generation can be personalized. Empty/undefined = unchanged behaviour.
          preferences: type === "generate" ? preferences : undefined,
        }),
      });

      const data = await response.json();

      if (data.success && data.interviewId) {
        result = { success: true, interviewId: data.interviewId };
        newInterviewIdRef.current = data.interviewId;
        // The assistant will confirm the interview is ready; navigate after
        // that final response finishes playing.
        navigateAfterResponseRef.current = true;
      }
    } catch (error) {
      console.error("createInterview function call failed:", error);
    }

    // Deliver the function result back to the model, then let it respond.
    if (callId) {
      sessionRef.current?.sendToolResult(callId, result);
    }
  };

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

    // Reset state from a previous call (e.g. retake)
    setCallStatus(CallStatus.CONNECTING);
    messagesRef.current = [];
    setMessages([]);
    feedbackTriggeredRef.current = false;
    processedCallsRef.current = new Set();
    newInterviewIdRef.current = null;
    navigateAfterResponseRef.current = false;
    dispatchCaption({ type: "reset" });

    try {
      // 1. Ask our server for the provider-specific setup payload.
      const sessionResponse = await fetch("/api/realtime-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          questions,
          provider,
          // Advanced preferences (generate flow only). The server injects these
          // into the interview-designer system instructions.
          preferences: type === "generate" ? preferences : undefined,
        }),
      });

      if (!sessionResponse.ok) {
        const data = await sessionResponse.json().catch(() => ({}));
        throw new Error(data.error || "Failed to start the session");
      }

      const payload = (await sessionResponse.json()) as VoiceSetupPayload;

      // 2. Start the caption engine (non-blocking: captions never gate the
      //    call; failures surface as an "unavailable" state).
      stopCaptions();
      const captionEngine = new CaptionEngine({
        language: resolveCaptionLanguage(captionLanguage),
        onEvent: (event) => dispatchCaption(event),
        onStatus: (status) => dispatchCaption({ type: "status", ...status }),
      });
      captionEngineRef.current = captionEngine;
      void captionEngine.start();

      // 3. Build the provider session with the callbacks that drive the UI.
      //    Provider transcripts remain the source of truth: they settle the
      //    caption line and are the only text saved for feedback.
      const session = createVoiceSession(provider, payload, {
        onUserMessage: (text) => {
          addMessage("user", text);
          captionEngine.finalize("user");
          dispatchCaption({ type: "final", channel: "user", text });
        },
        onAssistantMessage: (text) => {
          addMessage("assistant", text);
          captionEngine.finalize("assistant");
          dispatchCaption({ type: "final", channel: "assistant", text });
        },
        onSpeakingStart: () => {
          setIsSpeaking(true);
          captionEngine.resume("assistant");
        },
        onSpeakingEnd: () => {
          setIsSpeaking(false);
          if (navigateAfterResponseRef.current) {
            navigateAfterResponseRef.current = false;
            const target = newInterviewIdRef.current;
            if (target) {
              setCallStatus(CallStatus.FINISHED);
              sessionRef.current?.disconnect();
              sessionRef.current = null;
              stopCaptions();
              router.push(`/interview/${target}`);
            }
          }
        },
        onInterrupted: () => {
          setIsSpeaking(false);
          captionEngine.interrupt("assistant");
          dispatchCaption({ type: "interrupt", channel: "assistant" });
        },
        onFunctionCall: (name, args, callId) =>
          handleCreateInterviewCall(name, args, callId),
        onError: (message) => console.error("Voice error:", message),
        onAssistantCaption: (text) =>
          dispatchCaption({ type: "fallback", channel: "assistant", text }),
      });

      // 4. Attach the caption tap before connecting so providers can include
      //    capture in their single audio graph.
      session.setAudioTap?.({
        push: (channel, samples) => captionEngine.pushAudio(channel, samples),
      });
      sessionRef.current = session;

      // 5. Establish the connection (WebRTC handshake / WebSocket setup).
      await session.connect();
      setCallStatus(CallStatus.ACTIVE);
    } catch (error) {
      console.error("Failed to start call:", error);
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
      } else if (message.includes("NEXT_PUBLIC_GEMINI_API_KEY")) {
        alert(
          `${message}\n\nAdd it to .env.local and restart, or switch back to OpenAI Realtime on the call screen.`
        );
      } else {
        alert(`Could not start the call.\n\n${message}`);
      }
    }
  };

  const handleDisconnect = () => {
    setCallStatus(CallStatus.FINISHED);
    sessionRef.current?.disconnect();
    sessionRef.current = null;
    stopCaptions();
  };

  // When the call ends: save feedback and go to the feedback page
  useEffect(() => {
    if (callStatus !== CallStatus.FINISHED) return;
    if (feedbackTriggeredRef.current) return;
    feedbackTriggeredRef.current = true;

    const handleGenerateFeedback = async () => {
      const { success, feedbackId: id } = await createFeedback({
        interviewId: interviewId!,
        userId: userId!,
        transcript: messagesRef.current,
        feedbackId,
      });

      if (success && id) {
        router.push(`/interview/${interviewId}/feedback`);
      } else {
        console.log("Error saving feedback");
        router.push("/");
      }
    };

    if (type === "generate") {
      // The interview-setup flow navigates itself once the interview is
      // created; only fall back to the dashboard if nothing was created.
      if (!newInterviewIdRef.current) {
        router.push("/");
      }
    } else {
      handleGenerateFeedback();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callStatus]);

  const toggleDisabled =
    callStatus === CallStatus.CONNECTING || callStatus === CallStatus.ACTIVE;

  return (
    <>
      <div className="call-view">
        {/* AI Interviewer Card */}
        <div className="card-interviewer">
          <div className="avatar">
            <Image
              src="/ai-avatar.png"
              alt="profile-image"
              width={65}
              height={54}
              className="object-cover"
            />
            {isSpeaking && <span className="animate-speak" />}
          </div>
          <h3>AI Interviewer</h3>
        </div>

        {/* User Profile Card */}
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

      {/* Live captions (display aid only — never saved to feedback) */}
      {callStatus !== CallStatus.INACTIVE && (
        <CaptionPanel state={captionState} />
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

      {/* Caption language (applies to the next call) */}
      <div className="w-full flex justify-center mt-3">
        <label className="inline-flex items-center gap-2 text-xs text-light-100">
          <span className="uppercase tracking-wide text-light-100/70">
            Captions
          </span>
          <select
            aria-label="Caption language"
            value={captionLanguage}
            disabled={toggleDisabled}
            onChange={(event) => setCaptionLanguage(event.target.value)}
            className="rounded-full border border-input bg-dark-200 px-3 py-1.5 text-xs text-light-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {CAPTION_LANGUAGES.map((language) => (
              <option key={language.code} value={language.code}>
                {language.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {messages.length > 0 && (
        <div className="transcript-border">
          <div className="transcript">
            <p
              key={lastMessage}
              className={cn(
                "transition-opacity duration-500 opacity-0",
                "animate-fadeIn opacity-100"
              )}
            >
              {lastMessage}
            </p>
          </div>
        </div>
      )}

      <div className="w-full flex justify-center">
        {callStatus !== "ACTIVE" ? (
          <button className="relative btn-call" onClick={() => handleCall()}>
            <span
              className={cn(
                "absolute animate-ping rounded-full opacity-75",
                callStatus !== "CONNECTING" && "hidden"
              )}
            />

            <span className="relative">
              {callStatus === "INACTIVE" || callStatus === "FINISHED"
                ? "Call"
                : ". . ."}
            </span>
          </button>
        ) : (
          <button className="btn-disconnect" onClick={() => handleDisconnect()}>
            End
          </button>
        )}
      </div>
    </>
  );
};

export default Agent;
