"use client";

import Link from "next/link";
import { notFound } from "next/navigation";
import { useState } from "react";
import { useEditor } from "@/components/editor/editor";
import { CompareClips } from "@/components/compare-clips";
import { HoursField, NumberField, TextField } from "@/components/fields";
import { MapDetours, MapPicker, QueueMap } from "@/components/map/map-panels";
import { Notice } from "@/components/notice";
import { QueueView } from "@/components/queue-view";
import { RenderPanel } from "@/components/render-panel";
import { ResultsTable } from "@/components/results-table";
import { Suggestions } from "@/components/suggestions";
import { DIRECTIONS, VEHICLE_CLASSES, type VehicleClass } from "@/lib/plan";
import { useT } from "@/lib/i18n/client";
import { buildRenderPrompt } from "@/lib/render-prompt";
import { STEPS, type StepSlug, stepHref, stepIndex } from "@/lib/steps";

const CLASS_NAMES: Record<VehicleClass, string> = {
  twoWheeler: "Two-wheelers",
  car: "Cars",
  bus: "Buses",
  truck: "Trucks",
};

/** Short ids; crypto.randomUUID needs a secure context, which a LAN IP is not. */
const newId = () => Math.random().toString(36).slice(2, 10);

const BODIES: Record<StepSlug, () => React.ReactNode> = {
  photo: PhotoStep,
  road: RoadStep,
  routes: RoutesStep,
  traffic: TrafficStep,
  phases: PhasesStep,
  results: ResultsStep,
  video: VideoStep,
  notice: NoticeStep,
};

/**
 * One page of the editor: its heading, then its form or results. The step
 * comes from the layout's editor, so the page reads no params of its own and
 * moving between steps needs nothing from the server.
 */
export function EditorStep() {
  const { step } = useEditor();
  const t = useT();
  if (!step) notFound();
  const { title, hint } = STEPS[stepIndex(step)];
  const Body = BODIES[step];
  return (
    <section aria-labelledby="step-title" className="flex flex-col gap-4">
      <div className="print:hidden">
        <h1 id="step-title" className="font-display text-[2rem] leading-tight tracking-[-0.01em]">
          {t(title)}
        </h1>
        <p className="mt-1 max-w-[62ch] text-sm text-ink-soft">{t(hint)}</p>
      </div>
      <div className="flex flex-col gap-3">
        <Body />
      </div>
    </section>
  );
}

function PhotoStep() {
  const { photoFile, photoUrl, choosePhoto, readRoad, reading, samplePhoto } = useEditor();
  const t = useT();
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label={t("Site photo")}
          onChange={(event) => choosePhoto(event.target.files?.[0] ?? null)}
        />
        {photoFile && (
          <button className="btn-quiet" disabled={reading.busy} onClick={() => readRoad(photoFile)}>
            {t("Read the road again")}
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
            alt={t("The site")}
            className="max-h-[28rem] w-fit max-w-full rounded-2xl border border-ink object-cover shadow-hard"
          />
          {samplePhoto && photoUrl === samplePhoto.url && (
            <figcaption className="text-xs text-ink-soft">
              {t("Photo:")}{" "}
              <a className="underline underline-offset-2" href={samplePhoto.href} target="_blank" rel="noreferrer">
                {samplePhoto.credit}
              </a>
            </figcaption>
          )}
        </figure>
      ) : (
        <p className="text-sm text-ink-soft">{t("No photo yet. You can also fill in the road by hand on the next page.")}</p>
      )}
    </>
  );
}

