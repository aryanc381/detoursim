import { eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EditorProvider } from "@/components/editor/editor";
import { isUuid } from "@/lib/api";
import { db } from "@/lib/db/client";
import { sites } from "@/lib/db/schema";
import { SAMPLE_NAME, SAMPLE_PHOTO, SAMPLE_PLAN, blankPlan } from "@/lib/sample";

/**
 * Holds one site's editor for all its step pages, so edits survive moving
 * from step to step. The id is "new", "sample" or a saved site's uuid.
 */
export default function SiteLayout({ children, params }: LayoutProps<"/sites/[id]">) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-ink-soft">Loading site…</p>}>
      <SiteLoader params={params}>{children}</SiteLoader>
    </Suspense>
  );
}

async function SiteLoader({
  params,
  children,
}: {
  params: LayoutProps<"/sites/[id]">["params"];
  children: React.ReactNode;
}) {
  const { id } = await params;
  if (id === "new") {
    return (
      <EditorProvider key="new" siteKey="new" initialName="New site" initialPlan={blankPlan()}>
        {children}
      </EditorProvider>
    );
  }
  if (id === "sample") {
    return (
      <EditorProvider
        key="sample"
        siteKey="sample"
        initialName={SAMPLE_NAME}
        initialPlan={SAMPLE_PLAN}
        samplePhoto={SAMPLE_PHOTO}
        sample
      >
        {children}
      </EditorProvider>
    );
  }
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
    <EditorProvider
      key={id}
      siteKey={id}
      siteId={id}
      initialName={site.name}
      initialPlan={site.plan}
      hasSavedPhoto={site.hasPhoto}
    >
      {children}
    </EditorProvider>
  );
}
