import "server-only";
import { GoogleGenAI } from "@google/genai";

/**
 * One Gemini client for the app, as ada-twin builds it: the Gemini API with
 * our key, explicitly not Vertex AI (so a stray GOOGLE_GENAI_USE_VERTEXAI
 * cannot reroute calls), retrying only when Gemini is busy (429):
 * 2s, 4s, 8s.
 */
export function geminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set (put it in .env.local)");
  return new GoogleGenAI({
    vertexai: false,
    apiKey,
    httpOptions: {
      retryOptions: { attempts: 4, initialDelay: 2, httpStatusCodes: [429] },
    },
  });
}

/** A pinned model id rather than an alias, so a new release never changes answers. */
export const TEXT_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash";
