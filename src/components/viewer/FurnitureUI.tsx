"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Copy, MapPin, Move, Plus, RotateCcw, RotateCw, Trash2, Undo2, X, RefreshCcw } from "lucide-react";
import type { FurnitureKind, RoomType } from "@/types/plan";
import { CATALOG, FURNITURE_KINDS, effectiveFurniture, type FurnitureCategory } from "@/lib/furniture";
import { useProjectStore } from "@/store/useProjectStore";
import {
  addFurniture,
  addFurnitureToRoom,
  deleteFurniture,
  duplicateFurniture,
  resetFurniture,
  rotateFurniture,
  useInteractStore,
} from "@/store/useInteractStore";

const CATEGORIES: FurnitureCategory[] = ["Living", "Bedroom", "Dining", "Kitchen", "Bathroom", "Decor & more"];
const DEG = Math.PI / 180;

/** Room types where each category normally goes (shown first as "Suggested"). */
const SUGGESTED: Record<FurnitureCategory, RoomType[]> = {
  Living: ["living", "dining"],
  Bedroom: ["bedroom"],
  Dining: ["dining", "living"],
  Kitchen: ["kitchen"],
  Bathroom: ["bathroom", "utility"],
  "Decor & more": [],
};

/** Step 2 of adding: "Which room should it go in?" */
function RoomPicker({ kind, onDone }: { kind: FurnitureKind; onDone: () => void }) {
  const rooms = useProjectStore((s) => s.plan.rooms);
  const entry = CATALOG[kind];
  const suggested = SUGGESTED[entry.category];
  const sorted = [...rooms].sort(
    (a, b) => Number(suggested.includes(b.type)) - Number(suggested.includes(a.type)),
  );
  return (
    <div>
      <button onClick={onDone} className="mb-2 inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-3 w-3" /> Back
      </button>
      <div className="mb-2 text-xs">
        Which room should the <b>{entry.label}</b> go in?
      </div>
      {sorted.length === 0 ? (
        <button
          onClick={() => {
            addFurniture(kind);
            onDone();
          }}
          className="w-full rounded-lg bg-orange-500 px-2 py-1.5 text-xs font-semibold text-white hover:bg-orange-600"
        >
          No rooms labelled – add at view centre
        </button>
      ) : (
        <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto">
          {sorted.map((r) => (
            <button
              key={r.id}
              onClick={() => {
                if (addFurnitureToRoom(kind, r.id)) onDone(); // stays open if that room is full
              }}
              className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-1.5 text-left text-xs font-medium ring-1 ring-slate-200 transition hover:bg-orange-50 hover:ring-orange-300"
            >
              <MapPin className="h-3.5 w-3.5 shrink-0 text-orange-500" />
              <span className="flex-1">{r.name}</span>
              {suggested.includes(r.type) && (
                <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">Suggested</span>
              )}
            </button>
          ))}
        </div>
      )}
      <p className="mt-2 text-[11px] leading-snug text-slate-500">It is placed in a free spot – against a wall, clear of doors and other furniture.</p>
    </div>
  );
}

