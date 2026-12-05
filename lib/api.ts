import "server-only";
import { PlanSchema } from "./plan";

/** Helpers the route handlers share. */

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export const fail = (status: number, error: string, issues?: string[]) =>
  Response.json({ error, issues }, { status });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (id: string) => UUID.test(id);

/** The plan from untrusted JSON, or the reasons it is not one. */
export function parsePlan(value: unknown) {
  const parsed = PlanSchema.safeParse(value);
  return parsed.success
    ? { plan: parsed.data }
    : { issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`) };
}

/** A photo from a form field, or an error message. Absent is fine. */
export async function readPhoto(
  value: FormDataEntryValue | null,
): Promise<{ photo?: { bytes: Buffer; mime: string }; error?: string }> {
  if (!value || typeof value === "string" || value.size === 0) return {};
  if (!PHOTO_TYPES.has(value.type)) return { error: "Photo must be JPEG, PNG or WebP" };
  if (value.size > MAX_PHOTO_BYTES) return { error: "Photo must be 10 MB or smaller" };
  return { photo: { bytes: Buffer.from(await value.arrayBuffer()), mime: value.type } };
}
