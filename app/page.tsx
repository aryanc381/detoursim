import { desc } from "drizzle-orm";
import Link from "next/link";
import { Suspense } from "react";
import { db } from "@/lib/db/client";
import { sites } from "@/lib/db/schema";
import { SAMPLE_NAME, SAMPLE_PHOTO, SAMPLE_PLAN } from "@/lib/sample";
import { compare } from "@/lib/sim/simulate";

export default function Home() {
  // The sample's own results, so the page opens on real numbers.
  const { phases } = compare(SAMPLE_PLAN);
  const stops = phases.map((p) => {
    const phase = SAMPLE_PLAN.phases.find((x) => x.id === p.phaseId)!;
    const result = p.withDiversions ?? p.withoutDiversions;
    return {
      id: p.phaseId,
      name: phase.name.replace(/^Phase 1: /, ""),
      hours: Math.round(result.extraCommuterHours),
      queueM: Math.round(result.worstQueueM),
      diverted: Boolean(p.withDiversions),
    };
  });

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col px-5 pb-24 sm:px-8">
      <header className="flex items-center py-5">
        <span className="font-display text-xl tracking-[-0.01em]">DetourSim</span>
        <Link href="/new" className="ml-auto text-sm font-semibold underline-offset-4 hover:underline">
          New site
        </Link>
      </header>

      <section aria-labelledby="hero-title" className="hero-rise pt-10 pb-14 sm:pt-16">
        <h1
          id="hero-title"
          className="max-w-[14ch] font-display text-[clamp(2.75rem,7.5vw,6.5rem)] leading-[0.95] tracking-[-0.03em] text-balance"
        >
          Rehearse the roadwork before you block the road.
        </h1>
        <p className="mt-6 max-w-[52ch] text-lg text-pretty text-ink-soft">
          Photograph the site, plan each construction phase and its diversions, and see the queues a weekday of Pune
          traffic would build, before a single barricade goes up.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/sample" className="btn btn-pink btn-lg">
            Try the University Chowk sample
          </Link>
          <Link href="/new" className="btn btn-ink btn-lg">
            Plan a new site
          </Link>
        </div>
      </section>

      <section
        aria-label="The sample site's phases"
        className="grid overflow-hidden rounded-[28px] border-2 border-ink bg-card shadow-hard md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
      >
        <figure className="relative min-h-64 border-b-2 border-ink md:border-r-2 md:border-b-0">
          {/* eslint-disable-next-line @next/next/no-img-element -- a bundled static photo */}
          <img src={SAMPLE_PHOTO.url} alt="Ganeshkhind Road under the Metro Line 3 viaduct" className="absolute inset-0 size-full object-cover" />
          <figcaption className="absolute right-3 bottom-3 left-3 rounded-lg bg-ink/75 px-2 py-1 text-[11px] text-paper backdrop-blur">
            <a href={SAMPLE_PHOTO.href} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
              {SAMPLE_PHOTO.credit}
            </a>
          </figcaption>
        </figure>
        <div className="flex flex-col gap-6 p-6 sm:p-8">
          <div>
            <h2 className="font-display text-3xl tracking-[-0.01em]">{SAMPLE_NAME}</h2>
            <p className="mt-1 text-sm text-ink-soft">
              One lane of Ganeshkhind Road closed for metro work, three ways. Extra commuter-hours on a weekday:
            </p>
          </div>
          <ol className="relative grid gap-6 sm:grid-cols-3 sm:gap-4">
            <span aria-hidden className="absolute top-4 bottom-14 left-[13px] w-1.5 rounded-full bg-metro-pink sm:top-[13px] sm:right-4 sm:bottom-auto sm:left-4 sm:h-1.5 sm:w-auto" />
            {stops.map((stop) => (
              <li key={stop.id} className="relative flex gap-3 sm:flex-col">
                <span
                  aria-hidden
                  className={`z-[1] size-8 shrink-0 rounded-full border-[3px] border-ink ${stop.diverted ? "bg-line-blue" : "bg-card"}`}
                />
                <div>
                  <p className="text-3xl font-semibold tracking-[-0.02em] tabular-nums">{stop.hours.toLocaleString("en-IN")}</p>
                  <p className="mt-1 text-sm leading-snug font-medium">{stop.name}</p>
                  <p className="text-xs text-ink-soft">
                    {stop.queueM > 0 ? `Queue up to ${stop.queueM.toLocaleString("en-IN")} m` : "No queue"}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          <p className="text-xs text-ink-soft">
            The blue stop diverts trucks via Pashan Road while the lane is closed.
          </p>
        </div>
      </section>

      <section aria-labelledby="saved-title" className="mt-16">
        <h2 id="saved-title" className="font-display text-3xl tracking-[-0.01em]">
          Saved sites
        </h2>
        <Suspense fallback={<p className="mt-4 text-sm text-ink-soft">Loading sites…</p>}>
          <SiteList />
        </Suspense>
      </section>
    </main>
  );
}

async function SiteList() {
  const rows = await db
    .select({ id: sites.id, name: sites.name, updatedAt: sites.updatedAt })
    .from(sites)
    .orderBy(desc(sites.updatedAt))
    .catch(() => null);
  if (!rows) return <p className="mt-4 text-sm text-danger">Could not reach the database. The sample still works.</p>;
  if (rows.length === 0) {
    return (
      <p className="mt-4 text-sm text-ink-soft">
        No saved sites yet. Save the sample as a copy, or{" "}
        <Link href="/new" className="font-semibold underline underline-offset-2">
          plan a new site
        </Link>
        .
      </p>
    );
  }
  return (
    <ul className="mt-4 flex flex-col border-t border-rule">
      {rows.map((site) => (
        <li key={site.id} className="border-b border-rule">
          <Link
            href={`/sites/${site.id}`}
            className="group flex flex-wrap items-baseline gap-x-4 gap-y-1 py-4 outline-none focus-visible:bg-sky-soft"
          >
            <span className="text-lg font-semibold underline-offset-4 group-hover:underline">{site.name}</span>
            <span className="text-sm text-ink-soft">
              Updated {site.updatedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