/** Catalog of furniture to add, shown while arrange mode is on. */
export function FurniturePanel() {
  const arrange = useInteractStore((s) => s.arrangeMode);
  const setArrange = useInteractStore((s) => s.setArrangeMode);
  const canUndo = useProjectStore((s) => s.past.length > 0);
  const customised = useProjectStore((s) => !!s.plan.furniture);
  const [cat, setCat] = useState<FurnitureCategory>("Living");
  const [pending, setPending] = useState<FurnitureKind | null>(null);
  const kinds = useMemo(
    () => FURNITURE_KINDS.filter((k) => !CATALOG[k].hidden && CATALOG[k].category === cat),
    [cat],
  );
  if (!arrange) return null;

  return (
    <div className="pointer-events-auto w-64 rounded-xl bg-white/95 p-3 text-slate-800 shadow-lg ring-1 ring-black/5 backdrop-blur">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-sm font-semibold">
          <Move className="h-4 w-4 text-orange-500" /> Arrange furniture
        </div>
        <button onClick={() => setArrange(false)} className="rounded p-0.5 text-slate-500 hover:bg-slate-100" title="Done">
          <X className="h-4 w-4" />
        </button>
      </div>

      {pending ? (
        <RoomPicker kind={pending} onDone={() => setPending(null)} />
      ) : (
      <>
      <p className="mb-2 text-[11px] leading-snug text-slate-500">
        Pick a piece to add, then choose the room. Drag any piece to move it.
      </p>

      <div className="mb-2 flex flex-wrap gap-1">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            onClick={() => setCat(c)}
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium transition ${
              cat === c ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="grid max-h-48 grid-cols-2 gap-1 overflow-y-auto">
        {kinds.map((k: FurnitureKind) => (
          <button
            key={k}
            onClick={() => setPending(k)}
            className="flex items-center gap-1 rounded-lg bg-slate-50 px-2 py-1.5 text-left text-[11px] font-medium ring-1 ring-slate-200 transition hover:bg-orange-50 hover:ring-orange-300"
            title={`Add ${CATALOG[k].label}`}
          >
            <Plus className="h-3 w-3 shrink-0 text-orange-500" />
            <span className="leading-tight">{CATALOG[k].label}</span>
          </button>
        ))}
      </div>

      <div className="mt-2 flex gap-1.5">
        <button
          onClick={() => useProjectStore.getState().undo()}
          disabled={!canUndo}
          className="inline-flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-xs ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-40"
        >
          <Undo2 className="h-3.5 w-3.5" /> Undo
        </button>
        <button
          onClick={resetFurniture}
          disabled={!customised}
          title="Discard changes and go back to the automatic furniture"
          className="inline-flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-xs ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-40"
        >
          <RefreshCcw className="h-3.5 w-3.5" /> Reset all
        </button>
      </div>
      </>
      )}
    </div>
  );
}

/** Toolbar for the selected piece + keyboard shortcuts (R / Shift+R rotate, Delete, Ctrl+D, Esc). */
export function FurnitureSelectionBar() {
  const arrange = useInteractStore((s) => s.arrangeMode);
  const selected = useInteractStore((s) => s.selectedFurniture);
  const select = useInteractStore((s) => s.selectFurniture);
  // Select the (stable) plan, then derive: effectiveFurniture builds new objects every call.
  const plan = useProjectStore((s) => s.plan);
  const item = useMemo(
    () => (selected ? effectiveFurniture(plan).find((f) => f.id === selected) : undefined),
    [plan, selected],
  );

  useEffect(() => {
    if (!arrange || !selected) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      let handled = true;
      if (e.code === "KeyR") rotateFurniture(selected, (e.shiftKey ? -90 : 90) * DEG);
      else if (e.code === "Delete" || e.code === "Backspace") deleteFurniture(selected);
      else if (e.code === "KeyD" && (e.ctrlKey || e.metaKey)) duplicateFurniture(selected);
      else if (e.code === "Escape") select(null);
      else handled = false;
      if (handled) {
        // Keep the 2D editor from also acting on the same key.
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [arrange, selected, select]);

  if (!arrange || !item) return null;
  const btn = "inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-semibold transition active:scale-95";
  return (
    <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-2xl bg-slate-900/80 p-1.5 pl-3 text-white shadow-lg ring-1 ring-white/10 backdrop-blur">
      <span className="mr-1 text-xs font-semibold">{CATALOG[item.kind].label}</span>
      <button onClick={() => rotateFurniture(item.id, -90 * DEG)} className={`${btn} bg-white/15 hover:bg-white/25`} title="Rotate 90° left (Shift+R)">
        <RotateCcw className="h-4 w-4" /> 90°
      </button>
      <button onClick={() => rotateFurniture(item.id, -15 * DEG)} className={`${btn} bg-white/15 hover:bg-white/25`} title="Rotate 15° left">
        <RotateCcw className="h-3.5 w-3.5" /> 15°
      </button>
      <button onClick={() => rotateFurniture(item.id, 15 * DEG)} className={`${btn} bg-white/15 hover:bg-white/25`} title="Rotate 15° right">
        15° <RotateCw className="h-3.5 w-3.5" />
      </button>
      <button onClick={() => rotateFurniture(item.id, 90 * DEG)} className={`${btn} bg-white/15 hover:bg-white/25`} title="Rotate 90° right (R)">
        90° <RotateCw className="h-4 w-4" />
      </button>
      <button onClick={() => duplicateFurniture(item.id)} className={`${btn} bg-white/15 hover:bg-white/25`} title="Duplicate (Ctrl+D)">
        <Copy className="h-4 w-4" />
      </button>
      <button onClick={() => deleteFurniture(item.id)} className={`${btn} bg-red-500 hover:bg-red-600`} title="Delete (Del)">
        <Trash2 className="h-4 w-4" />
      </button>
      <button onClick={() => select(null)} className={`${btn} hover:bg-white/15`} title="Deselect (Esc)">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
