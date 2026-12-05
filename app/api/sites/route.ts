import { desc } from "drizzle-orm";
import { fail, parsePlan, readPhoto } from "@/lib/api";
import { db } from "@/lib/db/client";
import { sites } from "@/lib/db/schema";

/** Every site, newest first. No auth: everyone sees every site. */
export async function GET() {
  const rows = await db
    .select({ id: sites.id, name: sites.name, updatedAt: sites.updatedAt })
    .from(sites)
    .orderBy(desc(sites.updatedAt));
  return Response.json({ sites: rows });
}

/** Creates a site from multipart form data: name, plan (JSON text), photo (optional). */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return fail(400, "Expected multipart form data");

  const name = String(form.get("name") ?? "").trim() || "Untitled site";
  let planJson: unknown;
  try {
    planJson = JSON.parse(String(form.get("plan") ?? ""));
  } catch {
    return fail(400, "plan must be JSON");
  }
  const { plan, issues } = parsePlan(planJson);
  if (!plan) return fail(400, "Invalid plan", issues);

  const { photo, error } = await readPhoto(form.get("photo"));
  if (error) return fail(400, error);

  const [row] = await db
    .insert(sites)
    .values({ name, plan, photo: photo?.bytes, photoMime: photo?.mime })
    .returning({ id: sites.id });
  return Response.json({ id: row.id }, { status: 201 });
}
