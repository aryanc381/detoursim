import { eq } from "drizzle-orm";
import { fail, isUuid, readPhoto } from "@/lib/api";
import { db } from "@/lib/db/client";
import { sites } from "@/lib/db/schema";

/** The site's photo bytes. */
export async function GET(_request: Request, ctx: RouteContext<"/api/sites/[id]/photo">) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return fail(404, "No such site");
  const [site] = await db
    .select({ photo: sites.photo, mime: sites.photoMime })
    .from(sites)
    .where(eq(sites.id, id));
  if (!site?.photo || !site.mime) return fail(404, "No photo");
  return new Response(new Uint8Array(site.photo), {
    headers: { "Content-Type": site.mime, "Cache-Control": "no-cache" },
  });
}

/** Replaces the site's photo: multipart form data with a `photo` file. */
export async function PUT(request: Request, ctx: RouteContext<"/api/sites/[id]/photo">) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return fail(404, "No such site");
  const form = await request.formData().catch(() => null);
  if (!form) return fail(400, "Expected multipart form data");
  const { photo, error } = await readPhoto(form.get("photo"));
  if (error) return fail(400, error);
  if (!photo) return fail(400, "No photo in the form");

  const updated = await db
    .update(sites)
    .set({ photo: photo.bytes, photoMime: photo.mime })
    .where(eq(sites.id, id))
    .returning({ id: sites.id });
  if (updated.length === 0) return fail(404, "No such site");
  return Response.json({ ok: true });
}
