"use client";

import Link from "next/link";
import { useRouter, useSelectedLayoutSegment } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { LanguageToggle, useLanguage, useT } from "@/lib/i18n/client";
import { type Language, allVersions } from "@/lib/i18n/languages";
import { type Direction, type Plan, PlanSchema } from "@/lib/plan";
import { type Comparison, compare } from "@/lib/sim/simulate";
import { STEPS, type StepSlug, isStep, stepForIssuePath, stepHref, stepIndex } from "@/lib/steps";

/** What /api/read-photo answers; mirrors RoadReadingSchema on the server. */
interface RoadReading {
  isRoad: boolean;
  name: string;
  awayVisible: boolean;
  lanesAway: number;
  towardVisible: boolean;
  lanesToward: number;
  oneWay: boolean;
  divided: boolean;
  notes: string;
}

export interface PlanIssue {
  message: string;
  step: StepSlug;
}

/** The simulation of the current plan, or why it cannot run. */
export type Outcome = { comparison: Comparison; runMs: number; issues: [] } | { comparison: null; runMs: 0; issues: PlanIssue[] };

export interface SamplePhoto {
  url: string;
  credit: string;
  href: string;
}

interface Editor {
  /** "new", "sample" or the saved site's id: the first part of every step's URL. */
  siteKey: string;
  /** Set for a saved site only. */
  siteId?: string;
  /** The step page showing, from the URL; null for an unknown step. */
  step: StepSlug | null;
  sample: boolean;
  samplePhoto?: SamplePhoto;
  name: string;
  setName: (name: string) => void;
  plan: Plan;
  update: (change: (draft: Plan) => void) => void;
  directionName: (direction: Direction) => string;
  dirty: boolean;
  photoFile: File | null;
  photoUrl: string | null;
  choosePhoto: (file: File | null) => void;
  readRoad: (file: File) => Promise<void>;
  reading: { busy: boolean; message: string; error?: boolean };
  /** Present only on the steps that show results, so editing never pays for a run. */
  outcome: Outcome | null;
}

const EditorContext = createContext<Editor | null>(null);

export function useEditor(): Editor {
  const editor = useContext(EditorContext);
  if (!editor) throw new Error("useEditor must be used inside <EditorProvider>");
  return editor;
}

const issuesOf = (plan: Plan): PlanIssue[] | null => {
  const parsed = PlanSchema.safeParse(plan);
  if (parsed.success) return null;
  return parsed.error.issues.map((issue) => ({
    message: `${issue.path.join(" › ")}: ${issue.message}`,
    step: stepForIssuePath(issue.path),
  }));
};

/**
 * The sample's own names, in the page's language. A name the user changed is
 * left alone: only text that is the sample's, in any language, is swapped.
 */
const SAMPLE_TEXTS = [
  "University Chowk (sample)",
  "Ganeshkhind Road at University Chowk",
  "Shivajinagar",
  "Aundh / Baner",
  "Pashan Road",
  "Senapati Bapat Road",
  "Phase 1: one lane closed, daytime",
  "Phase 1: one lane closed, night",
  "Phase 1: daytime + truck ban",
  "Via University Road",
];

function sampleText(text: string, language: Language, translate: (text: string) => string): string {
  const english = SAMPLE_TEXTS.find((one) => allVersions(one).includes(text));
  return english ? translate(english) : text;
}

function samplePlan(plan: Plan, language: Language, translate: (text: string) => string): Plan {
  const swap = (text: string) => sampleText(text, language, translate);
  return {
    ...plan,
    road: {
      ...plan.road,
      name: swap(plan.road.name),
      fromName: swap(plan.road.fromName),
      toName: swap(plan.road.toName),
      map: plan.road.map && {
        ...plan.road.map,
        detours: plan.road.map.detours.map((detour) => ({ ...detour, name: swap(detour.name) })),
      },
    },
    altRoutes: plan.altRoutes.map((route) => ({ ...route, name: swap(route.name) })),
    phases: plan.phases.map((phase) => ({ ...phase, name: swap(phase.name) })),
  };
}

