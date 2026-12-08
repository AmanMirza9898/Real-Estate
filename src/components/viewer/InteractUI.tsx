"use client";

import { useEffect, useState } from "react";
import { DoorClosed, DoorOpen, Eraser, Lock, LockOpen, Paintbrush, Pause, Play, Square, Undo2, X } from "lucide-react";
import { useProjectStore } from "@/store/useProjectStore";
import { TOUR_SPEEDS, doorLabel, isDoorOpen, toggleDoor, toggleLock, useInteractStore } from "@/store/useInteractStore";

/** Popular Indian interior wall shades (generic names). */
const SWATCHES: { name: string; hex: string }[] = [
  { name: "Ivory", hex: "#f3ead8" },
  { name: "Cream", hex: "#efe0bf" },
  { name: "Beige", hex: "#dcc7a5" },
  { name: "Peach", hex: "#f2c9a8" },
  { name: "Terracotta", hex: "#c8714e" },
  { name: "Mustard", hex: "#d9a53f" },
  { name: "Sage", hex: "#b5c4a5" },
  { name: "Olive", hex: "#7f8a55" },
  { name: "Mint", hex: "#cfe5d6" },
  { name: "Teal", hex: "#2f7d7a" },
  { name: "Sky", hex: "#c8dbe6" },
  { name: "Navy", hex: "#2c3e5c" },
  { name: "Lavender", hex: "#d6cbe3" },
  { name: "Blush", hex: "#ecc6c6" },
  { name: "Grey", hex: "#b9bbbd" },
  { name: "Charcoal", hex: "#45484d" },
];

