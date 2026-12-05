"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { type Phase, type Plan, coversHour } from "@/lib/plan";
import type { RunResult } from "@/lib/sim/simulate";

const WIDTH = 800;
const HEIGHT = 280;
const LANE = 16;
/** Where the barricade starts, for each direction (A→B drives right, B→A left). */
const BARRICADE = { ab: 520, ba: 280 };
const WORK_ZONE = 120;

const clock = (minute: number) =>
  `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/**
 * A schematic of the work zone at one minute of the day: lanes, the closed
 * lanes hatched orange, and each direction's queue drawn back from the
 * barricade in proportion to its length.
 */
export function QueueView({ plan, phase, result }: { plan: Plan; phase: Phase; result: RunResult }) {
  const t = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [minute, setMinute] = useState(result.peakHour * 60);
  const [playing, setPlaying] = useState(false);

  // Longest queue of the day sets the scale, so the bar never leaves the canvas.
  let longest = 0;
  for (const value of result.queueByMinute.ab) longest = Math.max(longest, value);
  for (const value of result.queueByMinute.ba) longest = Math.max(longest, value);
  const metresPerPixel = Math.max(500, longest * 1.1) / 460;

  useEffect(() => {
    if (!playing) return;
    const end = Math.min(1439, (result.peakHour + 2) * 60);
    let frame = 0;
    const step = () => {
      setMinute((m) => {
        if (m >= end) {
          setPlaying(false);
          return m;
        }
        return m + 1;
      });
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, result.peakHour]);

  const working = coversHour(phase.hours, Math.floor(minute / 60));

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = "#e6eeff";
    context.fillRect(0, 0, WIDTH, HEIGHT);

    const drawDirection = (direction: "ab" | "ba", top: number) => {
      const lanes = plan.road.lanes[direction];
      const closed = working ? phase.closedLanes[direction] : 0;
      const height = lanes * LANE;
      // Asphalt and lane lines.
      context.fillStyle = "#141b3c";
      context.fillRect(0, top, WIDTH, height);
      context.strokeStyle = "#4a5275";
      context.setLineDash([12, 10]);
      for (let lane = 1; lane < lanes; lane++) {
        context.beginPath();
        context.moveTo(0, top + lane * LANE);
        context.lineTo(WIDTH, top + lane * LANE);
        context.stroke();
      }
      context.setLineDash([]);

      // Closed lanes: the lanes nearest the median (the inner edge of each strip).
      const barricadeX = BARRICADE[direction];
      const zoneX = direction === "ab" ? barricadeX : barricadeX - WORK_ZONE;
      for (let lane = 0; lane < closed; lane++) {
        const laneTop = direction === "ab" ? top + height - (lane + 1) * LANE : top + lane * LANE;
        context.fillStyle = "#ff9cc6";
        context.fillRect(zoneX, laneTop, WORK_ZONE, LANE);
        context.strokeStyle = "#d81b72";
        for (let x = zoneX; x < zoneX + WORK_ZONE; x += 10) {
          context.beginPath();
          context.moveTo(x, laneTop + LANE);
          context.lineTo(x + 8, laneTop);
          context.stroke();
        }
      }

      // The queue, drawn back from the barricade.
      const queueM = result.queueByMinute[direction][minute] ?? 0;
      const length = Math.min(barricadeX, queueM / metresPerPixel);
      const openLanes = lanes - closed;
      context.fillStyle = "#f3f5fc";
      for (let lane = 0; lane < openLanes; lane++) {
        const laneTop = direction === "ab" ? top + lane * LANE : top + height - (lane + 1) * LANE;
        for (let d = 4; d < length; d += 9) {
          const x = direction === "ab" ? barricadeX - d : barricadeX + d;
          // Fixed jitter so the dots look like traffic rather than a ruler.
          const jitter = ((d * 7 + lane * 13) % 5) - 2;
          context.fillRect(x - 3, laneTop + 4 + jitter / 2, 6, LANE - 8);
        }
      }

      // Labels.
      context.fillStyle = "#141b3c";
      context.font = "500 12px \"Inter Variable\", \"Noto Sans Devanagari Variable\", system-ui, sans-serif";
      const name =
        direction === "ab"
          ? `${plan.road.fromName} → ${plan.road.toName}`
          : `${plan.road.toName} → ${plan.road.fromName}`;
      context.fillText(
        t("{name}: {open} of {lanes} lanes open, queue {queue} m", { name, open: lanes - closed, lanes, queue: Math.round(queueM) }),
        8,
        top - 6,
      );
    };

    drawDirection("ab", 60);
    drawDirection("ba", 60 + plan.road.lanes.ab * LANE + 70);

    context.fillStyle = "#141b3c";
    context.font = "600 14px \"Inter Variable\", \"Noto Sans Devanagari Variable\", system-ui, sans-serif";
    context.fillText(`${clock(minute)}: ${working ? t("work under way") : t("no work, all lanes open")}`, 8, 22);
  }, [plan, phase, result, minute, working, metresPerPixel, t]);

  return (
    <div className="flex flex-col gap-2">
      <canvas
        ref={canvas}
        width={WIDTH}
        height={HEIGHT}
        className="max-w-full rounded-2xl border border-ink"
      />
      <div className="flex items-center gap-3 text-sm">
        <button
          onClick={() => {
            if (!playing) setMinute(Math.max(0, (result.peakHour - 1) * 60));
            setPlaying(!playing);
          }}
        >
          {playing ? t("Pause") : t("Play {from}–{to}", { from: clock(Math.max(0, (result.peakHour - 1) * 60)), to: clock(Math.min(1439, (result.peakHour + 2) * 60)) })}
        </button>
        <input
          type="range"
          aria-label={t("Time of day")}
          min={0}
          max={1439}
          value={minute}
          className="flex-1"
          onChange={(event) => {
            setPlaying(false);
            setMinute(Number(event.target.value));
          }}
        />
        <span className="w-12 font-semibold tabular-nums">{clock(minute)}</span>
      </div>
    </div>
  );
}
