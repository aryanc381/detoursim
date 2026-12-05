"use client";

import { useMemo, useState } from "react";
import { useEditor } from "@/components/editor/editor";
import { useLanguage, useT } from "@/lib/i18n/client";
import type { Plan } from "@/lib/plan";
import { type Measured, type Suggestion, applyChanges, measure, totalHours } from "@/lib/suggest";
import { compare } from "@/lib/sim/simulate";

export const hoursText = (n: number) => Math.round(n).toLocaleString("en-IN");

/**
 * Gemini's suggestions, as in AdaTwin: each is simulated on a copy of the
 * plan before it is shown, the picked ones are tried together, and applying
 * them makes a new version of the plan that can be undone. The state is one
 * hook, so the suggestion list and the picked changes can sit in different tabs.
 */
export function useSuggestions() {
  const { plan, update } = useEditor();
  const t = useT();
  const language = useLanguage();
  const [measured, setMeasured] = useState<Measured[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [versions, setVersions] = useState<{ label: string; plan: Plan; hours: number }[]>([]);

  const now = useMemo(() => totalHours(compare(plan)), [plan]);

  const ask = async () => {
    setBusy(true);
    setMessage({ text: t("Gemini is reading the plan and its results…") });
    try {
      const response = await fetch("/api/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, language }),
      });
      const body = (await response.json().catch(() => ({}))) as { suggestions?: Suggestion[]; error?: string };
      if (!response.ok || !body.suggestions) throw new Error(body.error ?? `HTTP ${response.status}`);
      const results = measure(plan, body.suggestions).sort((a, b) => (a.hours ?? Infinity) - (b.hours ?? Infinity));
      setMeasured(results);
      setPicked(new Set());
      setMessage(
        results.length === 0 ? { text: t("Gemini had no changes to suggest for this plan.") } : null,
      );
    } catch (error) {
      setMessage({
        text: t("Gemini could not suggest changes: {error}", {
          error: error instanceof Error ? error.message : String(error),
        }),
        error: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (i: number, on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      if (on) next.add(i);
      else next.delete(i);
      return next;
    });

  // The picked suggestions made one after another on one copy.
  const together = useMemo(() => {
    if (!measured || picked.size === 0) return null;
    const changes = [...picked].flatMap((i) => measured[i].suggestion.changes);
    const applied = applyChanges(plan, changes);
    if ("error" in applied) return { error: applied.error };
    return { plan: applied.plan, hours: totalHours(compare(applied.plan)) };
  }, [measured, picked, plan]);

  const apply = () => {
    if (!together || !("plan" in together) || !together.plan || !measured) return;
    const next = together.plan;
    const label = [...picked].map((i) => measured[i].suggestion.title).join(" + ");
    setVersions((v) => [...v, { label, plan, hours: now }]);
    update((draft) => void Object.assign(draft, structuredClone(next)));
    setMeasured(null);
    setPicked(new Set());
    setMessage({
      text: t("Applied. Extra commuter-hours went from {from} to {to} a day.", {
        from: hoursText(now),
        to: hoursText(together.hours),
      }),
    });
  };

  const undo = () => {
    const last = versions[versions.length - 1];
    if (!last) return;
    update((draft) => void Object.assign(draft, structuredClone(last.plan)));
    setVersions((v) => v.slice(0, -1));
    setMessage({ text: t("Undone: {label}.", { label: last.label }) });
  };

  return { measured, picked, busy, message, versions, now, together, ask, toggle, apply, undo };
}

export type SuggestionsState = ReturnType<typeof useSuggestions>;

function Status({ message }: { message: SuggestionsState["message"] }) {
  if (!message) return null;
  return (
    <p
      role="status"
      className={`rounded-xl border px-3 py-2 text-sm ${message.error ? "border-danger/40 bg-white text-danger" : "border-sky bg-sky-soft"}`}
    >
      {message.text}
    </p>
  );
}

/** The ask button and the measured suggestions, to pick from. */
export function SuggestionList({ s, onPicked }: { s: SuggestionsState; onPicked?: () => void }) {
  const t = useT();
  return (
    <section aria-labelledby="suggest-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="suggest-title" className="font-display text-xl">
          {t("Suggestions")}
        </h2>
        <button type="button" className="btn-ink ml-auto" onClick={s.ask} disabled={s.busy}>
          {s.busy ? t("Asking Gemini…") : s.measured ? t("Ask again") : t("Suggest changes")}
        </button>
      </div>
      <p className="text-sm text-ink-soft">
        {t("Gemini proposes changes to the plan; each one is simulated before you see it. Pick some, try them together, and apply the ones that help.")}
      </p>
      <Status message={s.message} />

      {s.measured && (
        <ul className="flex flex-col gap-2">
          {s.measured.map((m, i) => {
            const delta = m.hours === undefined ? undefined : m.hours - s.now;
            const helps = delta !== undefined && delta < -0.5;
            return (
              <li key={`${i}-${m.suggestion.title}`}>
                <label
                  className={`flex cursor-pointer gap-3 rounded-2xl border bg-card p-3 ${s.picked.has(i) ? "border-ink shadow-hard-sm" : "border-rule"} ${helps ? "" : "opacity-60"}`}
                >
                  <input
                    type="checkbox"
                    aria-label={t("Pick: {title}", { title: m.suggestion.title })}
                    className="mt-1 size-4 shrink-0"
                    checked={s.picked.has(i)}
                    disabled={m.hours === undefined}
                    onChange={(event) => {
                      s.toggle(i, event.target.checked);
                      if (event.target.checked) onPicked?.();
                    }}
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="font-semibold leading-snug">{m.suggestion.title}</span>
                    <span className="text-sm text-ink-soft">{m.suggestion.why}</span>
                    {m.hours === undefined ? (
                      <span className="text-sm text-danger">{t("Could not be tried: {error}", { error: m.error })}</span>
                    ) : (
                      <span className="text-sm tabular-nums">
                        <span className={`text-lg font-semibold ${helps ? "text-line-blue" : "text-ink-soft"}`}>
                          {delta! <= 0 ? "−" : "+"}
                          {hoursText(Math.abs(delta!))}
                        </span>{" "}
                        <span className="text-ink-soft">
                          {helps ? t("extra commuter-hours a day") : t("no better: leave it")}
                        </span>
                      </span>
                    )}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The picked changes tried together, applying them, and the plan's versions. */
export function ChangesPanel({ s }: { s: SuggestionsState }) {
  const t = useT();
  const { together, versions } = s;
  return (
    <div className="flex flex-col gap-4">
      <Status message={s.message} />
      {together ? (
        <div className="flex flex-col gap-3 rounded-[22px] border border-ink bg-ink p-4 text-paper shadow-[4px_4px_0_0_var(--metro-pink)]">
          {"error" in together && together.error ? (
            <p className="text-sm">{t("These do not work together: {error}", { error: together.error })}</p>
          ) : (
            <p className="tabular-nums">
              {t("{count} picked, together: extra commuter-hours", { count: s.picked.size })}{" "}
              <span className="font-semibold">{hoursText(s.now)}</span> →{" "}
              <span className="text-xl font-semibold text-metro-pink">{hoursText(together.hours!)}</span> {t("a day")}
            </p>
          )}
          <button
            type="button"
            className="btn-pink w-fit"
            onClick={s.apply}
            disabled={"error" in together && Boolean(together.error)}
          >
            {t("Apply to the plan")}
          </button>
        </div>
      ) : (
        <p className="text-sm text-ink-soft">
          {t("Pick suggestions on the results tab to try them together here.")}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">{t("Versions")}</h3>
        <ol className="flex flex-col gap-1 text-sm">
          {versions.map((v, i) => (
            <li key={i} className="flex gap-3 tabular-nums text-ink-soft">
              <span>{i + 1}.</span>
              <span>{i === 0 ? t("As planned") : versions[i - 1].label}</span>
              <span className="ml-auto shrink-0">{t("{n} h", { n: hoursText(v.hours) })}</span>
            </li>
          ))}
          <li className="flex gap-3 font-semibold tabular-nums">
            <span>{versions.length + 1}.</span>
            <span>
              {versions.length
                ? t("Now: {label}", { label: versions[versions.length - 1].label })
                : t("As planned")}
            </span>
            <span className="ml-auto shrink-0">{t("{n} h", { n: hoursText(s.now) })}</span>
          </li>
        </ol>
        {versions.length > 0 && (
          <button type="button" className="btn-quiet w-fit" onClick={s.undo}>
            {t("Undo the last change")}
          </button>
        )}
      </div>
    </div>
  );
}
