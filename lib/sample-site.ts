import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { sites } from "@/lib/db/schema";
import { SAMPLE_NAME, SAMPLE_PHOTO, SAMPLE_PLAN, SAMPLE_SITE_ID } from "@/lib/sample";

/** The site the sample's videos belong to, made with the sample photo if missing. */
export async function ensureSampleSite(): Promise<string> {
  const [existing] = await db.select({ id: sites.id }).from(sites).where(eq(sites.id, SAMPLE_SITE_ID));
  if (existing) return SAMPLE_SITE_ID;
  const photo = await readFile(path.join(process.cwd(), "public", SAMPLE_PHOTO.url));
  await db
    .insert(sites)
    .values({ id: SAMPLE_SITE_ID, name: SAMPLE_NAME, plan: SAMPLE_PLAN, photo, photoMime: "image/jpeg" })
    .onConflictDoNothing();
  return SAMPLE_SITE_ID;
}