function RoadStep() {
  const { plan, update, directionName } = useEditor();
  const t = useT();
  return (
    <MapPicker
      panel={
      <div className="flex flex-col gap-3">
      <h2 className="font-display text-xl">{t("The road")}</h2>
      <div className="flex flex-wrap gap-3">
        <TextField label={t("Road")} value={plan.road.name} onChange={(v) => update((d) => void (d.road.name = v))} width="w-[19rem]" />
        <TextField label={t("Place A")} value={plan.road.fromName} onChange={(v) => update((d) => void (d.road.fromName = v))} width="w-40" />
        <TextField label={t("Place B")} value={plan.road.toName} onChange={(v) => update((d) => void (d.road.toName = v))} width="w-40" />
      </div>
      <div className="flex flex-wrap gap-3">
        {DIRECTIONS.map((direction) => (
          <NumberField
            key={direction}
            label={t("Lanes {direction}", { direction: directionName(direction) })}
            value={plan.road.lanes[direction]}
            min={1}
            max={5}
            width="w-40"
            onChange={(v) => update((d) => void (d.road.lanes[direction] = v))}
          />
        ))}
        <NumberField label={t("Work zone length (km)")} value={plan.road.lengthKm} step={0.1} min={0.1} width="w-36" onChange={(v) => update((d) => void (d.road.lengthKm = v))} />
        <NumberField label={t("Free-flow speed (km/h)")} value={plan.road.speedKph} min={5} width="w-36" onChange={(v) => update((d) => void (d.road.speedKph = v))} />
      </div>
      </div>
      }
    />
  );
}

function RoutesStep() {
  const { plan, update } = useEditor();
  const t = useT();
  return (
    <>
      <MapDetours />
      {plan.altRoutes.length === 0 && <p className="text-sm text-ink-soft">{t("No alternate routes: nothing can be diverted.")}</p>}
      {plan.altRoutes.map((route, r) => (
        <div key={route.id} className="flex flex-wrap items-end gap-3 border-l-[6px] border-line-blue pl-4">
          <TextField label={t("Name")} value={route.name} onChange={(v) => update((d) => void (d.altRoutes[r].name = v))} width="w-48" />
          <NumberField label={t("Length (km)")} value={route.lengthKm} step={0.1} onChange={(v) => update((d) => void (d.altRoutes[r].lengthKm = v))} />
          <NumberField label={t("Lanes each way")} value={route.lanes} min={1} max={5} width="w-28" onChange={(v) => update((d) => void (d.altRoutes[r].lanes = v))} />
          <NumberField label={t("Speed (km/h)")} value={route.speedKph} onChange={(v) => update((d) => void (d.altRoutes[r].speedKph = v))} />
          <NumberField label={t("Own traffic at peak (veh/h)")} value={route.backgroundPeakVph} step={100} width="w-48" onChange={(v) => update((d) => void (d.altRoutes[r].backgroundPeakVph = v))} />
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
            {t("Remove")}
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
                name: t("New route"),
                lengthKm: 3,
                lanes: 2,
                speedKph: 25,
                backgroundPeakVph: 1200,
              }),
            )
          }
        >
          {t("Add an alternate route")}
        </button>
      )}
    </>
  );
}

function TrafficStep() {
  const { plan, update, directionName } = useEditor();
  const t = useT();
  return (
    <>
      <div className="flex flex-wrap gap-3">
        {DIRECTIONS.map((direction) => (
          <NumberField
            key={direction}
            label={t("Peak hour, {direction} (veh/h)", { direction: directionName(direction) })}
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
            label={`${t(CLASS_NAMES[vehicleClass])} (%)`}
            value={Math.round(plan.demand.mix[vehicleClass] * 1000) / 10}
            step={1}
            width="w-28"
            onChange={(v) => update((d) => void (d.demand.mix[vehicleClass] = v / 100))}
          />
        ))}
      </div>
    </>
  );
}

