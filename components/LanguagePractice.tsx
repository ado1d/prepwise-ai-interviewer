"use client";

import { useEffect, useState } from "react";

import LanguageCoach from "@/components/LanguageCoach";
import {
  DEFAULT_PRACTICE_LANGUAGE,
  DEFAULT_PRACTICE_LEVEL,
  DEFAULT_PRACTICE_TOPIC,
  LIVE_CAPTION_LANGUAGES,
  PRACTICE_LEVELS,
  PRACTICE_TOPICS,
  TURN_CAPTION_LANGUAGES,
  findPracticeTopic,
  resolvePracticeLanguage,
  resolvePracticeLevel,
  resolvePracticeTopic,
  type PracticeLevel,
} from "@/lib/language/languages";

const STORAGE_KEY = "prepwise:practice-setup";

interface LanguagePracticeProps {
  userName: string;
}

const SELECT_CLASSES =
  "w-full rounded-md border border-input bg-dark-200 px-3 py-2 text-sm text-light-100 disabled:cursor-not-allowed disabled:opacity-50";

/**
 * Setup screen for Language Practice mode: target language, level, and topic,
 * then mounts the live voice coach below. Selections persist between visits.
 */
const LanguagePractice = ({ userName }: LanguagePracticeProps) => {
  const [languageCode, setLanguageCode] = useState(DEFAULT_PRACTICE_LANGUAGE);
  const [level, setLevel] = useState<PracticeLevel>(DEFAULT_PRACTICE_LEVEL);
  const [topicValue, setTopicValue] = useState(DEFAULT_PRACTICE_TOPIC);
  const [customTopic, setCustomTopic] = useState("");
  const [started, setStarted] = useState(false);
  const [callActive, setCallActive] = useState(false);

  // Restore the last-used setup.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        language?: string;
        level?: string;
        topic?: string;
        customTopic?: string;
      };
      setLanguageCode(resolvePracticeLanguage(saved.language).code);
      setLevel(resolvePracticeLevel(saved.level));
      setTopicValue(findPracticeTopic(saved.topic)?.value ?? DEFAULT_PRACTICE_TOPIC);
      if (typeof saved.customTopic === "string") {
        setCustomTopic(saved.customTopic.slice(0, 120));
      }
    } catch {
      /* ignore corrupt storage */
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          language: languageCode,
          level,
          topic: topicValue,
          customTopic,
        })
      );
    } catch {
      /* private browsing */
    }
  }, [languageCode, level, topicValue, customTopic]);

  const language = resolvePracticeLanguage(languageCode);
  const topic = resolvePracticeTopic(topicValue, customTopic);
  const needsCustomTopic = topicValue === "custom" && !customTopic.trim();
  const canStart = !callActive && !needsCustomTopic;

  return (
    <>
      <section className="dark-gradient rounded-2xl border border-input p-6 flex flex-col gap-5">
        <div>
          <h2>Practice a Language</h2>
          <p className="mt-1 text-sm text-light-100/80 max-w-2xl">
            Have a live voice conversation with an AI coach in the language you
            are learning. Every caption line — yours and the coach&apos;s — is
            translated to বাংলা (Bengali) as you speak.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <label className="flex flex-col gap-2 text-sm">
            <span className="text-xs uppercase tracking-wide text-primary-200">
              Language
            </span>
            <select
              value={languageCode}
              disabled={callActive}
              onChange={(event) => setLanguageCode(event.target.value)}
              className={SELECT_CLASSES}
            >
              <optgroup label="Live word-by-word captions">
                {LIVE_CAPTION_LANGUAGES.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.label} — {item.nativeLabel}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Turn-by-turn captions">
                {TURN_CAPTION_LANGUAGES.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.label} — {item.nativeLabel}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>

          <label className="flex flex-col gap-2 text-sm">
            <span className="text-xs uppercase tracking-wide text-primary-200">
              Level
            </span>
            <select
              value={level}
              disabled={callActive}
              onChange={(event) =>
                setLevel(resolvePracticeLevel(event.target.value))
              }
              className={SELECT_CLASSES}
            >
              {PRACTICE_LEVELS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label} — {option.description}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-2 text-sm">
            <span className="text-xs uppercase tracking-wide text-primary-200">
              Topic
            </span>
            <select
              value={topicValue}
              disabled={callActive}
              onChange={(event) => setTopicValue(event.target.value)}
              className={SELECT_CLASSES}
            >
              {PRACTICE_TOPICS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {topicValue === "custom" && (
          <label className="flex flex-col gap-2 text-sm max-w-md">
            <span className="text-xs uppercase tracking-wide text-primary-200">
              Your topic
            </span>
            <input
              value={customTopic}
              disabled={callActive}
              maxLength={120}
              placeholder="e.g. Ordering coffee in Paris"
              onChange={(event) => setCustomTopic(event.target.value)}
              className={SELECT_CLASSES}
            />
          </label>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
            disabled={!canStart}
            onClick={() => setStarted(true)}
          >
            {started ? "Ready — press Call below" : "Start practice"}
          </button>
          <span className="text-xs text-light-100/70">
            {language.liveCaptionCode
              ? "Live word-by-word captions are available for this language."
              : "Captions update after each turn for this language."}
          </span>
        </div>
      </section>

      {started && (
        <LanguageCoach
          key={`${language.code}:${level}:${topic}`}
          userName={userName}
          language={language}
          level={level}
          topic={topic}
          onCallStateChange={setCallActive}
        />
      )}
    </>
  );
};

export default LanguagePractice;
