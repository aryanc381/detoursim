import { desc, ne } from "drizzle-orm";
import Link from "next/link";
import { Suspense } from "react";
import { db } from "@/lib/db/client";
import { LanguageToggle, T } from "@/lib/i18n/client";
import { sites } from "@/lib/db/schema";
import { SAMPLE_NAME, SAMPLE_SITE_ID } from "@/lib/sample";
import { stepHref } from "@/lib/steps";

/** Every site, to open one or start another. */
export default function SitesPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col px-5 pb-16 sm:px-8">
      <header className="-mx-5 flex items-center gap-4 border-b border-rule px-5 py-3 sm:-mx-8 sm:px-8">
        <span className="font-display text-xl tracking-[-0.01em]">DetourSim</span>
        {/* Walking a site with Genie 4 is switched off for now; the /walk page still exists.
        <Link href="/walk" className="ml-auto text-sm font-semibold underline-offset-4 hover:underline">
          <T>Walk a site</T>
        </Link>
        */}
        <div className="ml-auto" />
        <LanguageToggle />
        <Link href={stepHref("new", "photo")} className="btn btn-pink">
          <T>New site</T>
        </Link>
      </header>

      <h1 className="mt-10 font-display text-[2rem] leading-tight tracking-[-0.01em]">
        <T>Sites</T>
      </h1>
      <ul className="mt-4 flex flex-col border-t border-rule">
        <SiteRow href={stepHref("sample", "photo")} name={<T>{SAMPLE_NAME}</T>} detail={<T>Sample, not saved</T>} />
        <Suspense
          fallback={
            <li className="py-4 text-sm text-ink-soft">
              <T>Loading saved sites…</T>
            </li>
          }
        >
          <SavedSites />
        </Suspense>
      </ul>
    </main>
  );
}

function SiteRow({ href, name, detail }: { href: string; name: React.ReactNode; detail: React.ReactNode }) {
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
    .where(ne(sites.id, SAMPLE_SITE_ID))
    .orderBy(desc(sites.updatedAt))
    .catch(() => null);
  if (!rows) return <li className="py-4 text-sm text-danger">
        <T>Could not reach the database. The sample still works.</T>
      </li>;
  if (rows.length === 0) return <li className="py-4 text-sm text-ink-soft">
        <T>No saved sites yet.</T>
      </li>;
  return rows.map((site) => (
    <SiteRow
      key={site.id}
      href={stepHref(site.id, "photo")}
      name={site.name}
      detail={
        <T values={{ when: site.updatedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) }}>
          {"Updated {when}"}
        </T>
      }
    />
  ));
}
