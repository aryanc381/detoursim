import { desc } from "drizzle-orm";
import Link from "next/link";
import { Suspense } from "react";
import { db } from "@/lib/db/client";
import { sites } from "@/lib/db/schema";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl p-6 flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">DetourSim</h1>
      <p>Rehearse the roadwork before you block the road.</p>
      <div className="flex gap-3">
        <Link className="text-blue-700 underline" href="/new">
          + New site
        </Link>
        <Link className="text-blue-700 underline" href="/sample">
          University Chowk (sample site, works offline)
        </Link>
      </div>
      <h2 className="text-lg font-semibold border-t border-neutral-300 pt-3">Saved sites</h2>
      <Suspense fallback={<p className="text-sm text-neutral-500">Loading sites…</p>}>
        <SiteList />
      </Suspense>
    </main>
  );
}

async function SiteList() {
  const rows = await db
    .select({ id: sites.id, name: sites.name, updatedAt: sites.updatedAt })
    .from(sites)
    .orderBy(desc(sites.updatedAt))
    .catch(() => null);
  if (!rows) return <p className="text-sm text-red-700">Could not reach the database. The sample still works.</p>;
  if (rows.length === 0) return <p className="text-sm text-neutral-500">No saved sites yet.</p>;
  return (
    <ul className="list-disc pl-6">
      {rows.map((site) => (
        <li key={site.id}>
          <Link className="text-blue-700 underline" href={`/sites/${site.id}`}>
            {site.name}
          </Link>{" "}
          <span className="text-xs text-neutral-500">
            updated {site.updatedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
          </span>
        </li>
      ))}
    </ul>
  );
}
