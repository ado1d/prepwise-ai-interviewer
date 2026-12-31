import { createHash } from "node:crypto";

import { openai } from "@ai-sdk/openai";
import { generateObject } from "ai";
import { z } from "zod";

import { getCurrentUser } from "@/lib/actions/auth.action";

// Reuse the same OpenAI text model as feedback and question generation.
const TEXT_MODEL = process.env.OPENAI_TEXT_MODEL || "gpt-4o-mini";

const MAX_ITEMS = 6;
const MAX_TEXT_LENGTH = 1000;
const MAX_TOTAL_LENGTH = 4000;
const CACHE_LIMIT = 500;

const requestSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        text: z.string().trim().min(1).max(MAX_TEXT_LENGTH),
      })
    )
    .min(1)
    .max(MAX_ITEMS),
  sourceLanguage: z.string().min(2).max(12).optional(),
  targetLanguage: z.enum(["bn"]).default("bn"),
});

const translationSchema = z.object({
  translations: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
    })
  ),
});

// Small in-memory LRU-ish cache keyed by content hash. Survives across
// requests on a warm serverless instance; avoids re-translating repeated
// caption fragments (e.g. the same partial text arriving twice).
const translationCache = new Map<string, string>();

function cacheKey(
  sourceLanguage: string | undefined,
  targetLanguage: string,
  text: string
): string {
  return createHash("sha256")
    .update(`${sourceLanguage ?? "auto"}|${targetLanguage}|${text}`)
    .digest("hex");
}

function cacheSet(key: string, value: string): void {
  translationCache.set(key, value);
  if (translationCache.size > CACHE_LIMIT) {
    const oldest = translationCache.keys().next().value;
    if (oldest !== undefined) translationCache.delete(oldest);
  }
}

const TARGET_LANGUAGE_NAMES: Record<string, string> = {
  bn: "Bengali (বাংলা)",
};

/**
 * Translates live caption fragments into Bengali using the existing OpenAI
 * text model. Authenticated, validated, bounded, and cached.
 */
export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json({ error: "Invalid translation request" }, { status: 400 });
    }

    const { items, sourceLanguage, targetLanguage } = parsed.data;
    const totalLength = items.reduce((sum, item) => sum + item.text.length, 0);
    if (totalLength > MAX_TOTAL_LENGTH) {
      return Response.json({ error: "Text is too long to translate" }, { status: 400 });
    }

    const translations: Record<string, string> = {};
    const missing: typeof items = [];

    for (const item of items) {
      const key = cacheKey(sourceLanguage, targetLanguage, item.text);
      const cached = translationCache.get(key);
      if (cached !== undefined) {
        translations[item.id] = cached;
      } else {
        missing.push(item);
      }
    }

    if (missing.length > 0) {
      if (!process.env.OPENAI_API_KEY) {
        return Response.json(
          { error: "Translation is not configured" },
          { status: 502 }
        );
      }

      const targetName = TARGET_LANGUAGE_NAMES[targetLanguage] ?? targetLanguage;
      const sourceHint = sourceLanguage ? ` The source language is "${sourceLanguage}".` : "";

      const { object } = await generateObject({
        model: openai(TEXT_MODEL),
        schema: translationSchema,
        system:
          `You are a professional translator. Translate every provided text into ${targetName}. ` +
          "Preserve meaning, tone, and names. Keep each translation natural and concise. " +
          "Return one entry for every input id using the same id. If a text is already in the target language, return it unchanged.",
        prompt:
          `Translate these caption fragments to ${targetName}.${sourceHint}\n` +
          missing.map((item) => `[${item.id}] ${item.text}`).join("\n"),
      });

      const byId = new Map<string, string>();
      for (const entry of object.translations) {
        if (typeof entry.text === "string" && entry.text.trim()) {
          byId.set(entry.id, entry.text.trim());
        }
      }

      for (const item of missing) {
        const value = byId.get(item.id);
        if (!value) continue;
        translations[item.id] = value;
        cacheSet(cacheKey(sourceLanguage, targetLanguage, item.text), value);
      }
    }

    return Response.json({ translations });
  } catch (error) {
    // Do not log caption content; only a generic failure reason.
    console.error(
      "Translation request failed:",
      error instanceof Error ? error.name : "unknown"
    );
    return Response.json({ error: "Translation failed" }, { status: 502 });
  }
}
