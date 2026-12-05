import "server-only";
import { geminiClient, TEXT_MODEL } from "./client";

/**
 * Walking a site with Genie 4, Google DeepMind's world model. Genie takes one
 * seed image and a text prompt (checked 5 Dec 2026: "Single 16:9 image in
 * world_setup"), so several photos of a place become one image to start from
 * plus a description, written by Gemini from all of them, of what lies around.
 */

const API = "https://generativelanguage.googleapis.com/v1beta";
export const GENIE_MODEL = process.env.GENIE_MODEL || "genie-4";
/** Genie stops a session at 120 s; it bills about $0.10 per streamed second. */
export const MAX_WALK_SECONDS = 120;

const DESCRIBE_PROMPT = (count: number, start: number) => `
These ${count} photos show one place in Pune, India, from different spots and angles.
A world model will start from photo ${start} and let someone walk around and look
in every direction. Write the world description it will use, so that what the
other photos show is there when they turn or walk.

Describe, from the viewpoint of photo ${start}: what is ahead, to the left, to the
right and behind (placing what the other photos show), the road and its lanes,
traffic and the vehicles on it, buildings, landmarks and any construction work,
the ground, the light and the time of day. Plain present tense, one paragraph,
at most 130 words. No names or faces of people, no text overlays, no camera talk.`;

/** One world description for Genie from all the photos. */
export async function describeScene(
  photos: { bytes: Buffer; mime: string }[],
  start: number,
): Promise<string> {
  const response = await geminiClient().models.generateContent({
    model: TEXT_MODEL,
    contents: [
      {
        role: "user",
        parts: [
          ...photos.flatMap((photo, i) => [
            { text: `Photo ${i + 1}:` },
            { inlineData: { mimeType: photo.mime, data: photo.bytes.toString("base64") } },
          ]),
          { text: DESCRIBE_PROMPT(photos.length, start + 1) },
        ],
      },
    ],
  });
  const text = response.text?.trim();
  if (!text) throw new Error("Gemini wrote no description");
  return text;
}

/**
 * Starts an idle Genie session and mints a token the browser connects with,
 * scoped to that one session, so the API key never leaves the server. The
 * session bills only once the browser sends its world setup.
 *
 * Plain REST: in @google/genai 3.7.0, interactions.create answers 404 for
 * genie-4 while the same REST call works.
 */
export async function startGenieSession(): Promise<{ interactionId: string; token: string; expiresAt?: string }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  const headers = { "Content-Type": "application/json", "x-goog-api-key": apiKey };

  const created = await fetch(`${API}/interactions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ model: GENIE_MODEL }),
  });
  const interaction = (await created.json().catch(() => null)) as { id?: string; error?: { message?: string } } | null;
  if (!created.ok || !interaction?.id) {
    throw new Error(interaction?.error?.message ?? `Genie answered HTTP ${created.status}`);
  }

  const minted = await fetch(`${API}/interactions/${interaction.id}/auth_tokens`, {
    method: "POST",
    headers,
    body: "{}",
  });
  const token = (await minted.json().catch(() => null)) as {
    auth_token?: string;
    expires_at?: string;
    error?: { message?: string };
  } | null;
  if (!minted.ok || !token?.auth_token) {
    throw new Error(token?.error?.message ?? `Token request answered HTTP ${minted.status}`);
  }
  return {
    interactionId: interaction.id,
    // The browser SDK tells a token from a key by this prefix, so keep it.
    token: token.auth_token.startsWith("auth_tokens/") ? token.auth_token : `auth_tokens/${token.auth_token}`,
    expiresAt: token.expires_at,
  };
}
