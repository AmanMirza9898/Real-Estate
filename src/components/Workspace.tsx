"use client";

import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Armchair,
  CheckCircle2,
  ImagePlus,
  Loader2,
  TriangleAlert,
  X,
  Box,
  Columns2,
  Download,
  Footprints,
  Home,
  Layers,
  MapPin,
  Move,
  PlayCircle,
  Navigation,
  PaintRoller,
  PencilRuler,
  Scan,
  Sparkles,
  Upload,
} from "lucide-react";
import { useProjectStore } from "@/store/useProjectStore";
import { useEditorStore, type Layout } from "@/store/useEditorStore";
import { roomLayouts, roomViewpoint, areaSqFt } from "@/lib/rooms";
import { downloadJSON } from "@/lib/planIO";
import { importNakshaImage } from "@/lib/importNaksha";
import TouchControls from "./ui/TouchControls";
import EditorToolbar from "./editor/EditorToolbar";
import FloorPlanEditor from "./editor/FloorPlanEditor";
import { DoorPrompt, InteractToast, PaintPanel, TourBar } from "./viewer/InteractUI";
import { FurniturePanel, FurnitureSelectionBar } from "./viewer/FurnitureUI";
import { useInteractStore } from "@/store/useInteractStore";

const Viewer3D = dynamic(() => import("./viewer/Viewer3D"), { ssr: false });

