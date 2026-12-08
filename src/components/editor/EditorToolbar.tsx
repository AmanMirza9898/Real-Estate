"use client";

import { useRef } from "react";
import {
  AppWindow,
  DoorOpen,
  Eye,
  EyeOff,
  FilePlus2,
  Grid3x3,
  ImagePlus,
  Loader2,
  Move,
  MousePointer2,
  Redo2,
  Ruler,
  Spline,
  SquareDashedMousePointer,
  Tag,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { ROOM_TYPE_LABELS, type RoomType } from "@/types/plan";
import { useProjectStore } from "@/store/useProjectStore";
import { useEditorStore, type Tool } from "@/store/useEditorStore";
import { useBackgroundStore } from "@/store/useBackgroundStore";
import { importNakshaImage } from "@/lib/importNaksha";

const TOOLS: { id: Tool; label: string; icon: React.ReactNode }[] = [
  { id: "select", label: "Select", icon: <MousePointer2 className="h-4 w-4" /> },
  { id: "wall", label: "Wall", icon: <Spline className="h-4 w-4" /> },
  { id: "door", label: "Door", icon: <DoorOpen className="h-4 w-4" /> },
  { id: "window", label: "Window", icon: <AppWindow className="h-4 w-4" /> },
  { id: "room", label: "Room", icon: <Tag className="h-4 w-4" /> },
  { id: "delete", label: "Delete", icon: <Trash2 className="h-4 w-4" /> },
];

const ROOM_TYPES = Object.keys(ROOM_TYPE_LABELS) as RoomType[];

function IconBtn({
  onClick,
  title,
  active,
  disabled,
  children,
  className = "",
}: {
  onClick: () => void;
  title: string;
  active?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      disabled={disabled}
      className={`inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition disabled:opacity-35 ${
        active ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"
      } ${className}`}
    >
      {children}
    </button>
  );
}

export default function EditorToolbar() {
  const tool = useEditorStore((s) => s.tool);
  const roomType = useEditorStore((s) => s.roomType);
  const gridOn = useEditorStore((s) => s.gridOn);
  const ortho = useEditorStore((s) => s.ortho);
  const { setTool, setRoomType, toggleGrid, toggleOrtho } = useEditorStore.getState();

  const canUndo = useProjectStore((s) => s.past.length > 0);
  const canRedo = useProjectStore((s) => s.future.length > 0);
  const { undo, redo, clearPlan } = useProjectStore.getState();

  const bg = useBackgroundStore((s) => s.bg);
  const { setBackground, patch } = useBackgroundStore.getState();

  const fileRef = useRef<HTMLInputElement>(null);
  const busy = useEditorStore((s) => s.busy);

  return (
    <div className="border-b border-slate-200 bg-white">
      {/* Tools */}
      <div className="flex items-center gap-0.5 overflow-x-auto px-2 py-1.5">
        {TOOLS.map((t) => (
          <IconBtn key={t.id} onClick={() => setTool(t.id)} title={t.label} active={tool === t.id}>
            {t.icon}
            <span className="hidden xl:inline">{t.label}</span>
          </IconBtn>
        ))}
        {tool === "room" && (
          <select
            value={roomType}
            onChange={(e) => setRoomType(e.target.value as RoomType)}
            className="ml-1 rounded-md border border-orange-300 bg-orange-50 px-1.5 py-1 text-xs font-medium text-orange-800 focus:outline-none"
          >
            {ROOM_TYPES.map((t) => (
              <option key={t} value={t}>
                {ROOM_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        )}
        <div className="mx-1 h-5 w-px shrink-0 bg-slate-200" />
        <IconBtn onClick={undo} title="Undo (Ctrl+Z)" disabled={!canUndo}>
          <Undo2 className="h-4 w-4" />
        </IconBtn>
        <IconBtn onClick={redo} title="Redo (Ctrl+Y)" disabled={!canRedo}>
          <Redo2 className="h-4 w-4" />
        </IconBtn>
        <div className="mx-1 h-5 w-px shrink-0 bg-slate-200" />
        <IconBtn onClick={toggleGrid} title="Snap to 6-inch grid" active={gridOn}>
          <Grid3x3 className="h-4 w-4" />
          <span className="hidden 2xl:inline">Grid</span>
        </IconBtn>
        <IconBtn onClick={toggleOrtho} title="Lock walls to 90° (hold Shift to draw freely)" active={ortho}>
          <SquareDashedMousePointer className="h-4 w-4" />
          <span className="hidden 2xl:inline">90°</span>
        </IconBtn>
        <IconBtn
          onClick={() => window.confirm("Clear all walls, doors, windows and labels? (You can Undo)") && clearPlan()}
          title="New blank plan"
          className="ml-auto"
        >
          <FilePlus2 className="h-4 w-4" />
          <span className="hidden xl:inline">New</span>
        </IconBtn>
      </div>

      {/* Reference image */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-slate-100 bg-slate-50/70 px-2 py-1.5">
        <button
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-md bg-orange-500 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-orange-600 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
          {busy ? "Reading naksha…" : bg ? "Upload another naksha" : "Upload naksha → auto 3D"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importNakshaImage(f);
            e.target.value = "";
          }}
        />
        {bg && (
          <>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-600" title="Image opacity">
              Opacity
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={bg.opacity}
                onChange={(e) => patch({ opacity: parseFloat(e.target.value) })}
                className="w-20 accent-orange-500"
              />
            </label>
            <IconBtn onClick={() => setTool("calibrate")} title="Set scale from a known wall length" active={tool === "calibrate"}>
              <Ruler className="h-3.5 w-3.5" />
              Scale
              {!bg.calibrated && <span className="ml-0.5 rounded bg-pink-100 px-1 text-[9px] font-bold text-pink-700">SET ME</span>}
            </IconBtn>
            <IconBtn onClick={() => setTool("moveImage")} title="Drag the image into position" active={tool === "moveImage"}>
              <Move className="h-3.5 w-3.5" /> Move
            </IconBtn>
            <IconBtn onClick={() => patch({ visible: !bg.visible })} title={bg.visible ? "Hide image" : "Show image"}>
              {bg.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            </IconBtn>
            <IconBtn
              onClick={() => {
                if (window.confirm("Remove the reference image? Your drawn walls stay.")) {
                  setBackground(null);
                  if (tool === "calibrate" || tool === "moveImage") setTool("select");
                }
              }}
              title="Remove image"
            >
              <X className="h-3.5 w-3.5" />
            </IconBtn>
          </>
        )}
      </div>
    </div>
  );
}
