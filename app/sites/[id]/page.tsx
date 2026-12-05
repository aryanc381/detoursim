import { eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SiteEditor } from "@/components/site-editor";
import { isUuid } from "@/lib/api";
import { db } from "@/lib/db/client";
import { sites } from "@/lib/db/schema";

export default function SitePage({ params }: PageProps<"/sites/[id]">) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-neutral-500">Loading site…</p>}>
      <SiteLoader params={params} />
    </Suspense>
  );
}

async function SiteLoader({ params }: { params: PageProps<"/sites/[id]">["params"] }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [site] = await db
    .select({
      name: sites.name,
      plan: sites.plan,
      hasPhoto: sql<boolean>`${sites.photoMime} is not null`,
    })
    .from(sites)
    .where(eq(sites.id, id));
  if (!site) notFound();
  return (
    <SiteEditor
      key={id}
      siteId={id}
      initialName={site.name}
      initialPlan={site.plan}
      hasSavedPhoto={site.hasPhoto}
    />
  );
}