function PhasesStep() {
  const { plan, update, directionName, siteKey } = useEditor();
  const t = useT();
  return (
    <>
      {plan.phases.length === 0 && <p className="text-sm text-ink-soft">{t("No phases yet: add one to close lanes.")}</p>}
      {plan.phases.map((phase, p) => (
        <div key={phase.id} className="flex flex-col gap-4 rounded-2xl border border-ink bg-card p-4 shadow-hard-sm sm:p-5">
          <div className="flex flex-wrap items-end gap-3">
            <TextField label={t("Phase")} value={phase.name} onChange={(v) => update((d) => void (d.phases[p].name = v))} width="w-80" />
            {DIRECTIONS.map((direction) => (
              <label key={direction} className="flex flex-col gap-1">
                <span className="text-[13px] font-medium text-ink-soft">{t("Lanes closed, {direction}", { direction: directionName(direction) })}</span>
                <select
                  className="w-fit"
                  value={phase.closedLanes[direction]}
                  onChange={(event) => update((d) => void (d.phases[p].closedLanes[direction] = Number(event.target.value)))}
                >
                  {Array.from({ length: plan.road.lanes[direction] }, (_, n) => (
                    <option key={n} value={n}>
                      {t("{n} of {lanes}", { n, lanes: plan.road.lanes[direction] })}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <HoursField label={t("Work hours")} value={phase.hours} onChange={(v) => update((d) => void (d.phases[p].hours = v))} />
            <button className="btn-quiet ml-auto" onClick={() => update((d) => void d.phases.splice(p, 1))}>
              {t("Remove phase")}
            </button>
          </div>

          <div className="flex flex-col gap-3 border-l-[6px] border-line-blue pl-4">
            <h2 className="text-sm font-semibold text-line-blue">{t("Diversions")}</h2>
            {phase.diversions.length === 0 && (
              <p className="text-sm text-ink-soft">{t("None: all traffic stays on {road}.", { road: plan.road.name || t("the road") })}</p>
            )}
            {phase.diversions.map((rule, r) => (
              <div key={rule.id} className="flex flex-wrap items-end gap-3 rounded-xl bg-sky-soft p-3 text-sm">
                <fieldset className="flex flex-col gap-1">
                  <legend className="mb-1 text-[13px] font-medium text-ink-soft">{t("Send")}</legend>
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
                        {t(CLASS_NAMES[vehicleClass])}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <NumberField label={t("Share (%)")} value={Math.round(rule.share * 100)} min={0} max={100} onChange={(v) => update((d) => void (d.phases[p].diversions[r].share = v / 100))} />
                <label className="flex flex-col gap-1">
                  <span className="text-[13px] font-medium text-ink-soft">{t("Via")}</span>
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
                  <legend className="mb-1 text-[13px] font-medium text-ink-soft">{t("Traffic going")}</legend>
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
                <HoursField label={t("When")} value={rule.hours} onChange={(v) => update((d) => void (d.phases[p].diversions[r].hours = v))} />
                <button className="btn-quiet" onClick={() => update((d) => void d.phases[p].diversions.splice(r, 1))}>
                  {t("Remove")}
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
                {t("Add a diversion")}
              </button>
            ) : (
              <p className="text-sm text-ink-soft">
                <Link href={stepHref(siteKey, "routes")} scroll={false} className="font-semibold underline underline-offset-2">
                  {t("Add an alternate route")}
                </Link>{" "}
                {t("to divert traffic.")}
              </p>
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
              name: t("Phase {n}", { n: d.phases.length + 1 }),
              closedLanes: { ab: 1, ba: 0 },
              hours: { start: 22, end: 6 },
              diversions: [],
            }),
          )
        }
      >
        {t("Add a phase")}
      </button>
    </>
  );
}

function NoticeStep() {
  const { outcome, plan } = useEditor();
  const t = useT();
  if (!outcome) return null;
  if (!outcome.comparison) return <PlanIssues />;
  if (plan.phases.length === 0) return <p className="text-sm text-ink-soft">{t("Add a phase to see it.")}</p>;
  return <Notice />;
}

/** The plan's problems, each with a link to the page that fixes it. */
function PlanIssues() {
  const { outcome, siteKey } = useEditor();
  const t = useT();
  if (!outcome || outcome.issues.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-danger/40 bg-white p-4 text-sm">
      <p className="font-semibold text-danger">{t("The plan can't be simulated yet:")}</p>
      <ul className="flex flex-col gap-1">
        {outcome.issues.map((issue) => (
          <li key={issue.message} className="flex flex-wrap gap-x-2">
            <span className="text-danger">{issue.message}</span>
            <Link href={stepHref(siteKey, issue.step)} scroll={false} className="font-semibold underline underline-offset-2">
              {t("Fix on {step}", { step: t(STEPS[stepIndex(issue.step)].title) })}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ResultsStep() {
  const { plan, outcome } = useEditor();
  const t = useT();
  if (!outcome) return null;
  if (!outcome.comparison) return <PlanIssues />;
  const { comparison, runMs } = outcome;
  return (
    <>
      {/* The run time is measured wherever it renders, so the server's and the browser's differ. */}
      <p className="text-sm text-ink-soft" suppressHydrationWarning>
        {t("{runs} runs in {ms} ms", { runs: 1 + comparison.phases.length + comparison.phases.filter((p) => p.withDiversions).length, ms: runMs })}
      </p>
      <ResultsTable plan={plan} comparison={comparison} />
      <Suggestions />
    </>
  );
}

function VideoStep() {
  const { plan, outcome, siteId: savedId, dirty, sample } = useEditor();
  // The sample makes and shows its clips without being saved.
  const siteId = sample ? "sample" : savedId;
  const unsaved = sample ? false : dirty;
  const t = useT();
  const [chosenPhaseId, setChosenPhaseId] = useState<string | null>(null);
  const [viewDiverted, setViewDiverted] = useState(false);
  if (!outcome) return null;
  if (!outcome.comparison) return <PlanIssues />;
  if (plan.phases.length === 0) return <p className="text-sm text-ink-soft">{t("Add a phase to see it.")}</p>;

  const viewPhase = plan.phases.find((p) => p.id === chosenPhaseId) ?? plan.phases[0];
  const viewResult = outcome.comparison.phases.find((p) => p.phaseId === viewPhase.id);
  if (!viewResult) return null;
  const diverted = Boolean(viewDiverted && viewResult.withDiversions);
  const shownResult = diverted && viewResult.withDiversions ? viewResult.withDiversions : viewResult.withoutDiversions;

  return (
    <>
      <CompareClips plan={plan} comparison={outcome.comparison} siteId={siteId} unsaved={unsaved} />
      <h2 className="mt-6 font-display text-xl">{t("One plan at a time")}</h2>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <select aria-label={t("Phase to show")} value={viewPhase.id} onChange={(event) => setChosenPhaseId(event.target.value)}>
          {plan.phases.map((phase) => (
            <option key={phase.id} value={phase.id}>
              {phase.name}
            </option>
          ))}
        </select>
        {viewResult.withDiversions && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={viewDiverted} onChange={(event) => setViewDiverted(event.target.checked)} />
            {t("With its diversions")}
          </label>
        )}
      </div>
      <RenderPanel
        siteId={siteId}
        unsaved={unsaved}
        phaseId={viewPhase.id}
        prompt={buildRenderPrompt(plan, viewPhase, shownResult, diverted).prompt}
      />
      {plan.road.map && (
        <>
          <h2 className="mt-6 font-display text-xl">{t("On the map")}</h2>
          <p className="max-w-[62ch] text-sm text-ink-soft">
            {t("The queue the simulation measured, drawn back along the real road from the work zone.")}
          </p>
          <QueueMap key={`${viewPhase.id}-${diverted ? "d" : "n"}`} phase={viewPhase} result={shownResult} />
        </>
      )}
      <h2 className="mt-6 font-display text-xl">{t("The simulation, minute by minute")}</h2>
      <p className="max-w-[62ch] text-sm text-ink-soft">
        {t("The video above illustrates the numbers; this view is the simulation itself. Pink is the closed work zone, light dots are queued vehicles.")}
      </p>
      <QueueView key={`${viewPhase.id}-${diverted ? "d" : "n"}`} plan={plan} phase={viewPhase} result={shownResult} />
      {/* The results and Gemini's suggestions beside the simulation: apply one and watch it above. */}
      <h2 className="mt-6 font-display text-xl">{t("Results of a weekday")}</h2>
      <ResultsTable plan={plan} comparison={outcome.comparison} />
      <Suggestions />
    </>
  );
}