function run(plan: Plan): Outcome {
  const issues = issuesOf(plan);
  if (issues) return { comparison: null, runMs: 0, issues };
  const started = performance.now();
  const comparison = compare(PlanSchema.parse(plan));
  return { comparison, runMs: Math.round(performance.now() - started), issues: [] };
}

/**
 * One site's editor, held by the /sites/[id] layout so it outlives moving
 * between the step pages: edits carry from page to page and are only kept
 * when saved. Any edit drops the results, so stale numbers never show.
 */
export function EditorProvider({
  siteKey,
  siteId,
  initialName,
  initialPlan,
  hasSavedPhoto = false,
  samplePhoto,
  sample = false,
  children,
}: {
  siteKey: string;
  siteId?: string;
  initialName: string;
  initialPlan: Plan;
  hasSavedPhoto?: boolean;
  samplePhoto?: SamplePhoto;
  sample?: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const segment = useSelectedLayoutSegment();
  const step: StepSlug | null = segment && isStep(segment) ? segment : null;

  const t = useT();
  const language = useLanguage();
  const [name, setNameState] = useState(initialName);
  const [planState, setPlan] = useState<Plan>(initialPlan);
  // The sample shows its names in the page's language.
  const plan = useMemo(
    () => (sample ? samplePlan(planState, language, t) : planState),
    [sample, planState, language, t],
  );
  const shownName = sample ? sampleText(name, language, t) : name;
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(
    hasSavedPhoto && siteId ? `/api/sites/${siteId}/photo` : (samplePhoto?.url ?? null),
  );
  const [dirty, setDirty] = useState(!siteId);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [reading, setReading] = useState<Editor["reading"]>({ busy: false, message: "" });

  // Each step opens at the top, tracker in view, not scrolled to its heading
  // under the sticky header (the step links pass scroll={false}).
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step]);

  const showsResults = step === "results" || step === "video";
  const outcome = useMemo(() => (showsResults ? run(plan) : null), [plan, showsResults]);

  const update = (change: (draft: Plan) => void) => {
    setPlan((current) => {
      const draft = structuredClone(sample ? samplePlan(current, language, t) : current);
      change(draft);
      return draft;
    });
    setDirty(true);
    setSaveMessage("");
  };

  const setName = (value: string) => {
    setNameState(value);
    setDirty(true);
    setSaveMessage("");
  };

  const choosePhoto = (file: File | null) => {
    if (photoUrl?.startsWith("blob:")) URL.revokeObjectURL(photoUrl);
    setPhotoFile(file);
    setPhotoUrl(file ? URL.createObjectURL(file) : null);
    if (file) {
      setDirty(true);
      void readRoad(file);
    }
  };

  /** Sends the photo to Gemini and pre-fills the road form from what it saw. */
  const readRoad = async (file: File) => {
    setReading({ busy: true, message: t("Reading the road from the photo…") });
    try {
      const form = new FormData();
      form.set("photo", file);
      form.set("language", language);
      const response = await fetch("/api/read-photo", { method: "POST", body: form });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? t("Reading failed ({status})", { status: response.status }));
      const road = body.reading as RoadReading;
      if (!road.isRoad) {
        setReading({ busy: false, message: `${t("Gemini did not see a road here.")} ${road.notes}`, error: true });
        return;
      }
      // Only what Gemini could see changes the form; a hidden side keeps its value.
      const seenAway = road.awayVisible && road.lanesAway > 0;
      const seenToward = road.towardVisible && road.lanesToward > 0;
      update((d) => {
        if (road.name) d.road.name = road.name;
        if (seenAway) d.road.lanes.ab = road.lanesAway;
        if (seenToward) d.road.lanes.ba = road.lanesToward;
        // A one-way road: keep one lane for the model, but no traffic in it.
        if (road.oneWay) d.demand.peakVph.ba = 0;
        for (const phase of d.phases) {
          phase.closedLanes.ab = Math.min(phase.closedLanes.ab, d.road.lanes.ab - 1);
          phase.closedLanes.ba = Math.min(phase.closedLanes.ba, d.road.lanes.ba - 1);
        }
      });
      const side = (seen: boolean, lanes: number) =>
        seen ? t("{lanes} lane(s)", { lanes }) : t("not visible, kept as it was");
      setReading({
        busy: false,
        message: `${t("Read from the photo: away from the camera (A → B) {away}; toward it (B → A) {toward}{divided}.", {
          away: side(seenAway, road.lanesAway),
          toward: road.oneWay ? t("none, one-way road") : side(seenToward, road.lanesToward),
          divided: road.divided ? t("; divided") : "",
        })} ${road.notes} ${t("Check the road on the next page.")}`,
      });
    } catch (error) {
      setReading({
        busy: false,
        message: `${error instanceof Error ? error.message : String(error)} ${t("Fill in the road by hand.")}`,
        error: true,
      });
    }
  };

  /** Creates the site (first save, or the sample saved as a copy) or updates it. */
  const save = async () => {
    const issues = issuesOf(plan);
    if (issues) {
      setSaveMessage(t("Can't save yet: {count} problem(s), listed on Results.", { count: issues.length }));
      return;
    }
    setSaving(true);
    setSaveMessage("");
    try {
      if (!siteId) {
        const form = new FormData();
        form.set("name", sample ? t("{name} (copy)", { name: shownName }) : name);
        form.set("plan", JSON.stringify(plan));
        if (photoFile) {
          form.set("photo", photoFile);
        } else if (samplePhoto && photoUrl === samplePhoto.url) {
          // The sample's bundled photo goes with the copy, so it can be rendered.
          const blob = await (await fetch(samplePhoto.url)).blob();
          form.set("photo", new File([blob], "sample.jpg", { type: blob.type || "image/jpeg" }));
        }
        const response = await fetch("/api/sites", { method: "POST", body: form });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? `Save failed (${response.status})`);
        // The saved site opens on the page you saved from.
        router.push(stepHref(body.id, step ?? "photo"));
        return;
      }
      const response = await fetch(`/api/sites/${siteId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, plan }),
      });
      if (!response.ok) throw new Error((await response.json()).error ?? `Save failed (${response.status})`);
      if (photoFile) {
        const form = new FormData();
        form.set("photo", photoFile);
        const photoResponse = await fetch(`/api/sites/${siteId}/photo`, { method: "PUT", body: form });
        if (!photoResponse.ok) throw new Error((await photoResponse.json()).error ?? "Photo upload failed");
        setPhotoFile(null);
      }
      setDirty(false);
      setSaveMessage(t("Saved at {time}", { time: new Date().toLocaleTimeString("en-IN") }));
    } catch (error) {
      setSaveMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const directionName = (direction: Direction) =>
    direction === "ab"
      ? `${plan.road.fromName || "A"} → ${plan.road.toName || "B"}`
      : `${plan.road.toName || "B"} → ${plan.road.fromName || "A"}`;

  const editor: Editor = {
    siteKey,
    siteId,
    step,
    sample,
    samplePhoto,
    name: shownName,
    setName,
    plan,
    update,
    directionName,
    dirty,
    photoFile,
    photoUrl,
    choosePhoto,
    readRoad,
    reading,
    outcome,
  };

  return (
    <EditorContext.Provider value={editor}>
      <main className="mx-auto flex w-full max-w-5xl flex-col px-5 pb-16 sm:px-8">
        <header className="sticky top-0 z-10 -mx-5 flex items-center gap-4 border-b border-rule bg-paper/90 px-5 py-3 backdrop-blur sm:-mx-8 sm:px-8">
          <Link href="/sites" className="font-display text-xl tracking-[-0.01em] no-underline">
            DetourSim
          </Link>
          {/* Phones keep the wordmark, which also leads to all sites. */}
          <nav aria-label="Sites" className="hidden gap-4 text-sm font-medium text-ink-soft sm:flex">
            <Link href="/sites" className="underline-offset-4 hover:text-ink hover:underline">
              {t("All sites")}
            </Link>
            {siteKey !== "new" && (
              <Link href={stepHref("new", "photo")} className="underline-offset-4 hover:text-ink hover:underline">
                {t("New site")}
              </Link>
            )}
          </nav>
          <span className="ml-auto truncate text-sm text-ink-soft" role="status">
            {saveMessage || (siteId && dirty ? t("Unsaved changes") : "")}
          </span>
          <LanguageToggle />
          <button onClick={save} disabled={saving || (!dirty && !sample)} className="btn-pink shrink-0">
            {saving ? (
              t("Saving…")
            ) : siteId ? (
              t("Save")
            ) : sample ? (
              <>
                <span className="sm:hidden">{t("Save a copy")}</span>
                <span className="hidden sm:inline">{t("Save as a new site")}</span>
              </>
            ) : (
              t("Save site")
            )}
          </button>
        </header>

        <div className="mt-8 flex flex-col gap-2">
          <label className="sr-only" htmlFor="site-name">
            {t("Site name")}
          </label>
          <input
            id="site-name"
            value={shownName}
            placeholder={t("Name this site")}
            onChange={(event) => setName(event.target.value)}
            className="h-auto! w-full rounded-none! border-0! border-b-2! border-transparent! bg-transparent! px-0! font-display text-[clamp(1.75rem,4.5vw,2.75rem)]! leading-[1.1] tracking-[-0.02em] hover:border-rule! focus-visible:border-metro-pink! focus-visible:outline-none"
          />
          {sample && (
            <p className="max-w-[60ch] text-sm text-ink-soft">
              {t("A sample site to try things on. Change anything; nothing is kept unless you save it as a new site.")}
            </p>
          )}
        </div>

        {step && <StepLine siteKey={siteKey} current={step} />}

        {children}

        {step && <StepNav siteKey={siteKey} current={step} />}
      </main>
    </EditorContext.Provider>
  );
}

/** The steps as stations on a metro line; each is a link to its page. */
function StepLine({ siteKey, current }: { siteKey: string; current: StepSlug }) {
  const t = useT();
  const at = stepIndex(current);
  return (
    <nav aria-label={t("Steps")} className="mt-6 mb-10">
      <ol className="metro-line">
        {STEPS.map((step, i) => (
          <li key={step.slug} className="metro-stop" data-state={i < at ? "passed" : i === at ? "current" : "ahead"}>
            <Link href={stepHref(siteKey, step.slug)} scroll={false} aria-current={i === at ? "step" : undefined}>
              <span className="metro-dot" aria-hidden>
                {i + 1}
              </span>
              <span className="metro-label">{t(step.title)}</span>
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function StepNav({ siteKey, current }: { siteKey: string; current: StepSlug }) {
  const t = useT();
  const at = stepIndex(current);
  const previous = STEPS[at - 1];
  const next = STEPS[at + 1];
  return (
    <nav aria-label="Previous and next step" className="mt-12 flex items-center gap-3 border-t border-rule pt-6">
      {previous && (
        <Link href={stepHref(siteKey, previous.slug)} scroll={false} className="btn">
          ← <span className="sm:hidden">{t("Back")}</span>
          <span className="hidden sm:inline">{t(previous.title)}</span>
        </Link>
      )}
      {next && (
        <Link href={stepHref(siteKey, next.slug)} scroll={false} className="btn btn-ink btn-lg ml-auto">
          {next.slug === "results" ? (
            t("Simulate a weekday")
          ) : (
            <>
              <span className="sm:hidden">{t("Next")}</span>
              <span className="hidden sm:inline">{t(next.title)}</span>
            </>
          )}{" "}
          →
        </Link>
      )}
    </nav>
  );
}
