import { desc } from "drizzle-orm";
import Link from "next/link";
import { Suspense } from "react";
import { db } from "@/lib/db/client";
import { sites } from "@/lib/db/schema";
import { SAMPLE_NAME } from "@/lib/sample";
import { stepHref } from "@/lib/steps";

/** Every site, to open one or start another. */
export default function SitesPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col px-5 pb-16 sm:px-8">
      <header className="-mx-5 flex items-center gap-4 border-b border-rule px-5 py-3 sm:-mx-8 sm:px-8">
        <span className="font-display text-xl tracking-[-0.01em]">DetourSim</span>
        <Link href="/walk" className="ml-auto text-sm font-semibold underline-offset-4 hover:underline">
          Walk a site
        </Link>
        <Link href={stepHref("new", "photo")} className="btn btn-pink">
          New site
        </Link>
      </header>

      <h1 className="mt-10 font-display text-[2rem] leading-tight tracking-[-0.01em]">Sites</h1>
      <ul className="mt-4 flex flex-col border-t border-rule">
        <SiteRow href={stepHref("sample", "photo")} name={SAMPLE_NAME} detail="Sample, not saved" />
        <Suspense fallback={<li className="py-4 text-sm text-ink-soft">Loading saved sites…</li>}>
          <SavedSites />
        </Suspense>
      </ul>
    </main>
  );
}

function SiteRow({ href, name, detail }: { href: string; name: string; detail: string }) {
  return (
    <li className="border-b border-rule">
      <Link
        href={href}
        className="group flex flex-wrap items-baseline gap-x-4 gap-y-1 py-4 outline-none focus-visible:bg-sky-soft"
      >
        <span className="text-lg font-semibold underline-offset-4 group-hover:underline">{name}</span>
        <span className="text-sm text-ink-soft">{detail}</span>
      </Link>
    </li>
  );
}

async function SavedSites() {
  const rows = await db
    .select({ id: sites.id, name: sites.name, updatedAt: sites.updatedAt })
    .from(sites)
    .orderBy(desc(sites.updatedAt))
    .catch(() => null);
  if (!rows) return <li className="py-4 text-sm text-danger">Could not reach the database. The sample still works.</li>;
  if (rows.length === 0) return <li className="py-4 text-sm text-ink-soft">No saved sites yet.</li>;
  return rows.map((site) => (
    <SiteRow
      key={site.id}
      href={stepHref(site.id, "photo")}
      name={site.name}
      detail={`Updated ${site.updatedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}`}
    />
  ));
}
