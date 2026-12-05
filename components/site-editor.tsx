"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { HoursField, NumberField, Station, TextField } from "@/components/fields";
import { QueueView } from "@/components/queue-view";
import { RenderPanel } from "@/components/render-panel";
import { buildRenderPrompt } from "@/lib/render-prompt";
import { ResultsTable } from "@/components/results-table";
import {
  DIRECTIONS,
  type Direction,
  type Plan,
  PlanSchema,
  VEHICLE_CLASSES,
  type VehicleClass,
} from "@/lib/plan";
import { type Comparison, compare } from "@/lib/sim/simulate";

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

const CLASS_NAMES: Record<VehicleClass, string> = {
  twoWheeler: "Two-wheelers",
  car: "Cars",
  bus: "Buses",
  truck: "Trucks",
};

/** Short ids; crypto.randomUUID needs a secure context, which a LAN IP is not. */
const newId = () => Math.random().toString(36).slice(2, 10);

/**
 * The whole site on one page, top to bottom: photo, road, alternate routes,
 * demand, phases with their diversions, then the simulation's results and a
 * view of one phase. Any edit clears the results, so stale numbers never show.
 */
export function SiteEditor({
  initialName,
  initialPlan,
  siteId,
  hasSavedPhoto = false,
  samplePhoto,
  sample = false,
}: {
  initialName: string;
  initialPlan: Plan;
  /** Set for a saved site; absent for the sample and for a new site. */
  siteId?: string;
  hasSavedPhoto?: boolean;
  /** The sample's bundled photo and its licence credit. */
  samplePhoto?: { url: string; credit: string; href: string };
  sample?: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [plan, setPlan] = useState<Plan>(initialPlan);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const [viewPhaseId, setViewPhaseId] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(
    hasSavedPhoto && siteId ? `/api/sites/${siteId}/photo` : (samplePhoto?.url ?? null),
  );
  const [runMs, setRunMs] = useState(0);
  const [dirty, setDirty] = useState(!siteId);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [reading, setReading] = useState<{ busy: boolean; message: string; error?: boolean }>({
    busy: false,
    message: "",
  });

  /** Sends the photo to Gemini and pre-fills the road form from what it saw. */
  const readRoad = async (file: File) => {
    setReading({ busy: true, message: "Reading the road from the photo…" });
    try {
      const form = new FormData();
      form.set("photo", file);
      const response = await fetch("/api/read-photo", { method: "POST", body: form });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? `Reading failed (${response.status})`);
      const road = body.reading as RoadReading;
      if (!road.isRoad) {
        setReading({ busy: false, message: `Gemini did not see a road here. ${road.notes}`, error: true });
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
      const side = (seen: boolean, lanes: number) => (seen ? `${lanes} lane(s)` : "not visible, kept as it was");
      setReading({
        busy: false,
        message:
          `Read from the photo: away from the camera (A → B) ${side(seenAway, road.lanesAway)}; ` +
          `toward it (B → A) ${road.oneWay ? "none, one-way road" : side(seenToward, road.lanesToward)}` +
          `${road.divided ? "; divided" : ""}. ${road.notes} Check the road form before simulating.`,
      });
    } catch (error) {
      setReading({
        busy: false,
        message: `${error instanceof Error ? error.message : String(error)} Fill in the road by hand.`,
        error: true,
      });
    }
  };

  const update = (change: (draft: Plan) => void) => {
    setPlan((current) => {
      const draft = structuredClone(current);
      change(draft);
      return draft;
    });
    setComparison(null);
    setDirty(true);
  };

  /** Creates the site (first save, or the sample saved as a copy) or updates it. */
  const save = async () => {
    const parsed = PlanSchema.safeParse(plan);
    if (!parsed.success) {
      setIssues(parsed.error.issues.map((issue) => `${issue.path.join(" › ")}: ${issue.message}`));
      setSaveMessage("Fix the problems above before saving.");
      return;
    }
    setSaving(true);
    setSaveMessage("");
    try {
      if (!siteId) {
        const form = new FormData();
        form.set("name", sample ? `${name} (copy)` : name);
        form.set("plan", JSON.stringify(parsed.data));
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
        router.push(`/sites/${body.id}`);
        return;
      }
      const response = await fetch(`/api/sites/${siteId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, plan: parsed.data }),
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
      setSaveMessage(`Saved at ${new Date().toLocaleTimeString("en-IN")}`);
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

  const simulate = () => {
    const parsed = PlanSchema.safeParse(plan);
    if (!parsed.success) {
      setIssues(parsed.error.issues.map((issue) => `${issue.path.join(" › ")}: ${issue.message}`));
      setComparison(null);
      return;
    }
    setIssues([]);
    const started = performance.now();
    const result = compare(parsed.data);
    setRunMs(Math.round(performance.now() - started));
    setComparison(result);
    if (!parsed.data.phases.some((p) => p.id === viewPhaseId)) {
      setViewPhaseId(parsed.data.phases[0]?.id ?? null);
    }
  };

  const viewPhase = plan.phases.find((p) => p.id === viewPhaseId);
  const viewResult = comparison?.phases.find((p) => p.phaseId === viewPhaseId);
  const [viewDiverted, setViewDiverted] = useState(false);
  const shownResult =
    viewResult && (viewDiverted && viewResult.withDiversions ? viewResult.withDiversions : viewResult.withoutDiversions);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col px-5 pb-24 sm:px-8">
      <header className="sticky top-0 z-10 -mx-5 mb-8 flex items-center gap-3 border-b border-rule bg-paper/90 px-5 py-3 backdrop-blur sm:-mx-8 sm:px-8">
        <Link href="/" className="font-display text-xl tracking-[-0.01em] no-underline">
          DetourSim
        </Link>
        <span className="ml-auto text-sm text-ink-soft" role="status">
          {saveMessage || (siteId && dirty ? "Unsaved changes" : "")}
        </span>
        <button onClick={save} disabled={saving || (!dirty && !sample)} className="btn-pink">
          {saving ? "Saving…" : siteId ? "Save" : sample ? "Save as a new site" : "Save site"}
        </button>
      </header>

      <div className="mb-12 flex flex-col gap-3">
        <label className="sr-only" htmlFor="site-name">
          Site name
        </label>
        <input
          id="site-name"
          value={name}
          placeholder="Name this site"
          onChange={(event) => {
            setName(event.target.value);
            setDirty(true);
          }}
          className="h-auto! w-full rounded-none! border-0! border-b-2! border-transparent! bg-transparent! px-0! font-display text-[clamp(2.25rem,6vw,4rem)]! leading-[1.05] tracking-[-0.025em] hover:border-rule! focus-visible:border-metro-pink! focus-visible:outline-none"
        />
        {sample && (
          <p className="max-w-[60ch] text-ink-soft">
            A sample site to try things on. Change anything and simulate; nothing is kept unless you save it as a
            new site.
          </p>
        )}
      </div>

      <Station
        step={1}
        title="Photo of the site"
        hint="Gemini reads the lanes from it. Traffic moving away from the camera is A → B."
      >
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Site photo"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              if (photoUrl?.startsWith("blob:")) URL.revokeObjectURL(photoUrl);
              setPhotoFile(file);
              setPhotoUrl(file ? URL.createObjectURL(file) : null);
              if (file) {
                setDirty(true);
                void readRoad(file);
              }
            }}
          />
          {photoFile && (
            <button className="btn-quiet" disabled={reading.busy} onClick={() => readRoad(photoFile)}>
              Read the road again
            </button>
          )}
        </div>
        {reading.message && (
          <p
            role="status"
            className={`max-w-[70ch] rounded-xl border px-3 py-2 text-sm ${
              reading.error ? "border-danger/40 bg-white text-danger" : "border-sky bg-sky-soft"
            }`}
          >
            {reading.message}
          </p>
        )}
        {photoUrl ? (
          <figure className="flex flex-col gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL or our own API */}
            <img
              src={photoUrl}
              alt="The site"
              className="max-h-80 w-fit max-w-full rounded-2xl border border-ink object-cover shadow-hard"
            />
            {samplePhoto && photoUrl === samplePhoto.url && (
              <figcaption className="text-xs text-ink-soft">
                Photo:{" "}
                <a className="underline underline-offset-2" href={samplePhoto.href} target="_blank" rel="noreferrer">
                  {samplePhoto.credit}
                </a>
              </figcaption>
            )}
          </figure>
        ) : (
          <p className="text-sm text-ink-soft">No photo yet. You can also fill in the road by hand below.</p>
        )}
      </Station>

      <Station step={2} title="Road at the work zone">
        <div className="flex flex-wrap gap-3">
          <TextField label="Road" value={plan.road.name} onChange={(v) => update((d) => void (d.road.name = v))} width="w-72" />
          <TextField label="Place A" value={plan.road.fromName} onChange={(v) => update((d) => void (d.road.fromName = v))} width="w-40" />
          <TextField label="Place B" value={plan.road.toName} onChange={(v) => update((d) => void (d.road.toName = v))} width="w-40" />
        </div>
        <div className="flex flex-wrap gap-3">
          {DIRECTIONS.map((direction) => (
            <NumberField
              key={direction}
              label={`Lanes ${directionName(direction)}`}
              value={plan.road.lanes[direction]}
              min={1}
              max={5}
              width="w-40"
              onChange={(v) => update((d) => void (d.road.lanes[direction] = v))}
            />
          ))}
          <NumberField label="Work zone length (km)" value={plan.road.lengthKm} step={0.1} min={0.1} width="w-36" onChange={(v) => update((d) => void (d.road.lengthKm = v))} />
          <NumberField label="Free-flow speed (km/h)" value={plan.road.speedKph} min={5} width="w-36" onChange={(v) => update((d) => void (d.road.speedKph = v))} />
        </div>
      </Station>

      <Station
        step={3}
        title="Alternate routes"
        hint="Where diverted traffic can go. Each route carries its own traffic too, which diversions slow down."
      >
        {plan.altRoutes.map((route, r) => (
          <div key={route.id} className="flex flex-wrap items-end gap-3 border-l-[6px] border-line-blue pl-4">
            <TextField label="Name" value={route.name} onChange={(v) => update((d) => void (d.altRoutes[r].name = v))} width="w-48" />
            <NumberField label="Length (km)" value={route.lengthKm} step={0.1} onChange={(v) => update((d) => void (d.altRoutes[r].lengthKm = v))} />
            <NumberField label="Lanes each way" value={route.lanes} min={1} max={5} width="w-28" onChange={(v) => update((d) => void (d.altRoutes[r].lanes = v))} />
            <NumberField label="Speed (km/h)" value={route.speedKph} onChange={(v) => update((d) => void (d.altRoutes[r].speedKph = v))} />
            <NumberField label="Own traffic at peak (veh/h)" value={route.backgroundPeakVph} step={100} width="w-48" onChange={(v) => update((d) => void (d.altRoutes[r].backgroundPeakVph = v))} />
            <button
              className="btn-quiet"
              onClick={() =>
                update((d) => {
                  d.altRoutes.splice(r, 1);
                  for (const phase of d.phases) {
                    phase.diversions = phase.diversions.filter((rule) => rule.altRouteId !== route.id);
                  }
                })
              }
            >
              Remove
            </button>
          </div>
        ))}
        {plan.altRoutes.length < 2 && (
          <button
            className="w-fit"
            onClick={() =>
              update((d) =>
                void d.altRoutes.push({
                  id: newId(),
                  name: "New route",
                  lengthKm: 3,
                  lanes: 2,
                  speedKph: 25,
                  backgroundPeakVph: 1200,
                }),
              )
            }
          >
            Add an alternate route
          </button>
        )}
      </Station>

      <Station step={4} title="Traffic" hint="A typical weekday, peaking at 09:00–10:00 and 18:00–19:00.">
        <div className="flex flex-wrap gap-3">
          {DIRECTIONS.map((direction) => (
            <NumberField
              key={direction}
              label={`Peak hour, ${directionName(direction)} (veh/h)`}
              value={plan.demand.peakVph[direction]}
              step={100}
              width="w-56"
              onChange={(v) => update((d) => void (d.demand.peakVph[direction] = v))}
            />
          ))}
        </div>
        <div className="flex flex-wrap gap-3">
          {VEHICLE_CLASSES.map((vehicleClass) => (
            <NumberField
              key={vehicleClass}
              label={`${CLASS_NAMES[vehicleClass]} (%)`}
              value={Math.round(plan.demand.mix[vehicleClass] * 1000) / 10}
              step={1}
              width="w-28"
              onChange={(v) => update((d) => void (d.demand.mix[vehicleClass] = v / 100))}
            />
          ))}
        </div>
      </Station>

      <Station
        step={5}
        title="Construction phases"
        hint="Each phase closes lanes during its work hours. Diversions send some traffic down an alternate route."
      >
        {plan.phases.map((phase, p) => (
          <div key={phase.id} className="flex flex-col gap-4 rounded-2xl border border-ink bg-card p-4 shadow-hard-sm sm:p-5">
            <div className="flex flex-wrap items-end gap-3">
              <TextField label="Phase" value={phase.name} onChange={(v) => update((d) => void (d.phases[p].name = v))} width="w-80" />
              {DIRECTIONS.map((direction) => (
                <label key={direction} className="flex flex-col gap-1">
                  <span className="text-[13px] font-medium text-ink-soft">Lanes closed, {directionName(direction)}</span>
                  <select
                    className="w-fit"
                    value={phase.closedLanes[direction]}
                    onChange={(event) => update((d) => void (d.phases[p].closedLanes[direction] = Number(event.target.value)))}
                  >
                    {Array.from({ length: plan.road.lanes[direction] }, (_, n) => (
                      <option key={n} value={n}>
                        {n} of {plan.road.lanes[direction]}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <HoursField label="Work hours" value={phase.hours} onChange={(v) => update((d) => void (d.phases[p].hours = v))} />
              <button className="btn-quiet ml-auto" onClick={() => update((d) => void d.phases.splice(p, 1))}>
                Remove phase
              </button>
            </div>

            <div className="flex flex-col gap-3 border-l-[6px] border-line-blue pl-4">
              <h3 className="text-sm font-semibold text-line-blue">Diversions</h3>
              {phase.diversions.length === 0 && (
                <p className="text-sm text-ink-soft">None: all traffic stays on {plan.road.name || "the road"}.</p>
              )}
              {phase.diversions.map((rule, r) => (
                <div key={rule.id} className="flex flex-wrap items-end gap-3 rounded-xl bg-sky-soft p-3 text-sm">
                  <fieldset className="flex flex-col gap-1">
                    <legend className="mb-1 text-[13px] font-medium text-ink-soft">Send</legend>
                    <div className="flex h-9 flex-wrap items-center gap-3">
                      {VEHICLE_CLASSES.map((vehicleClass) => (
                        <label key={vehicleClass} className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={rule.classes.includes(vehicleClass)}
                            onChange={(event) =>
                              update((d) => {
                                const classes = d.phases[p].diversions[r].classes;
                                d.phases[p].diversions[r].classes = event.target.checked
                                  ? [...classes, vehicleClass]
                                  : classes.filter((c) => c !== vehicleClass);
                              })
                            }
                          />
                          {CLASS_NAMES[vehicleClass]}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <NumberField label="Share (%)" value={Math.round(rule.share * 100)} min={0} max={100} onChange={(v) => update((d) => void (d.phases[p].diversions[r].share = v / 100))} />
                  <label className="flex flex-col gap-1">
                    <span className="text-[13px] font-medium text-ink-soft">Via</span>
                    <select
                      value={rule.altRouteId}
                      onChange={(event) => update((d) => void (d.phases[p].diversions[r].altRouteId = event.target.value))}
                    >
                      {plan.altRoutes.map((route) => (
                        <option key={route.id} value={route.id}>
                          {route.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <fieldset className="flex flex-col gap-1">
                    <legend className="mb-1 text-[13px] font-medium text-ink-soft">Traffic going</legend>
                    <div className="flex h-9 flex-wrap items-center gap-3">
                      {DIRECTIONS.map((direction) => (
                        <label key={direction} className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={rule.directions.includes(direction)}
                            onChange={(event) =>
                              update((d) => {
                                const directions = d.phases[p].diversions[r].directions;
                                d.phases[p].diversions[r].directions = event.target.checked
                                  ? [...directions, direction]
                                  : directions.filter((x) => x !== direction);
                              })
                            }
                          />
                          {directionName(direction)}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <HoursField label="When" value={rule.hours} onChange={(v) => update((d) => void (d.phases[p].diversions[r].hours = v))} />
                  <button className="btn-quiet" onClick={() => update((d) => void d.phases[p].diversions.splice(r, 1))}>
                    Remove
                  </button>
                </div>
              ))}
              {plan.altRoutes.length > 0 ? (
                <button
                  className="w-fit"
                  onClick={() =>
                    update((d) =>
                      void d.phases[p].diversions.push({
                        id: newId(),
                        classes: ["truck"],
                        share: 1,
                        altRouteId: d.altRoutes[0].id,
                        directions: ["ab"],
                        hours: { ...d.phases[p].hours },
                      }),
                    )
                  }
                >
                  Add a diversion
                </button>
              ) : (
                <p className="text-sm text-ink-soft">Add an alternate route in step 3 to divert traffic.</p>
              )}
            </div>
          </div>
        ))}
        <button
          className="w-fit"
          onClick={() =>
            update((d) =>
              void d.phases.push({
                id: newId(),
                name: `Phase ${d.phases.length + 1}`,
                closedLanes: { ab: 1, ba: 0 },
                hours: { start: 22, end: 6 },
                diversions: [],
              }),
            )
          }
        >
          Add a phase
        </button>
      </Station>

      <Station
        step={6}
        title="Simulate a weekday"
        hint="Every phase runs against the same day of traffic with no construction, vehicle by vehicle."
      >
        <div className="flex flex-wrap items-center gap-4">
          <button className="btn-pink btn-lg w-fit" onClick={simulate}>
            Simulate a weekday
          </button>
          {comparison && (
            <span className="text-sm text-ink-soft">
              {1 + comparison.phases.length + comparison.phases.filter((p) => p.withDiversions).length} runs in{" "}
              {runMs} ms
            </span>
          )}
        </div>
        {issues.length > 0 && (
          <ul className="list-disc rounded-xl border border-danger/40 bg-white py-2 pr-3 pl-8 text-sm text-danger">
            {issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        )}
        {comparison && <ResultsTable plan={plan} comparison={comparison} />}
      </Station>

      {comparison && viewPhase && shownResult && (
        <Station step={7} title="See it">
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <select
              aria-label="Phase to show"
              value={viewPhaseId ?? ""}
              onChange={(event) => setViewPhaseId(event.target.value)}
            >
              {plan.phases.map((phase) => (
                <option key={phase.id} value={phase.id}>
                  {phase.name}
                </option>
              ))}
            </select>
            {viewResult?.withDiversions && (
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={viewDiverted} onChange={(event) => setViewDiverted(event.target.checked)} />
                With its diversions
              </label>
            )}
          </div>
          <RenderPanel
            siteId={siteId}
            unsaved={dirty}
            phaseId={viewPhase.id}
            prompt={buildRenderPrompt(plan, viewPhase, shownResult, Boolean(viewDiverted && viewResult?.withDiversions)).prompt}
          />
          <h3 className="mt-4 font-display text-xl">The simulation, minute by minute</h3>
          <p className="max-w-[62ch] text-sm text-ink-soft">
            The video above illustrates the numbers; this view is the simulation itself. Pink is the closed work zone,
            light dots are queued vehicles.
          </p>
          <QueueView
            key={`${viewPhase.id}-${viewDiverted && viewResult?.withDiversions ? "d" : "n"}`}
            plan={plan}
            phase={viewPhase}
            result={shownResult}
          />
        </Station>
      )}
    </main>
  );
}
