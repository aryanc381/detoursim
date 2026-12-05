import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl p-6 flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">DetourSim</h1>
      <p>Rehearse the roadwork before you block the road.</p>
      <ul className="list-disc pl-6">
        <li>
          <Link className="text-blue-700 underline" href="/sample">
            University Chowk (sample site)
          </Link>{" "}
          — works offline, nothing saved.
        </li>
      </ul>
      <p className="text-sm text-neutral-500">
        Saved sites and &quot;New site from photo&quot; arrive with the database (build step 3).
      </p>
    </main>
  );
}
