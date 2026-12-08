"use client";

import { useEffect, useState } from "react";
import { FlipHorizontal2, RefreshCw, RotateCw, Trash2, X } from "lucide-react";
import { ROOM_TYPE_LABELS, type DoorType, type RoomType, type WallSide } from "@/types/plan";
import { useProjectStore } from "@/store/useProjectStore";
import { useEditorStore } from "@/store/useEditorStore";
import { wallLength } from "@/lib/geometry";
import {
  deleteElement,
  openingFits,
  rotateDoor,
  setWallLength,
  updateDoor,
  updateRoom,
  updateWall,
  updateWindow,
} from "@/lib/planOps";
import { NumberField, SelectField } from "./fields";

const ROOM_OPTIONS = (Object.keys(ROOM_TYPE_LABELS) as RoomType[]).map((t) => ({ value: t, label: ROOM_TYPE_LABELS[t] }));

function RoomNameInput({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text.trim() && text !== value && onCommit(text.trim())}
      onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
      className="w-full rounded-md border border-slate-200 px-2 py-1 text-sm text-slate-800 focus:border-orange-400 focus:outline-none"
    />
  );
}

export default function PropertiesPanel() {
  const plan = useProjectStore((s) => s.plan);
  const commit = useProjectStore((s) => s.commit);
  const selection = useEditorStore((s) => s.selection);
  const select = useEditorStore((s) => s.select);
  if (!selection) return null;

  let title = "";
  let body: React.ReactNode = null;

  if (selection.kind === "wall") {
    const w = plan.walls.find((x) => x.id === selection.id);
    if (!w) return null;
    title = "Wall";
    body = (
      <>
        <NumberField label="Length" value={wallLength(w)} min={0.5} onCommit={(v) => commit((p) => setWallLength(p, w.id, v))} />
        <NumberField label="Thickness" value={w.thickness} min={0.25} max={2} step={0.25} onCommit={(v) => commit((p) => updateWall(p, w.id, { thickness: v }))} />
        <NumberField label="Height" value={w.height} min={1} max={30} step={0.5} onCommit={(v) => commit((p) => updateWall(p, w.id, { height: v }))} />
        <div className="flex gap-1 pt-1">
          {[
            { l: "6″ inner", t: 0.5 },
            { l: "9″ outer", t: 0.75 },
          ].map((o) => (
            <button key={o.l} onClick={() => commit((p) => updateWall(p, w.id, { thickness: o.t }))} className={`flex-1 rounded-md px-1 py-1 text-[10px] ring-1 ${w.thickness === o.t ? "bg-slate-900 text-white ring-slate-900" : "ring-slate-200 hover:bg-slate-50"}`}>
              {o.l}
            </button>
          ))}
          <button onClick={() => commit((p) => updateWall(p, w.id, { height: w.height < 7 ? plan.settings.wallHeight : 3.5 }))} className="flex-1 rounded-md px-1 py-1 text-[10px] ring-1 ring-slate-200 hover:bg-slate-50" title="Toggle between a full wall and a balcony parapet">
            {w.height < 7 ? "Full wall" : "Parapet"}
          </button>
        </div>
      </>
    );
  } else if (selection.kind === "door") {
    const d = plan.doors.find((x) => x.id === selection.id);
    if (!d) return null;
    title = "Door";
    body = (
      <>
        <SelectField<DoorType>
          label="Type"
          value={d.type}
          options={[
            { value: "hinged", label: "Room door" },
            { value: "main", label: "Main door" },
            { value: "sliding", label: "Sliding glass" },
          ]}
          onChange={(type) => commit((p) => updateDoor(p, d.id, { type, width: type === "sliding" && d.width < 5 ? 6 : d.width }))}
        />
        <NumberField label="Width" value={d.width} min={1.5} max={12} onCommit={(v) => openingFits(plan, d.wallId, d.offset, v, d.id) && commit((p) => updateDoor(p, d.id, { width: v }))} />
        <NumberField label="Height" value={d.height} min={5} max={10} onCommit={(v) => commit((p) => updateDoor(p, d.id, { height: v }))} />
        {d.type !== "sliding" && (
          <button
            onClick={() => commit((p) => rotateDoor(p, d.id))}
            className="flex w-full items-center justify-center gap-1.5 rounded-md bg-slate-900 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
            title="Rotate door (R)"
          >
            <RotateCw className="h-3.5 w-3.5" /> Rotate door <kbd className="rounded bg-white/20 px-1 text-[10px]">R</kbd>
          </button>
        )}
        {d.type !== "sliding" && (
          <div className="flex gap-1 pt-1">
            <button onClick={() => commit((p) => updateDoor(p, d.id, { hinge: d.hinge === "start" ? "end" : "start" }))} className="flex flex-1 items-center justify-center gap-1 rounded-md py-1 text-[11px] ring-1 ring-slate-200 hover:bg-slate-50">
              <FlipHorizontal2 className="h-3 w-3" /> Flip hinge
            </button>
            <button onClick={() => commit((p) => updateDoor(p, d.id, { swing: d.swing === "left" ? "right" : "left" }))} className="flex flex-1 items-center justify-center gap-1 rounded-md py-1 text-[11px] ring-1 ring-slate-200 hover:bg-slate-50">
              <RefreshCw className="h-3 w-3" /> Flip side
            </button>
          </div>
        )}
      </>
    );
  } else if (selection.kind === "window") {
    const w = plan.windows.find((x) => x.id === selection.id);
    if (!w) return null;
    title = "Window";
    body = (
      <>
        <NumberField label="Width" value={w.width} min={1} max={15} onCommit={(v) => openingFits(plan, w.wallId, w.offset, v, w.id) && commit((p) => updateWindow(p, w.id, { width: v }))} />
        <NumberField label="Height" value={w.height} min={0.5} max={9} onCommit={(v) => commit((p) => updateWindow(p, w.id, { height: v }))} />
        <NumberField label="Sill height" value={w.sillHeight} min={0} max={8} onCommit={(v) => commit((p) => updateWindow(p, w.id, { sillHeight: v }))} />
        <button onClick={() => commit((p) => updateWindow(p, w.id, { sillHeight: 6, height: 1.75, width: Math.min(w.width, 2) }))} className="w-full rounded-md py-1 text-[11px] ring-1 ring-slate-200 hover:bg-slate-50">
          Make bathroom ventilator
        </button>
      </>
    );
  } else {
    const r = plan.rooms.find((x) => x.id === selection.id);
    if (!r) return null;
    title = "Room label";
    body = (
      <>
        <RoomNameInput value={r.name} onCommit={(name) => commit((p) => updateRoom(p, r.id, { name }))} />
        <SelectField<RoomType> label="Type" value={r.type} options={ROOM_OPTIONS} onChange={(type) => commit((p) => updateRoom(p, r.id, { type }))} />
        <SelectField<WallSide | "auto">
          label="Furniture wall"
          value={r.furnitureWall ?? "auto"}
          options={[
            { value: "auto", label: "Auto" },
            { value: "top", label: "Top" },
            { value: "bottom", label: "Bottom" },
            { value: "left", label: "Left" },
            { value: "right", label: "Right" },
          ]}
          onChange={(v) => commit((p) => updateRoom(p, r.id, { furnitureWall: v === "auto" ? undefined : v }))}
        />
        <p className="text-[10px] leading-snug text-slate-400">The room&apos;s size is detected from the walls around the label. Keep the label inside the room.</p>
      </>
    );
  }

  return (
    <div className="absolute right-2 top-2 w-60 rounded-xl bg-white/95 p-3 shadow-lg ring-1 ring-slate-200 backdrop-blur">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</span>
        <button onClick={() => select(null)} className="rounded p-0.5 text-slate-400 hover:bg-slate-100" title="Close">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="space-y-1.5">{body}</div>
      <button
        onClick={() => {
          commit((p) => deleteElement(p, selection));
          select(null);
        }}
        className="mt-2.5 flex w-full items-center justify-center gap-1 rounded-md bg-red-50 py-1.5 text-xs font-medium text-red-600 hover:bg-red-100"
      >
        <Trash2 className="h-3.5 w-3.5" /> Delete
      </button>
    </div>
  );
}
