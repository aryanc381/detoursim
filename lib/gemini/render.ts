import "server-only";

/**
 * Animates the site photo with Gemini Omni (image to video) through the
 * Interactions REST API. Checked on 5 Dec 2026: the call is synchronous and
 * returns the MP4 inline as base64 in steps[].content[] (about 20 s for a
 * 4 s clip at 360p). Plain fetch, so we do not depend on which SDK release
 * added the Interactions helpers.
 */

export const VIDEO_MODEL = process.env.VIDEO_MODEL || "gemini-omni-1.2-flash";
/** 720p for the demo; set VIDEO_RESOLUTION=360p while developing (about a third of the cost). */
const RESOLUTION = process.env.VIDEO_RESOLUTION || "720p";
const DURATION = process.env.VIDEO_DURATION || "8s";
/** Neon's HTTP driver round-trips 24 MB rows; keep clips under that. */
export const MAX_CLIP_BYTES = 24 * 1024 * 1024;

interface InteractionContent {
  type?: string;
  data?: string;
  mime_type?: string;
}

export async function renderClip(photo: Buffer, photoMime: string, prompt: string): Promise<Buffer> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");

  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      model: VIDEO_MODEL,
      input: [
        { type: "image", data: photo.toString("base64"), mime_type: photoMime },
        { type: "text", text: prompt },
      ],
      response_format: { type: "video", aspect_ratio: "16:9", resolution: RESOLUTION, duration: DURATION },
    }),
    signal: AbortSignal.timeout(280_000),
  });

  const body = (await response.json().catch(() => null)) as {
    status?: string;
    error?: { message?: string };
    steps?: { content?: InteractionContent[] }[];
  } | null;
  if (!response.ok || !body) {
    throw new Error(body?.error?.message ?? `Omni answered HTTP ${response.status}`);
  }
  const clip = (body.steps ?? [])
    .flatMap((step) => step.content ?? [])
    .find((content) => content.type === "video" && content.data);
  if (body.status !== "completed" || !clip?.data) {
    throw new Error(`Omni finished with status ${body.status ?? "unknown"} and no video`);
  }
  const bytes = Buffer.from(clip.data, "base64");
  if (bytes.length > MAX_CLIP_BYTES) throw new Error("The clip is too large to store");
  return bytes;
}