export function PaintPanel() {
  const paintMode = useInteractStore((s) => s.paintMode);
  const color = useInteractStore((s) => s.paintColor);
  const scope = useInteractStore((s) => s.paintScope);
  const canUndo = useProjectStore((s) => s.past.length > 0);
  const { setPaintMode, setPaintColor, setPaintScope } = useInteractStore.getState();
  if (!paintMode) return null;

  const current = SWATCHES.find((s) => s.hex === color);
  return (
    <div className="pointer-events-auto w-56 rounded-xl bg-white/95 p-3 text-slate-800 shadow-lg ring-1 ring-black/5 backdrop-blur">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-sm font-semibold">
          <Paintbrush className="h-4 w-4 text-orange-500" /> Paint walls
        </div>
        <button onClick={() => setPaintMode(false)} className="rounded p-0.5 text-slate-500 hover:bg-slate-100" title="Close paint">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mb-2 flex rounded-lg bg-slate-100 p-0.5 text-xs font-medium">
        {(
          [
            { id: "wall", label: "One wall" },
            { id: "room", label: "Whole room" },
          ] as const
        ).map((o) => (
          <button
            key={o.id}
            onClick={() => setPaintScope(o.id)}
            className={`flex-1 rounded-md px-2 py-1 transition ${scope === o.id ? "bg-white shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
          >
            {o.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-8 gap-1">
        {SWATCHES.map((s) => (
          <button
            key={s.hex}
            onClick={() => setPaintColor(s.hex)}
            title={s.name}
            style={{ background: s.hex }}
            className={`h-6 w-6 rounded-md ring-1 ring-black/10 transition hover:scale-110 ${color === s.hex ? "outline-2 outline-offset-1 outline-orange-500" : ""}`}
          />
        ))}
      </div>

      <div className="mt-2 flex items-center gap-1.5">
        <label className="flex flex-1 cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-xs ring-1 ring-slate-200 hover:bg-slate-50" title="Pick any colour">
          <input
            type="color"
            value={color ?? "#f4f0e8"}
            onChange={(e) => setPaintColor(e.target.value)}
            className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
          />
          <span className="truncate">{color === null ? "Eraser" : (current?.name ?? color)}</span>
        </label>
        <button
          onClick={() => setPaintColor(null)}
          title="Eraser – back to plain plaster"
          className={`rounded-md p-1.5 ring-1 transition ${color === null ? "bg-slate-900 text-white ring-slate-900" : "ring-slate-200 hover:bg-slate-50"}`}
        >
          <Eraser className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => useProjectStore.getState().undo()}
          disabled={!canUndo}
          title="Undo"
          className="rounded-md p-1.5 ring-1 ring-slate-200 transition hover:bg-slate-50 disabled:opacity-40"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <p className="mt-2 text-[11px] leading-snug text-slate-500">
        Hover a wall to preview, click to paint.{" "}
        {scope === "room" ? "Every wall of that room gets the colour." : "Each side of a wall is painted separately."}
      </p>
    </div>
  );
}

/** "Main door · Closed  [Open F] [Lock L]" prompt while standing at a door in the walkthrough. */
export function DoorPrompt() {
  const focus = useInteractStore((s) => s.focusDoor);
  const doorOpen = useInteractStore((s) => s.doorOpen);
  const door = useProjectStore((s) => (focus ? s.plan.doors.find((d) => d.id === focus) : undefined));
  if (!door) return null;
  const open = isDoorOpen(door, doorOpen);
  const btn =
    "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition active:scale-95 sm:text-sm";
  return (
    <div className="pointer-events-auto flex items-center gap-2 rounded-2xl bg-slate-900/75 p-1.5 pl-3 text-white shadow-lg ring-1 ring-white/10 backdrop-blur">
      <div className="mr-1 text-xs leading-tight">
        <div className="font-semibold">{doorLabel(door)}</div>
        <div className={door.locked ? "text-red-300" : open ? "text-emerald-300" : "text-slate-300"}>
          {door.locked ? "Locked" : open ? "Open" : "Closed"}
        </div>
      </div>
      <button
        onClick={() => toggleDoor(door.id)}
        disabled={door.locked}
        className={`${btn} bg-white text-slate-900 hover:bg-orange-100 disabled:opacity-40`}
      >
        {open ? <DoorClosed className="h-4 w-4" /> : <DoorOpen className="h-4 w-4" />}
        {open ? "Close" : "Open"}
        <kbd className="hidden rounded bg-slate-200 px-1 text-[10px] md:inline">F</kbd>
      </button>
      <button
        onClick={() => toggleLock(door.id)}
        className={`${btn} ${door.locked ? "bg-emerald-500 hover:bg-emerald-600" : "bg-red-500 hover:bg-red-600"}`}
      >
        {door.locked ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
        {door.locked ? "Unlock" : "Lock"}
        <kbd className="hidden rounded bg-white/25 px-1 text-[10px] md:inline">L</kbd>
      </button>
    </div>
  );
}

export function InteractToast() {
  const toast = useInteractStore((s) => s.toast);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!toast) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), Math.max(1800, toast.text.length * 55));
    return () => clearTimeout(t);
  }, [toast]);
  if (!toast) return null;
  return (
    <div
      className={`pointer-events-none rounded-full bg-slate-900/80 px-4 py-2 text-sm font-medium text-white shadow-lg backdrop-blur transition-opacity duration-300 ${visible ? "opacity-100" : "opacity-0"}`}
    >
      {toast.text}
    </div>
  );
}

/** Controls shown while the auto tour runs: current room, pause/resume, speed, stop. */
export function TourBar() {
  const tour = useInteractStore((s) => s.tour);
  const { toggleTourPause, setTourSpeed, stopTour } = useInteractStore.getState();
  if (!tour.active) return null;
  return (
    <div className="pointer-events-auto flex flex-col items-center gap-2 rounded-2xl bg-slate-900/80 px-3 py-2 text-white shadow-lg ring-1 ring-white/10 backdrop-blur sm:flex-row">
      <div className="min-w-0 text-center text-xs leading-tight sm:text-left">
        <div className="text-[10px] uppercase tracking-wide text-orange-300">Auto tour {tour.total ? `· ${tour.index}/${tour.total}` : ""}</div>
        <div className="max-w-[12rem] truncate text-sm font-semibold">{tour.room || "Starting…"}</div>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          onClick={toggleTourPause}
          className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 transition hover:bg-orange-100 active:scale-95"
        >
          {tour.paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          {tour.paused ? "Resume" : "Pause"}
        </button>
        <div className="flex rounded-lg bg-white/10 p-0.5" title="Tour speed">
          {TOUR_SPEEDS.map((sp) => (
            <button
              key={sp}
              onClick={() => setTourSpeed(sp)}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                tour.speed === sp ? "bg-orange-500 text-white" : "text-white/80 hover:bg-white/15"
              }`}
            >
              {sp}×
            </button>
          ))}
        </div>
        <button
          onClick={() => stopTour("Tour stopped")}
          className="inline-flex items-center gap-1 rounded-lg bg-red-500 px-2.5 py-1.5 text-xs font-semibold transition hover:bg-red-600 active:scale-95"
          title="Stop tour"
        >
          <Square className="h-3.5 w-3.5" /> Stop
        </button>
      </div>
    </div>
  );
}
