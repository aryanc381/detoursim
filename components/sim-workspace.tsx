"use client";

import { useEffect, useState } from "react";
import { useEditor } from "@/components/editor/editor";
import { QueueMap } from "@/components/map/map-panels";
import { QueueView } from "@/components/queue-view";
import { ChangesPanel, SuggestionList, hoursText, useSuggestions } from "@/components/suggestions";
import { useT } from "@/lib/i18n/client";
import type { RunResult } from "@/lib/sim/simulate";

type Tab = "results" | "changes";

/**
 * The simulation page, as AdaTwin's run page: the simulated weekday fills
 * the screen on the real road, and a pane beside it holds the results, each
 * one shown on the map when clicked, then Gemini's suggestions and the
 * changes picked from them. Applying a change re-runs everything at once.
 */
export function SimWorkspace() {
  const { plan, outcome } = useEditor();
  const t = useT();
  const s = useSuggestions();
  const [tab, setTab] = useState<Tab>("results");
  const [chosen, setChosen] = useState<{ phaseId: string; diverted: boolean } | null>(null);
  const [view, setView] = useState<"map" | "lanes">(plan.road.map ? "map" : "lanes");
  const [full, setFull] = useState(false);

  useEffect(() => {
    if (!full) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setFull(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  const comparison = outcome?.comparison;
  if (!comparison || plan.phases.length === 0) return null;

  // Shown: the plan clicked in the pane, else the first phase.
  const phase = plan.phases.find((p) => p.id === chosen?.phaseId) ?? plan.phases[0];
  const run = comparison.phases.find((p) => p.phaseId === phase.id);
  if (!run) return null;
  const diverted = Boolean(chosen?.diverted && run.withDiversions);
  const result = diverted && run.withDiversions ? run.withDiversions : run.withoutDiversions;
  const showMap = view === "map" && Boolean(plan.road.map);
  const key = `${phase.id}-${diverted ? "d" : "n"}`;

  const pill = (pressed: boolean) =>
    `h-8! border-0! px-4! hover:transform-none! hover:shadow-none! ${pressed ? "bg-ink! text-paper!" : "bg-transparent! text-ink-soft!"}`;
  const tabButton = (pressed: boolean) =>
    `relative flex-1 rounded-full px-3 py-1.5 text-sm font-semibold ${pressed ? "bg-ink text-paper" : "text-ink-soft hover:text-ink"}`;

  const worst = (r: RunResult) =>
    t("Worst queue {m} m at {time}", { m: Math.round(r.worstQueueM).toLocaleString("en-IN"), time: r.worstQueueAt });

  return (
    <div
      className={
        full
          ? "fixed inset-0 z-50 flex flex-col bg-ink lg:flex-row"
          : "relative my-2 ml-[calc(50%-50vw)] flex w-screen flex-col border-y border-ink bg-ink lg:h-[calc(100dvh-4rem)] lg:min-h-[600px] lg:flex-row"
      }
    >
      {/* The simulated day on the real road. */}
      <div className={`relative min-w-0 ${full ? "min-h-0 flex-1" : "h-[62vh] lg:h-auto lg:flex-1"}`}>
        {showMap ? (
          <QueueMap key={key} phase={phase} result={result} bare />
        ) : (
          <div className="size-full overflow-y-auto bg-paper px-4 pt-20 pb-6 sm:px-6">
            <QueueView key={key} plan={plan} phase={phase} result={result} />
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start gap-2 p-3 sm:p-4">
          {plan.road.map && (
            <div
              role="group"
              aria-label={t("Show")}
              className="pointer-events-auto flex rounded-full border border-ink bg-card p-1 shadow-hard-sm"
            >
              {(["map", "lanes"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={view === option}
                  onClick={() => setView(option)}
                  className={pill(view === option)}
                >
                  {option === "map" ? t("Map") : t("Lanes")}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => setFull(!full)}
            className="btn-quiet pointer-events-auto bg-card! shadow-hard-sm"
            title={full ? "Esc" : undefined}
          >
            {full ? t("Exit full screen") : t("Full screen")}
          </button>
          <p className="pointer-events-auto rounded-full border border-ink bg-ink px-4 py-1.5 text-sm font-semibold text-paper shadow-hard-sm">
            {phase.name}
            {diverted && <span className="font-normal text-sky"> + {t("with its diversions")}</span>}
          </p>
        </div>
      </div>

      {/* Results, suggestions and changes. */}
      <aside
        aria-label={t("Results and suggestions")}
        className={`flex w-full flex-col bg-card lg:w-[440px] lg:shrink-0 lg:border-l lg:border-ink ${full ? "max-h-[45vh] lg:max-h-none" : ""}`}
      >
        <div role="tablist" aria-label={t("Pane")} className="m-3 flex rounded-full border border-ink bg-paper p-1">
          <button type="button" role="tab" aria-selected={tab === "results"} onClick={() => setTab("results")} className={tabButton(tab === "results")}>
            {t("Results")}
          </button>
          <button type="button" role="tab" aria-selected={tab === "changes"} onClick={() => setTab("changes")} className={tabButton(tab === "changes")}>
            {t("Changes ({n})", { n: s.picked.size + s.versions.length })}
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto border-t border-rule px-5 py-5">
          {tab === "results" ? (
            <>
              <section className="flex flex-col gap-2">
                <h2 className="font-display text-xl">{t("Results of a weekday")}</h2>
                <p className="text-xs text-ink-soft">{t("Click a plan to show it on the map.")}</p>
                <p className="rounded-2xl border border-rule px-3 py-2 text-sm text-ink-soft">
                  <span className="font-semibold">{t("No construction")}</span>
                  <span className="block">{worst(comparison.baseline)}</span>
                </p>
                {comparison.phases.map((p) => {
                  const name = plan.phases.find((x) => x.id === p.phaseId)?.name ?? p.phaseId;
                  const options: { diverted: boolean; result: RunResult }[] = [
                    { diverted: false, result: p.withoutDiversions },
                    ...(p.withDiversions ? [{ diverted: true, result: p.withDiversions }] : []),
                  ];
                  return options.map((o) => {
                    const on = p.phaseId === phase.id && o.diverted === diverted;
                    return (
                      <button
                        key={`${p.phaseId}-${o.diverted}`}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setChosen({ phaseId: p.phaseId, diverted: o.diverted })}
                        className={`flex flex-col gap-1 rounded-2xl border p-3 text-left transition-colors ${on ? "border-ink bg-sky-soft shadow-hard-sm" : "border-rule bg-card hover:border-ink"} ${o.diverted ? "ml-5" : ""}`}
                      >
                        <span className="text-sm font-semibold">
                          {o.diverted ? (
                            <span className="text-line-blue">
                              <span aria-hidden className="mr-1.5 inline-block size-2 rounded-full bg-line-blue align-middle" />
                              {t("with its diversions")}
                            </span>
                          ) : (
                            name
                          )}
                        </span>
                        <span className="flex items-baseline gap-2">
                          <span className="font-display text-3xl leading-none text-line-pink tabular-nums">
                            {hoursText(o.result.extraCommuterHours)}
                          </span>
                          <span className="text-xs text-ink-soft">{t("extra commuter-hours a day")}</span>
                        </span>
                        <span className="text-xs text-ink-soft tabular-nums">{worst(o.result)}</span>
                      </button>
                    );
                  });
                })}
              </section>
              <SuggestionList s={s} />
            </>
          ) : (
            <ChangesPanel s={s} />
          )}
        </div>

        {/* The picked changes, whichever tab is open: try them, apply them. */}
        {s.together && tab === "results" && (
          <div className="flex flex-wrap items-center gap-3 border-t border-ink bg-ink p-3 text-paper">
            {"error" in s.together && s.together.error ? (
              <p className="flex-1 text-sm">{t("These do not work together: {error}", { error: s.together.error })}</p>
            ) : (
              <p className="flex-1 text-sm tabular-nums">
                {t("{count} picked, together: extra commuter-hours", { count: s.picked.size })}{" "}
                <span className="font-semibold">{hoursText(s.now)}</span> →{" "}
                <span className="text-lg font-semibold text-metro-pink">{hoursText(s.together.hours!)}</span>
              </p>
            )}
            <button
              type="button"
              className="btn-pink"
              onClick={s.apply}
              disabled={"error" in s.together && Boolean(s.together.error)}
            >
              {t("Apply to the plan")}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
