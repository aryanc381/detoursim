import { fail, readPhoto } from "@/lib/api";
import { describeScene } from "@/lib/gemini/walk";

const MAX_PHOTOS = 6;

/**
 * Multipart: photo (repeated, up to 6) and start (index of the photo the walk
 * starts from). Answers { description } for Genie's world prompt.
 */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return fail(400, "Expected a multipart form");
  const values = form.getAll("photo");
  if (values.length === 0 || values.length > MAX_PHOTOS) {
    return fail(400, `Send between 1 and ${MAX_PHOTOS} photos`);
  }
  const photos = [];
  for (const value of values) {
    const { photo, error } = await readPhoto(value);
    if (error) return fail(400, error);
    if (photo) photos.push(photo);
  }
  const start = Math.min(Math.max(Number(form.get("start")) || 0, 0), photos.length - 1);
  try {
    return Response.json({ description: await describeScene(photos, start) });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    console.error("describe failed", message);
    return fail(502, `Gemini could not describe the photos: ${message}`);
  }
}
