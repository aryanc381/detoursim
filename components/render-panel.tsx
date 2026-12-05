"use client";

import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";

type Status = "none" | "rendering" | "ready" | "failed";

/**
 * The generated video for one phase: finds a clip already made for this
 * exact prompt, or renders one on request. Rendering spends money, so it only
 * ever happens on the button, for a saved site, and never twice per prompt.
 */
export function RenderPanel({
  siteId,
  unsaved,
  phaseId,
  prompt,
  compact = false,
}: {
  siteId?: string;
  unsaved: boolean;
  phaseId: string;
  prompt: string;
  /** Side by side: no prompt underneath, and the clip fills its column. */
  compact?: boolean;
}) {
  const [state, setState] = useState<{ status: Status; renderId?: string; message?: string }>({
    status: "none",
  });
  const t = useT();
  const [busy, setBusy] = useState(false);

  // Look for a clip already made from this prompt.
  useEffect(() => {
    if (!siteId) return;
    let cancelled = false;
    fetch(`/api/sites/${siteId}/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phaseId, prompt, lookupOnly: true }),
    })
      .then((response) => response.json())
      .then((body) => {
        if (!cancelled) setState({ status: body.status ?? "none", renderId: body.renderId ?? undefined });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "none" });
      });
    return () => {
      cancelled = true;
    };
  }, [siteId, phaseId, prompt]);

  const render = async () => {
    if (!siteId) return;
    setBusy(true);
    setState({ status: "rendering", message: t("Generating the video… this takes about a minute.") });
    try {
      const response = await fetch(`/api/sites/${siteId}/render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phaseId, prompt }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? t("Render failed ({status})", { status: response.status }));
      setState({
        status: body.status,
        renderId: body.renderId ?? undefined,
        message: body.status === "rendering" ? t("Already being generated; check back in a minute.") : undefined,
      });
    } catch (error) {
      setState({ status: "failed", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  const blocked = !siteId
    ? t("Save this as a site (with its photo) to generate a video of it.")
    : unsaved
      ? t("Save your changes first: the video is made from the saved photo.")
      : null;

  return (
    <div className="flex flex-col gap-2">
      {state.status === "ready" && state.renderId ? (
        <video
          key={state.renderId}
          src={`/api/renders/${state.renderId}`}
          className={`w-full rounded-2xl border border-ink shadow-hard ${compact ? "aspect-video bg-ink object-cover" : "max-w-3xl"}`}
          controls
          autoPlay
          muted
          loop
          playsInline
        />
      ) : (
        <div
          className={`flex flex-wrap items-center gap-3 text-sm ${compact ? "aspect-video content-center justify-center rounded-2xl border border-dashed border-rule bg-card p-4 text-center" : ""}`}
        >
          <button className="btn-ink" onClick={render} disabled={Boolean(blocked) || busy || state.status === "rendering"}>
            {busy ? t("Generating…") : t("Generate video of this phase (about $0.56)")}
          </button>
          <span className={state.status === "failed" ? "text-danger" : "text-ink-soft"}>
            {blocked ?? state.message ?? ""}
          </span>
        </div>
      )}
      <details className={`text-xs text-ink-soft ${compact ? "hidden" : ""}`}>
        <summary className="w-fit cursor-pointer">{t("The video prompt, written from the simulation")}</summary>
        <pre className="mt-2 max-w-3xl rounded-xl border border-rule bg-card p-3 whitespace-pre-wrap">{prompt}</pre>
      </details>
    </div>
  );
}
