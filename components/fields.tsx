"use client";

import { useT } from "@/lib/i18n/client";
import { ALL_DAY, type WorkHours } from "@/lib/plan";

/** The form controls the editor repeats. Their look comes from globals.css. */

const labelText = "text-[13px] font-medium text-ink-soft";

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  width = "w-24",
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
    <label className="flex flex-col gap-1">
      <span className={labelText}>{label}</span>
      <input
        type="number"
        className={width}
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
    <label className="flex flex-col gap-1">
      <span className={labelText}>{label}</span>
      <input className={width} value={value} onChange={(event) => onChange(event.target.value)} />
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
  const t = useT();
  const allDay = value.start === 0 && value.end === 24;
  return (
    <div className="flex flex-col gap-1">
      <span className={labelText}>{label}</span>
      <div className="flex h-9 items-center gap-2 text-sm">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={allDay}
            onChange={(event) => onChange(event.target.checked ? ALL_DAY : { start: 8, end: 20 })}
          />
          {t("All day")}
        </label>
        {!allDay && (
          <>
            <select
              aria-label={t("{label} from", { label })}
              value={value.start}
              onChange={(event) => onChange({ ...value, start: Number(event.target.value) })}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
            <span className="text-ink-soft">{t("to")}</span>
            <select
              aria-label={t("{label} until", { label })}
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
