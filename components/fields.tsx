"use client";

import { ALL_DAY, type WorkHours } from "@/lib/plan";

/** Small form controls the editor repeats. Plain HTML, no styling effort. */

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  width = "w-20",
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  width?: string;
}) {
  return (
    <label className="flex flex-col text-xs gap-0.5">
      <span className="text-neutral-600">{label}</span>
      <input
        type="number"
        className={`${width} text-sm`}
        value={Number.isNaN(value) ? "" : value}
        min={min}
        max={max}
        step={step}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </label>
  );
}

export function TextField({
  label,
  value,
  onChange,
  width = "w-56",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  width?: string;
}) {
  return (
    <label className="flex flex-col text-xs gap-0.5">
      <span className="text-neutral-600">{label}</span>
      <input
        className={`${width} text-sm`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;

export function HoursField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: WorkHours;
  onChange: (value: WorkHours) => void;
}) {
  const allDay = value.start === 0 && value.end === 24;
  return (
    <div className="flex flex-col text-xs gap-0.5">
      <span className="text-neutral-600">{label}</span>
      <div className="flex items-center gap-1 text-sm">
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={allDay}
            onChange={(event) => onChange(event.target.checked ? ALL_DAY : { start: 8, end: 20 })}
          />
          all day
        </label>
        {!allDay && (
          <>
            <select
              value={value.start}
              onChange={(event) => onChange({ ...value, start: Number(event.target.value) })}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
            to
            <select
              value={value.end}
              onChange={(event) => onChange({ ...value, end: Number(event.target.value) })}
            >
              {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t border-neutral-300 pt-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}