function HeaderButton({
  onClick,
  icon,
  label,
  primary,
}: {
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  primary?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition ${
        primary ? "bg-orange-500 text-white shadow-sm hover:bg-orange-600" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
      }`}
    >
      {icon}
      <span className="hidden md:inline">{label}</span>
    </button>
  );
}

function Toggle({ onClick, active, icon, label }: { onClick: () => void; active: boolean; icon: React.ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      title={label}
      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium shadow-md ring-1 transition ${
        active ? "bg-slate-900 text-white ring-slate-900" : "bg-white/90 text-slate-700 ring-black/5 hover:bg-white"
      }`}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

const LAYOUTS: { id: Layout; label: string; icon: React.ReactNode }[] = [
  { id: "2d", label: "2D Editor", icon: <PencilRuler className="h-4 w-4" /> },
  { id: "split", label: "Split", icon: <Columns2 className="h-4 w-4" /> },
  { id: "3d", label: "3D View", icon: <Box className="h-4 w-4" /> },
];

export default function Workspace() {
  const plan = useProjectStore((s) => s.plan);
  const view = useProjectStore((s) => s.view);
  const { loadSample, setMode, toggleCeiling, toggleFurniture, jumpTo, importJSON, exportJSON, reframe } =
    useProjectStore.getState();
  const layout = useEditorStore((s) => s.layout);
  const setLayout = useEditorStore((s) => s.setLayout);
  const fileRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useEditorStore((s) => s.busy);
  const notice = useEditorStore((s) => s.notice);
  const setNotice = useEditorStore((s) => s.setNotice);
  const layouts = roomLayouts(plan);
  const isWalk = view.mode === "walk";
  const paintMode = useInteractStore((s) => s.paintMode);
  const setPaintMode = useInteractStore((s) => s.setPaintMode);
  const arrangeMode = useInteractStore((s) => s.arrangeMode);
  const setArrangeMode = useInteractStore((s) => s.setArrangeMode);
  const touring = useInteractStore((s) => s.tour.active);
  const realistic = useInteractStore((s) => s.quality === "realistic");
  const setQuality = useInteractStore((s) => s.setQuality);
  const startTour = useInteractStore((s) => s.startTour);
  const stopTour = useInteractStore((s) => s.stopTour);

  const onImport = async (file: File) => {
    try {
      if (file.type.startsWith("image/")) {
        throw new Error('this is an image. Use "Upload plan image" in the 2D editor to trace over a PNG/JPG.');
      }
      importJSON(await file.text());
      setError(null);
    } catch (e) {
      setError(`Could not import layout: ${(e as Error).message}`);
    }
  };

  const totalArea = layouts.filter((l) => l.room.type !== "balcony").reduce((a, l) => a + areaSqFt(l), 0);
  const showEditor = layout !== "3d";
  const showViewer = layout !== "2d";

  return (
    <div className="flex h-dvh flex-col">
      {/* Header */}
      <header className="flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 sm:gap-3 sm:px-4">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-orange-500 to-amber-400 text-white shadow">
            <Box className="h-5 w-5" />
          </div>
          <div className="hidden leading-tight sm:block">
            <div className="text-sm font-bold tracking-tight">
              Naksha<span className="text-orange-500">3D</span>
            </div>
            <div className="text-[10px] text-slate-500">2D plan → 3D walkthrough</div>
          </div>
        </div>
        <div className="mx-1 hidden h-6 w-px bg-slate-200 lg:block" />
        <div className="hidden min-w-0 flex-1 lg:block">
          <div className="truncate text-sm font-semibold">{plan.meta.title}</div>
          <div className="flex items-center gap-1 truncate text-xs text-slate-500">
            <MapPin className="h-3 w-3" /> {plan.meta.location || "—"} · {totalArea} sq ft carpet (approx.)
          </div>
        </div>

        {/* layout switcher */}
        <div className="flex rounded-lg bg-slate-100 p-0.5">
          {LAYOUTS.map((l) => (
            <button
              key={l.id}
              onClick={() => setLayout(l.id)}
              title={l.label}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                layout === l.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              {l.icon}
              <span className="hidden xl:inline">{l.label}</span>
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            onClick={() => imgRef.current?.click()}
            disabled={busy}
            title="Upload a floor plan image – walls, doors and rooms are detected automatically"
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-orange-500 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-600 disabled:opacity-70"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
            {busy ? "Reading…" : "Upload Naksha"}
          </button>
          <input
            ref={imgRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importNakshaImage(f);
              e.target.value = "";
            }}
          />
          <HeaderButton onClick={loadSample} icon={<Home className="h-4 w-4" />} label="Sample 2BHK" />
          <HeaderButton
            onClick={() =>
              downloadJSON(`${plan.meta.title.replace(/[^\w]+/g, "-").toLowerCase() || "layout"}.json`, exportJSON())
            }
            icon={<Download className="h-4 w-4" />}
            label="Export JSON"
          />
          <HeaderButton onClick={() => fileRef.current?.click()} icon={<Upload className="h-4 w-4" />} label="Import JSON" />
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onImport(f);
              e.target.value = "";
            }}
          />
        </div>
      </header>

      {notice && (
        <div
          className={`flex items-start gap-2 px-4 py-2 text-sm ${
            notice.kind === "success" ? "bg-emerald-50 text-emerald-800" : notice.kind === "warn" ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-700"
          }`}
        >
          {notice.kind === "success" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />}
          <span className="flex-1">{notice.text}</span>
          <button onClick={() => setNotice(null)} className="rounded p-0.5 hover:bg-black/5" title="Dismiss">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-3 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
          <button className="text-xs underline" onClick={() => setError(null)}>
            dismiss
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* 2D editor */}
        {showEditor && (
          <section className={`flex min-h-0 min-w-0 flex-1 flex-col border-slate-200 ${showViewer ? "border-b lg:border-b-0 lg:border-r" : ""}`}>
            <EditorToolbar />
            <div className="relative min-h-0 flex-1">
              <FloorPlanEditor />
            </div>
          </section>
        )}

        {/* 3D viewport */}
        {showViewer && (
          <main className="relative min-h-0 min-w-0 flex-1 bg-slate-200">
            <Viewer3D />

            <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col gap-2 p-2 sm:p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="pointer-events-auto flex rounded-xl bg-white/90 p-1 shadow-md ring-1 ring-black/5 backdrop-blur">
                  <button
                    onClick={() => setMode("dollhouse")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition sm:text-sm ${!isWalk ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
                  >
                    <Box className="h-4 w-4" /> Dollhouse
                  </button>
                  <button
                    onClick={() => setMode("walk")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition sm:text-sm ${isWalk ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
                  >
                    <Footprints className="h-4 w-4" /> Walkthrough
                  </button>
                  <button
                    onClick={() => (touring ? stopTour("Tour stopped") : startTour())}
                    disabled={layouts.length === 0}
                    title="Automatically walk through every room"
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-40 sm:text-sm ${
                      touring ? "bg-orange-500 text-white" : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <PlayCircle className="h-4 w-4" /> Auto Tour
                  </button>
                </div>
                <div className="pointer-events-auto flex gap-1.5">
                  <Toggle onClick={reframe} active={false} icon={<Scan className="h-4 w-4" />} label="Reset view" />
                  <Toggle
                    onClick={() => setQuality(realistic ? "fast" : "realistic")}
                    active={realistic}
                    icon={<Sparkles className="h-4 w-4" />}
                    label={realistic ? "Realistic" : "Fast"}
                  />
                  <Toggle onClick={toggleCeiling} active={view.showCeiling} icon={<Layers className="h-4 w-4" />} label="Ceiling" />
                  <Toggle onClick={toggleFurniture} active={view.showFurniture} icon={<Armchair className="h-4 w-4" />} label="Furniture" />
                  <Toggle onClick={() => setArrangeMode(!arrangeMode)} active={arrangeMode} icon={<Move className="h-4 w-4" />} label="Arrange" />
                  <Toggle onClick={() => setPaintMode(!paintMode)} active={paintMode} icon={<PaintRoller className="h-4 w-4" />} label="Paint" />
                </div>
              </div>

              {/* room quick-jump */}
              {layouts.length > 0 && (
                <div className="pointer-events-auto flex max-w-full gap-1.5 overflow-x-auto pb-1">
                  {layouts.map((l) => (
                    <button
                      key={l.room.id}
                      onClick={() => {
                        const v = roomViewpoint(l);
                        jumpTo(v.x, v.y, v.yaw);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow ring-1 ring-black/5 backdrop-blur transition hover:bg-orange-500 hover:text-white"
                      title={`Go to ${l.room.name}`}
                    >
                      <Navigation className="h-3 w-3" /> {l.room.name}
                    </button>
                  ))}
                </div>
              )}

              <PaintPanel />
              <FurniturePanel />
            </div>

            <div className="pointer-events-none absolute inset-x-0 bottom-40 flex justify-center px-2 sm:bottom-4">
              <FurnitureSelectionBar />
            </div>

            <div className="pointer-events-none absolute inset-x-0 top-28 flex justify-center">
              <InteractToast />
            </div>

            {touring && (
              <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-2">
                <TourBar />
              </div>
            )}

            {isWalk && !arrangeMode && !touring && (
              <div className="pointer-events-none absolute inset-x-0 bottom-40 flex justify-center px-2 sm:bottom-4">
                <DoorPrompt />
              </div>
            )}

            {isWalk && !touring && (
              <>
                <div className="pointer-events-none absolute bottom-3 left-3">
                  <TouchControls />
                </div>
                <div className="pointer-events-none absolute bottom-3 right-3 hidden rounded-lg bg-slate-900/60 px-3 py-2 text-[11px] leading-relaxed text-white backdrop-blur md:block">
                  <b>W A S D</b> move · <b>← →</b> turn · <b>Shift</b> run
                  <br />
                  Drag to look around · <b>F</b> open/close door · <b>L</b> lock
                </div>
              </>
            )}
            {!isWalk && plan.walls.length > 0 && (
              <div className="pointer-events-none absolute bottom-3 right-3 hidden rounded-lg bg-slate-900/60 px-3 py-2 text-[11px] text-white backdrop-blur sm:block">
                Drag to rotate · Scroll to zoom · Right-drag to pan · Click a label to walk in
                <br />
                Click a door to open/close · <b>Shift+click</b> to lock/unlock
              </div>
            )}
          </main>
        )}
      </div>
    </div>
  );
}
