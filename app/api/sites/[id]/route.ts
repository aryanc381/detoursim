import { desc, eq, sql } from "drizzle-orm";
import { fail, isUuid, parsePlan } from "@/lib/api";
import { db } from "@/lib/db/client";
import { renders, sites } from "@/lib/db/schema";

/** One site: its plan, whether it has a photo, and its renders (without the video bytes). */
export async function GET(_request: Request, ctx: RouteContext<"/api/sites/[id]">) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return fail(404, "No such site");

  const [site] = await db
    .select({
      id: sites.id,
      name: sites.name,
      plan: sites.plan,
      hasPhoto: sql<boolean>`${sites.photoMime} is not null`,
      updatedAt: sites.updatedAt,
    })
    .from(sites)
    .where(eq(sites.id, id));
  if (!site) return fail(404, "No such site");

  const siteRenders = await db
    .select({
      id: renders.id,
      phaseId: renders.phaseId,
      promptHash: renders.promptHash,
      status: renders.status,
    })
    .from(renders)
    .where(eq(renders.siteId, id))
    .orderBy(desc(renders.createdAt));

  return Response.json({ ...site, renders: siteRenders });
}

/** Replaces the site's name and plan: JSON { name, plan }. */
export async function PUT(request: Request, ctx: RouteContext<"/api/sites/[id]">) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return fail(404, "No such site");

  const body = (await request.json().catch(() => null)) as { name?: unknown; plan?: unknown } | null;
  if (!body) return fail(400, "Expected JSON");
  const { plan, issues } = parsePlan(body.plan);
  if (!plan) return fail(400, "Invalid plan", issues);
  const name = String(body.name ?? "").trim() || "Untitled site";

  const updated = await db
    .update(sites)
    .set({ name, plan })
    .where(eq(sites.id, id))
    .returning({ id: sites.id });
  if (updated.length === 0) return fail(404, "No such site");
  return Response.json({ ok: true });
}
