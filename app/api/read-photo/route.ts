import { fail, readPhoto } from "@/lib/api";
import { readRoadPhoto } from "@/lib/gemini/read-photo";
import { isLanguage } from "@/lib/i18n/languages";

/**
 * Reads the road from a site photo: multipart form data with a `photo`
 * file. Answers `{ reading }` for the editor to pre-fill the road form.
 */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return fail(400, "Expected multipart form data");
  const { photo, error } = await readPhoto(form.get("photo"));
  if (error) return fail(400, error);
  if (!photo) return fail(400, "No photo in the form");

  try {
    const reading = await readRoadPhoto(photo.bytes, photo.mime, isLanguage(form.get("language")) ? (form.get("language") as "hi" | "mr") : "en");
    return Response.json({ reading });
  } catch (cause) {
    console.error("read-photo failed", cause);
    return fail(502, "Gemini could not read the photo. Fill in the road by hand.");
  }
}
