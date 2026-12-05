import Link from "next/link";
import { Walk } from "@/components/walk/walk";
import { LanguageToggle, T } from "@/lib/i18n/client";

export default function WalkPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col px-5 pb-24 sm:px-8">
      <header className="-mx-5 flex items-center gap-4 border-b border-rule px-5 py-3 sm:-mx-8 sm:px-8">
        <Link href="/sites" className="font-display text-xl tracking-[-0.01em]">
          DetourSim
        </Link>
        <Link href="/sites" className="ml-auto text-sm font-semibold underline-offset-4 hover:underline">
          <T>Sites</T>
        </Link>
        <LanguageToggle />
      </header>
      <div className="mt-10 mb-10">
        <h1 className="font-display text-[clamp(2.25rem,6vw,4rem)] leading-[1.05] tracking-[-0.025em]">
          <T>Walk the site</T>
        </h1>
        <p className="mt-3 max-w-[58ch] text-ink-soft">
          <T>
            Turn photos of a place into a world you can walk through with Genie 4. Move with W A S D, look around with the arrow keys, and change the scene as you go.
          </T>
        </p>
      </div>
      <Walk />
    </main>
  );
}
