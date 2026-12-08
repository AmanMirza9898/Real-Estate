"use client";

import { useEffect, useState } from "react";

/** Number input that commits on blur / Enter (so typing doesn't spam undo history). */
export function NumberField({
  label,
  value,
  onCommit,
  min = 0.1,
  max = 200,
  step = 0.25,
  suffix = "ft",
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
}) {
  const [text, setText] = useState(String(round(value)));
  useEffect(() => setText(String(round(value))), [value]);
  const commit = () => {
    const v = parseFloat(text);
    if (Number.isFinite(v) && v >= min && v <= max) {
      if (Math.abs(v - value) > 1e-6) onCommit(v);
    } else setText(String(round(value)));
  };
  return (
    <label className="flex items-center justify-between gap-2 text-xs text-slate-600">
      <span>{label}</span>
      <span className="flex items-center gap-1">
        <input
          type="number"
          inputMode="decimal"
          value={text}
          step={step}
          min={min}
          max={max}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
          className="w-20 rounded-md border border-slate-200 px-2 py-1 text-right text-xs text-slate-800 focus:border-orange-400 focus:outline-none"
        />
        <span className="w-4 text-[10px] text-slate-400">{suffix}</span>
      </span>
    </label>
  );
}

function round(v: number) {
  return Math.round(v * 100) / 100;
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs text-slate-600">
      <span>{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="w-32 rounded-md border border-slate-200 bg-white px-1.5 py-1 text-xs text-slate-800 focus:border-orange-400 focus:outline-none"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
