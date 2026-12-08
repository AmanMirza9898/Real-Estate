"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Door, FloorPlan, Point, Wall, WindowEl } from "@/types/plan";
import { ROOM_TYPE_LABELS } from "@/types/plan";
import { useProjectStore } from "@/store/useProjectStore";
import { useEditorStore } from "@/store/useEditorStore";
import { useBackgroundStore } from "@/store/useBackgroundStore";
import { formatFeet, planBounds, pointOnWall, wallDir, wallLeftNormal, wallLength } from "@/lib/geometry";
import {
  addDoor,
  addRoom,
  addWall,
  addWindow,
  deleteElement,
  elementExists,
  moveVertex,
  NEW_DOOR,
  rotateDoor,
  NEW_WINDOW,
  openingFits,
  samePoint,
  translateWall,
  updateDoor,
  updateRoom,
  updateWindow,
  type SelKind,
  type Selection,
} from "@/lib/planOps";
import { nearestWall, snapPoint, snapToGrid, type SnapResult } from "@/lib/snapping";
import { areaSqFt, roomLayouts } from "@/lib/rooms";
import { player } from "@/lib/runtime";
import PropertiesPanel from "./PropertiesPanel";
import CalibrationDialog from "./CalibrationDialog";

const GRID = 0.5; // ft snapping step
const BG_COLOR = "#f8fafc";

interface View {
  x: number;
  y: number;
  /** Visible width in ft. */
  w: number;
}

type Drag =
  | { type: "pan"; client: Point; view: View }
  | { type: "vertex"; from: Point; anchor: Point | null; startPlan: FloorPlan; begun: boolean }
  | { type: "wall"; id: string; start: Point; startPlan: FloorPlan; begun: boolean }
  | { type: "room"; id: string; grab: Point; startPlan: FloorPlan; begun: boolean }
  | { type: "opening"; kind: "door" | "window"; id: string; startPlan: FloorPlan; begun: boolean }
  | { type: "image"; start: Point; origin: Point };

interface Hover extends Point {
  shift: boolean;
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Where a new/moved opening would go on a wall, or null if it doesn't fit. */
function openingSlot(plan: FloorPlan, wall: Wall, along: number, width: number, ignoreId?: string) {
  const len = wallLength(wall);
  const half = width / 2 + 0.1;
  if (len < width + 0.2) return null;
  const offset = Math.min(Math.max(Math.round(along / 0.25) * 0.25, half), len - half);
  return { offset, fits: openingFits(plan, wall.id, offset, width, ignoreId) };
}

export default function FloorPlanEditor() {
  const plan = useProjectStore((s) => s.plan);
  const planEpoch = useProjectStore((s) => s.planEpoch);
  const mode = useProjectStore((s) => s.view.mode);
  const { commit, beginChange, setPlanSilently, undo, redo } = useProjectStore.getState();

  const tool = useEditorStore((s) => s.tool);
  const selection = useEditorStore((s) => s.selection);
  const roomType = useEditorStore((s) => s.roomType);
  const gridOn = useEditorStore((s) => s.gridOn);
  const ortho = useEditorStore((s) => s.ortho);
  const calib = useEditorStore((s) => s.calib);
  const fitNonce = useEditorStore((s) => s.fitNonce);
  const { select, setCalib, setTool } = useEditorStore.getState();

  const bg = useBackgroundStore((s) => s.bg);

  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ x: -5, y: -5, w: 50 });
  const [hover, setHover] = useState<Hover | null>(null);
  const [drawStart, setDrawStart] = useState<Point | null>(null);
  const [panning, setPanning] = useState(false);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const pinch = useRef<{ d: number; mid: Point; view: View } | null>(null);

  const ftPerPx = size.w > 0 ? view.w / size.w : 0.1;
  const vh = size.w > 0 ? (view.w * size.h) / size.w : view.w;
  const px = ftPerPx;
  const tol = 12 * px;

  const layouts = useMemo(() => roomLayouts(plan), [plan]);

  // ---- sizing & fitting ----------------------------------------------------
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = useCallback(() => {
    if (size.w === 0) return;
    const b = planBounds(plan.walls);
    let minX = b?.minX ?? 0,
      minY = b?.minY ?? 0,
      maxX = b?.maxX ?? 30,
      maxY = b?.maxY ?? 30;
    const img = useBackgroundStore.getState().bg;
    if (img?.visible) {
      const iw = img.width * img.scale;
      const ih = img.height * img.scale;
      if (!b) [minX, minY, maxX, maxY] = [img.x, img.y, img.x + iw, img.y + ih];
      else [minX, minY, maxX, maxY] = [Math.min(minX, img.x), Math.min(minY, img.y), Math.max(maxX, img.x + iw), Math.max(maxY, img.y + ih)];
    }
    const bw = Math.max(maxX - minX, 5);
    const bh = Math.max(maxY - minY, 5);
    const w = Math.max(bw, (bh * size.w) / size.h) * 1.18;
    const h = (w * size.h) / size.w;
    setView({ x: (minX + maxX) / 2 - w / 2, y: (minY + maxY) / 2 - h / 2, w });
  }, [plan.walls, size.w, size.h]);

  const fittedOnce = useRef(false);
  useEffect(() => {
    if (size.w > 0 && !fittedOnce.current) {
      fittedOnce.current = true;
      fit();
    }
  }, [size.w, fit]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => fit(), [fitNonce, planEpoch]);

  // Drop a stale selection (after undo / delete).
  useEffect(() => {
    if (selection && !elementExists(plan, selection)) select(null);
  }, [plan, selection, select]);

  // Leaving the wall tool ends the chain.
  useEffect(() => {
    if (tool !== "wall") setDrawStart(null);
  }, [tool]);

  // ---- coordinate helpers ---------------------------------------------------
  const toWorld = (clientX: number, clientY: number): Point => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: view.x + (clientX - r.left) * ftPerPx, y: view.y + (clientY - r.top) * ftPerPx };
  };

  const wallSnap = (raw: Point, shift: boolean, from: Point | null): SnapResult =>
    snapPoint(plan, raw, { grid: GRID, tol, from, ortho: ortho && !shift, gridOn: gridOn && !shift });

  // ---- wheel zoom (needs a non-passive listener) ----------------------------
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current;
      const r = el.getBoundingClientRect();
      if (r.width === 0) return;
      const k = v.w / r.width;
      const wx = v.x + (e.clientX - r.left) * k;
      const wy = v.y + (e.clientY - r.top) * k;
      const nw = Math.min(600, Math.max(4, v.w * Math.exp(e.deltaY * 0.0015)));
      const nk = nw / r.width;
      setView({ x: wx - (e.clientX - r.left) * nk, y: wy - (e.clientY - r.top) * nk, w: nw });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const zoomBy = (f: number) =>
    setView((v) => {
      const h = size.w ? (v.w * size.h) / size.w : v.w;
      const nw = Math.min(600, Math.max(4, v.w * f));
      const nh = size.w ? (nw * size.h) / size.w : nw;
      return { x: v.x + v.w / 2 - nw / 2, y: v.y + h / 2 - nh / 2, w: nw };
    });

  // ---- keyboard --------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (ctrl && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if (e.key === "Escape" || e.key === "Enter") {
        if (drawStart) setDrawStart(null);
        else if (e.key === "Escape") {
          if (useEditorStore.getState().calib.length) setCalib([]);
          else if (useEditorStore.getState().selection) select(null);
          else setTool("select");
        }
      } else if (!ctrl && e.key.toLowerCase() === "r") {
        const sel = useEditorStore.getState().selection;
        if (sel?.kind === "door") {
          e.preventDefault();
          commit((p) => rotateDoor(p, sel.id));
        }
      } else if (e.key === "Delete" || e.key === "Backspace") {
        const sel = useEditorStore.getState().selection;
        if (sel) {
          e.preventDefault();
          commit((p) => deleteElement(p, sel));
          select(null);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawStart, commit, undo, redo, select, setCalib, setTool]);

  // ---- live walker marker -----------------------------------------------------
  const marker = useRef<SVGGElement>(null);
  useEffect(() => {
    if (mode !== "walk") return;
    let raf = 0;
    const tick = () => {
      marker.current?.setAttribute(
        "transform",
        `translate(${player.x} ${player.y}) rotate(${(-player.yaw * 180) / Math.PI})`,
      );
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [mode]);

  // ---- previews -------------------------------------------------------------
  const wallPreview = tool === "wall" && hover ? wallSnap(hover, hover.shift, drawStart) : null;

  const openingPreview = useMemo(() => {
    if ((tool !== "door" && tool !== "window") || !hover) return null;
    const hit = nearestWall(plan, hover, Math.max(1.2, 14 * px));
    if (!hit) return null;
    const width = tool === "door" ? NEW_DOOR.width : NEW_WINDOW.width;
    const slot = openingSlot(plan, hit.wall, hit.along, width);
    if (!slot) return null;
    return { wall: hit.wall, side: hit.side, width, ...slot };
  }, [tool, hover, plan, px]);

  // ---- pointer handling -----------------------------------------------------
  const targetOf = (e: React.PointerEvent) => {
    const el = (e.target as Element).closest("[data-kind]") as HTMLElement | SVGElement | null;
    if (!el) return null;
    return {
      kind: el.getAttribute("data-kind") as SelKind,
      id: el.getAttribute("data-id")!,
      handle: el.getAttribute("data-handle") as "start" | "end" | null,
    };
  };

  const startPan = (e: React.PointerEvent) => {
    drag.current = { type: "pan", client: { x: e.clientX, y: e.clientY }, view };
    setPanning(true);
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    svgRef.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.current.size === 2) {
      // Second finger: switch to pinch-zoom; abandon any single-finger action.
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: dist(a, b), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view };
      drag.current = null;
      return;
    }
    if (pointers.current.size > 2) return;

    const w = toWorld(e.clientX, e.clientY);
    const target = targetOf(e);

    if (e.button === 2) {
      if (tool === "wall" && drawStart) setDrawStart(null);
      else startPan(e);
      return;
    }
    if (e.button === 1) {
      startPan(e);
      return;
    }

    switch (tool) {
      case "select": {
        if (!target) {
          select(null);
          startPan(e);
          return;
        }
        const sel: Selection = { kind: target.kind, id: target.id };
        select(sel);
        if (target.kind === "wall" && target.handle) {
          const wall = plan.walls.find((x) => x.id === target.id)!;
          const from = target.handle === "start" ? wall.start : wall.end;
          const anchor = target.handle === "start" ? wall.end : wall.start;
          drag.current = { type: "vertex", from, anchor, startPlan: plan, begun: false };
        } else if (target.kind === "wall") {
          drag.current = { type: "wall", id: target.id, start: w, startPlan: plan, begun: false };
        } else if (target.kind === "room") {
          const r = plan.rooms.find((x) => x.id === target.id)!;
          drag.current = { type: "room", id: r.id, grab: { x: r.position.x - w.x, y: r.position.y - w.y }, startPlan: plan, begun: false };
        } else {
          drag.current = { type: "opening", kind: target.kind as "door" | "window", id: target.id, startPlan: plan, begun: false };
        }
        return;
      }
      case "wall": {
        const s = wallSnap(w, e.shiftKey, drawStart);
        if (!drawStart) {
          setDrawStart(s.p);
          return;
        }
        if (dist(drawStart, s.p) < 0.25) {
          setDrawStart(null); // clicked the same spot: finish
          return;
        }
        const closesOnExisting = s.kind === "vertex";
        const start = drawStart;
        commit((p) => addWall(p, start, s.p).plan);
        setDrawStart(closesOnExisting ? null : s.p);
        return;
      }
      case "door":
      case "window": {
        // Always use the actual click position (the hover preview may lag a fast click).
        const pv = (() => {
          const hit = nearestWall(plan, w, Math.max(1.2, 14 * px));
          if (!hit) return null;
          const width = tool === "door" ? NEW_DOOR.width : NEW_WINDOW.width;
          const slot = openingSlot(plan, hit.wall, hit.along, width);
          return slot ? { wall: hit.wall, side: hit.side, width, ...slot } : null;
        })();
        if (!pv || !pv.fits) return;
        if (tool === "door") {
          let id = "";
          commit((p) => {
            const r = addDoor(p, { ...NEW_DOOR, wallId: pv.wall.id, offset: pv.offset, swing: pv.side });
            id = r.id;
            return r.plan;
          });
          select({ kind: "door", id });
        } else {
          let id = "";
          commit((p) => {
            const r = addWindow(p, { ...NEW_WINDOW, wallId: pv.wall.id, offset: pv.offset });
            id = r.id;
            return r.plan;
          });
          select({ kind: "window", id });
        }
        return;
      }
      case "room": {
        let id = "";
        commit((p) => {
          const r = addRoom(p, roomType, snapToGrid(w, GRID));
          id = r.id;
          return r.plan;
        });
        select({ kind: "room", id });
        return;
      }
      case "delete": {
        if (target) {
          commit((p) => deleteElement(p, { kind: target.kind, id: target.id }));
          select(null);
        } else startPan(e);
        return;
      }
      case "calibrate": {
        if (!bg) return;
        setCalib(calib.length >= 2 ? [w] : [...calib, w]);
        return;
      }
      case "moveImage": {
        if (!bg) return;
        drag.current = { type: "image", start: w, origin: { x: bg.x, y: bg.y } };
        return;
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const p0 = pinch.current;
      const r = svgRef.current!.getBoundingClientRect();
      const nw = Math.min(600, Math.max(4, (p0.view.w * p0.d) / Math.max(dist(a, b), 1)));
      const k0 = p0.view.w / r.width;
      const nk = nw / r.width;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const wx = p0.view.x + (p0.mid.x - r.left) * k0;
      const wy = p0.view.y + (p0.mid.y - r.top) * k0;
      setView({ x: wx - (mid.x - r.left) * nk, y: wy - (mid.y - r.top) * nk, w: nw });
      return;
    }

    const w = toWorld(e.clientX, e.clientY);
    if (e.pointerType === "mouse" || drag.current || tool === "wall") setHover({ ...w, shift: e.shiftKey });

    const d = drag.current;
    if (!d) return;
    const begin = (dd: { begun: boolean }) => {
      if (!dd.begun) {
        beginChange();
        dd.begun = true;
      }
    };

    switch (d.type) {
      case "pan": {
        const k = d.view.w / (size.w || 1);
        setView({ x: d.view.x - (e.clientX - d.client.x) * k, y: d.view.y - (e.clientY - d.client.y) * k, w: d.view.w });
        return;
      }
      case "vertex": {
        const s = snapPoint(d.startPlan, w, {
          grid: GRID,
          tol,
          from: d.anchor,
          ortho: ortho && !e.shiftKey,
          gridOn: gridOn && !e.shiftKey,
        });
        if (samePoint(s.p, d.from) && !d.begun) return;
        begin(d);
        setPlanSilently(moveVertex(d.startPlan, d.from, s.p));
        return;
      }
      case "wall": {
        let dx = w.x - d.start.x;
        let dy = w.y - d.start.y;
        if (gridOn && !e.shiftKey) {
          dx = Math.round(dx / GRID) * GRID;
          dy = Math.round(dy / GRID) * GRID;
        }
        if (!dx && !dy && !d.begun) return;
        begin(d);
        setPlanSilently(translateWall(d.startPlan, d.id, dx, dy));
        return;
      }
      case "room": {
        begin(d);
        const pos = { x: Math.round((w.x + d.grab.x) * 10) / 10, y: Math.round((w.y + d.grab.y) * 10) / 10 };
        setPlanSilently(updateRoom(d.startPlan, d.id, { position: pos }));
        return;
      }
      case "opening": {
        const list: (Door | WindowEl)[] = d.kind === "door" ? d.startPlan.doors : d.startPlan.windows;
        const o = list.find((x) => x.id === d.id);
        const wall = o && d.startPlan.walls.find((x) => x.id === o.wallId);
        if (!o || !wall) return;
        const dir = wallDir(wall);
        const along = (w.x - wall.start.x) * dir.x + (w.y - wall.start.y) * dir.y;
        const slot = openingSlot(d.startPlan, wall, along, o.width, o.id);
        if (!slot?.fits || slot.offset === o.offset) return;
        begin(d);
        setPlanSilently(
          d.kind === "door"
            ? updateDoor(d.startPlan, d.id, { offset: slot.offset })
            : updateWindow(d.startPlan, d.id, { offset: slot.offset }),
        );
        return;
      }
      case "image": {
        useBackgroundStore.getState().patch({ x: d.origin.x + w.x - d.start.x, y: d.origin.y + w.y - d.start.y });
        return;
      }
    }
  };

  const endPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) {
      drag.current = null;
      setPanning(false);
    }
    if (svgRef.current?.hasPointerCapture(e.pointerId)) svgRef.current.releasePointerCapture(e.pointerId);
  };

  // ---- render helpers -----------------------------------------------------
  const isSel = (kind: SelKind, id: string) => selection?.kind === kind && selection.id === id;
  const fs = 11 * px; // label font size in ft
  const showDims = view.w < 120;

  const cursor = panning
    ? "grabbing"
    : tool === "select"
      ? "default"
      : tool === "moveImage"
        ? "move"
        : tool === "delete"
          ? "pointer"
          : "crosshair";

  const hint = (() => {
    switch (tool) {
      case "select":
        return "Click to select · drag to move · drag empty space to pan · Del deletes · R rotates a selected door";
      case "wall":
        return drawStart
          ? "Click to place the wall end (keeps chaining) · Esc / double-click / right-click to stop · hold Shift for free angle"
          : "Click to start a wall · snaps to grid, corners and existing walls";
      case "door":
        return "Hover a wall and click to place a door · it opens towards the side you click";
      case "window":
        return "Hover a wall and click to place a window";
      case "room":
        return `Click inside a room to label it “${ROOM_TYPE_LABELS[roomType]}”`;
      case "delete":
        return "Click any wall, door, window or label to delete it";
      case "calibrate":
        return calib.length === 0
          ? "Click one end of a wall whose real length you know"
          : calib.length === 1
            ? "Now click the other end of that wall"
            : "Enter the real length below";
      case "moveImage":
        return "Drag to line the reference image up with your walls";
    }
  })();

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden" style={{ background: BG_COLOR }}>
      {size.w > 0 && (
        <svg
          ref={svgRef}
          width={size.w}
          height={size.h}
          viewBox={`${view.x} ${view.y} ${view.w} ${vh}`}
          className="block touch-none select-none"
          style={{ cursor }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          onPointerLeave={(e) => e.pointerType === "mouse" && !drag.current && setHover(null)}
          onDoubleClick={() => tool === "wall" && setDrawStart(null)}
          onContextMenu={(e) => e.preventDefault()}
        >
          <defs>
            <pattern id="n3d-grid1" width={1} height={1} patternUnits="userSpaceOnUse">
              <path d="M1 0H0V1" fill="none" stroke="#e2e8f0" strokeWidth={px} />
            </pattern>
            <pattern id="n3d-grid5" width={5} height={5} patternUnits="userSpaceOnUse">
              <path d="M5 0H0V5" fill="none" stroke="#cbd5e1" strokeWidth={px * 1.2} />
            </pattern>
          </defs>

          {/* grid */}
          {view.w < 150 && <rect x={view.x} y={view.y} width={view.w} height={vh} fill="url(#n3d-grid1)" />}
          <rect x={view.x} y={view.y} width={view.w} height={vh} fill="url(#n3d-grid5)" />

          {/* reference image */}
          {bg?.visible && (
            <image
              href={bg.dataUrl}
              x={bg.x}
              y={bg.y}
              width={bg.width * bg.scale}
              height={bg.height * bg.scale}
              opacity={bg.opacity}
              preserveAspectRatio="none"
              style={{ pointerEvents: "none" }}
            />
          )}

          {/* detected room extents */}
          {layouts.map((l) => (
            <rect
              key={`rb-${l.room.id}`}
              x={l.bounds.minX}
              y={l.bounds.minY}
              width={l.bounds.maxX - l.bounds.minX}
              height={l.bounds.maxY - l.bounds.minY}
              fill={isSel("room", l.room.id) ? "rgba(249,115,22,0.12)" : "rgba(251,146,60,0.06)"}
              stroke={isSel("room", l.room.id) ? "#f97316" : "none"}
              strokeDasharray={`${6 * px} ${4 * px}`}
              strokeWidth={1.5 * px}
              style={{ pointerEvents: "none" }}
            />
          ))}

          {/* walls */}
          {plan.walls.map((w) => {
            const sel = isSel("wall", w.id);
            return (
              <g key={w.id}>
                <line
                  x1={w.start.x}
                  y1={w.start.y}
                  x2={w.end.x}
                  y2={w.end.y}
                  stroke={sel ? "#f97316" : w.height < 7 ? "#94a3b8" : "#1e293b"}
                  strokeWidth={w.thickness}
                  strokeLinecap="square"
                  style={{ pointerEvents: "none" }}
                />
                <line
                  data-kind="wall"
                  data-id={w.id}
                  x1={w.start.x}
                  y1={w.start.y}
                  x2={w.end.x}
                  y2={w.end.y}
                  stroke="transparent"
                  strokeWidth={Math.max(w.thickness, 14 * px)}
                  style={{ pointerEvents: tool === "wall" || tool === "door" || tool === "window" || tool === "room" ? "none" : "stroke", cursor: tool === "select" ? "move" : undefined }}
                />
              </g>
            );
          })}

          {/* doors & windows */}
          {plan.doors.map((d) => (
            <DoorSymbol key={d.id} plan={plan} door={d} px={px} selected={isSel("door", d.id)} interactive={tool === "select" || tool === "delete"} />
          ))}
          {plan.windows.map((win) => (
            <WindowSymbol key={win.id} plan={plan} win={win} px={px} selected={isSel("window", win.id)} interactive={tool === "select" || tool === "delete"} />
          ))}

          {/* dimensions */}
          {showDims &&
            plan.walls.map((w) => {
              const len = wallLength(w);
              if (len < 1.5) return null;
              const n = wallLeftNormal(w);
              const off = w.thickness / 2 + 9 * px;
              const mx = (w.start.x + w.end.x) / 2 + n.x * off;
              const my = (w.start.y + w.end.y) / 2 + n.y * off;
              return (
                <text
                  key={`dim-${w.id}`}
                  x={mx}
                  y={my}
                  fontSize={fs * 0.9}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill={isSel("wall", w.id) ? "#c2410c" : "#64748b"}
                  style={{ pointerEvents: "none", paintOrder: "stroke" }}
                  stroke={BG_COLOR}
                  strokeWidth={3 * px}
                >
                  {formatFeet(len)}
                </text>
              );
            })}

          {/* room labels */}
          {layouts.map((l) => {
            const sel = isSel("room", l.room.id);
            const p = l.room.position;
            const wLabel = Math.max(l.room.name.length * fs * 0.62, 7 * fs) + 12 * px;
            return (
              <g
                key={`rl-${l.room.id}`}
                data-kind="room"
                data-id={l.room.id}
                transform={`translate(${p.x} ${p.y})`}
                style={{ cursor: tool === "select" ? "move" : undefined, pointerEvents: tool === "select" || tool === "delete" ? "all" : "none" }}
              >
                <rect
                  x={-wLabel / 2}
                  y={-fs * 1.45}
                  width={wLabel}
                  height={fs * 2.9}
                  rx={fs * 0.6}
                  fill={sel ? "#f97316" : "rgba(255,255,255,0.92)"}
                  stroke={sel ? "#c2410c" : "#e2e8f0"}
                  strokeWidth={px}
                />
                <text y={-fs * 0.25} fontSize={fs} fontWeight={600} textAnchor="middle" fill={sel ? "#fff" : "#0f172a"}>
                  {l.room.name}
                </text>
                <text y={fs * 0.95} fontSize={fs * 0.82} textAnchor="middle" fill={sel ? "#ffedd5" : "#64748b"}>
                  {areaSqFt(l)} sq ft
                </text>
              </g>
            );
          })}

          {/* handles on the selected wall */}
          {selection?.kind === "wall" &&
            tool === "select" &&
            (() => {
              const w = plan.walls.find((x) => x.id === selection.id);
              if (!w) return null;
              return (["start", "end"] as const).map((h) => (
                <circle
                  key={h}
                  data-kind="wall"
                  data-id={w.id}
                  data-handle={h}
                  cx={w[h].x}
                  cy={w[h].y}
                  r={7 * px}
                  fill="#fff"
                  stroke="#f97316"
                  strokeWidth={2.5 * px}
                  style={{ cursor: "crosshair" }}
                />
              ));
            })()}

          {/* wall drawing preview */}
          {wallPreview && (
            <g style={{ pointerEvents: "none" }}>
              {drawStart && (
                <>
                  <line
                    x1={drawStart.x}
                    y1={drawStart.y}
                    x2={wallPreview.p.x}
                    y2={wallPreview.p.y}
                    stroke="#f97316"
                    strokeOpacity={0.55}
                    strokeWidth={plan.settings.wallThickness}
                    strokeLinecap="square"
                  />
                  <LengthTag a={drawStart} b={wallPreview.p} px={px} />
                </>
              )}
              <circle
                cx={wallPreview.p.x}
                cy={wallPreview.p.y}
                r={(wallPreview.kind === "vertex" ? 7 : 5) * px}
                fill={wallPreview.kind === "vertex" ? "#22c55e" : wallPreview.kind === "wall" ? "#3b82f6" : "#f97316"}
                stroke="#fff"
                strokeWidth={2 * px}
              />
            </g>
          )}

          {/* opening placement preview */}
          {openingPreview && (
            <OpeningGhost
              wall={openingPreview.wall}
              offset={openingPreview.offset}
              width={openingPreview.width}
              ok={openingPreview.fits}
              px={px}
            />
          )}

          {/* calibration */}
          {tool === "calibrate" && calib.length > 0 && (
            <g style={{ pointerEvents: "none" }}>
              {calib.length === 2 && (
                <line x1={calib[0].x} y1={calib[0].y} x2={calib[1].x} y2={calib[1].y} stroke="#db2777" strokeWidth={2.5 * px} strokeDasharray={`${6 * px} ${4 * px}`} />
              )}
              {calib.length === 1 && hover && (
                <line x1={calib[0].x} y1={calib[0].y} x2={hover.x} y2={hover.y} stroke="#db2777" strokeOpacity={0.5} strokeWidth={2 * px} />
              )}
              {calib.map((c, i) => (
                <circle key={i} cx={c.x} cy={c.y} r={6 * px} fill="#db2777" stroke="#fff" strokeWidth={2 * px} />
              ))}
            </g>
          )}

          {/* live walker position */}
          {mode === "walk" && (
            <g ref={marker} style={{ pointerEvents: "none" }}>
              <circle r={14 * px} fill="rgba(249,115,22,0.2)" />
              <path
                d={`M0 ${-13 * px} L${8 * px} ${6 * px} L0 ${2 * px} L${-8 * px} ${6 * px} Z`}
                fill="#f97316"
                stroke="#fff"
                strokeWidth={1.5 * px}
              />
            </g>
          )}
        </svg>
      )}

      {/* empty state */}
      {plan.walls.length === 0 && !bg && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div className="max-w-xs rounded-xl bg-white/90 p-4 text-center text-sm text-slate-600 shadow ring-1 ring-slate-200">
            <div className="mb-1 font-semibold text-slate-800">Blank plan</div>
            Upload your floor plan image to trace over, or pick <b>Wall</b> and start drawing.
          </div>
        </div>
      )}

      {/* hint */}
      <div className="pointer-events-none absolute bottom-2 left-2 right-28 truncate text-[11px] text-slate-500">
        <span className="rounded bg-white/85 px-2 py-1 shadow-sm ring-1 ring-slate-200">{hint}</span>
      </div>

      {/* zoom */}
      <div className="absolute bottom-2 right-2 flex overflow-hidden rounded-lg bg-white shadow ring-1 ring-slate-200">
        <button className="px-2.5 py-1 text-sm hover:bg-slate-100" onClick={() => zoomBy(1 / 1.3)} title="Zoom in">
          +
        </button>
        <button className="border-x border-slate-200 px-2 py-1 text-[11px] hover:bg-slate-100" onClick={fit} title="Fit to screen">
          Fit
        </button>
        <button className="px-2.5 py-1 text-sm hover:bg-slate-100" onClick={() => zoomBy(1.3)} title="Zoom out">
          −
        </button>
      </div>

      <PropertiesPanel />
      {tool === "calibrate" && calib.length === 2 && <CalibrationDialog a={calib[0]} b={calib[1]} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Symbols
// ---------------------------------------------------------------------------

function LengthTag({ a, b, px }: { a: Point; b: Point; px: number }) {
  const len = dist(a, b);
  if (len < 0.1) return null;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const fs = 12 * px;
  const label = formatFeet(len);
  const w = label.length * fs * 0.62 + 10 * px;
  return (
    <g transform={`translate(${mx} ${my - 16 * px})`}>
      <rect x={-w / 2} y={-fs * 0.9} width={w} height={fs * 1.8} rx={fs * 0.4} fill="#0f172a" />
      <text fontSize={fs} fontWeight={700} textAnchor="middle" dominantBaseline="middle" fill="#fff">
        {label}
      </text>
    </g>
  );
}

function OpeningGhost({ wall, offset, width, ok, px }: { wall: Wall; offset: number; width: number; ok: boolean; px: number }) {
  const a = pointOnWall(wall, offset - width / 2);
  const b = pointOnWall(wall, offset + width / 2);
  return (
    <g style={{ pointerEvents: "none" }}>
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={ok ? "#22c55e" : "#ef4444"} strokeOpacity={0.7} strokeWidth={wall.thickness + 6 * px} />
      <LengthTag a={a} b={b} px={px} />
    </g>
  );
}

function DoorSymbol({ plan, door, px, selected, interactive }: { plan: FloorPlan; door: Door; px: number; selected: boolean; interactive: boolean }) {
  const wall = plan.walls.find((w) => w.id === door.wallId);
  if (!wall) return null;
  const a = pointOnWall(wall, door.offset - door.width / 2);
  const b = pointOnWall(wall, door.offset + door.width / 2);
  const d = wallDir(wall);
  const nl = wallLeftNormal(wall);
  const n = door.swing === "left" ? nl : { x: -nl.x, y: -nl.y };
  const color = selected ? "#f97316" : door.type === "main" ? "#7c2d12" : "#92400e";
  const sw = (selected ? 2.5 : 1.6) * px;

  let symbol: React.ReactNode;
  if (door.type === "sliding") {
    const t = wall.thickness / 4;
    const mid = pointOnWall(wall, door.offset);
    symbol = (
      <>
        <line x1={a.x + nl.x * t} y1={a.y + nl.y * t} x2={mid.x + d.x * door.width * 0.1 + nl.x * t} y2={mid.y + d.y * door.width * 0.1 + nl.y * t} stroke={color} strokeWidth={sw * 1.6} />
        <line x1={mid.x - d.x * door.width * 0.1 - nl.x * t} y1={mid.y - d.y * door.width * 0.1 - nl.y * t} x2={b.x - nl.x * t} y2={b.y - nl.y * t} stroke={color} strokeWidth={sw * 1.6} />
      </>
    );
  } else {
    const H = door.hinge === "start" ? a : b;
    const closed = door.hinge === "start" ? d : { x: -d.x, y: -d.y };
    const w = door.width;
    const pts: string[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = (i / 16) * (Math.PI / 2);
      pts.push(`${H.x + (closed.x * Math.cos(t) + n.x * Math.sin(t)) * w},${H.y + (closed.y * Math.cos(t) + n.y * Math.sin(t)) * w}`);
    }
    symbol = (
      <>
        <line x1={H.x} y1={H.y} x2={H.x + n.x * w} y2={H.y + n.y * w} stroke={color} strokeWidth={sw * 1.4} />
        <polyline points={pts.join(" ")} fill="none" stroke={color} strokeWidth={sw * 0.8} strokeDasharray={`${4 * px} ${3 * px}`} />
      </>
    );
  }

  return (
    <g>
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={BG_COLOR} strokeWidth={wall.thickness + 0.04} style={{ pointerEvents: "none" }} />
      <g style={{ pointerEvents: "none" }}>{symbol}</g>
      <line
        data-kind="door"
        data-id={door.id}
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        stroke={selected ? "rgba(249,115,22,0.25)" : "transparent"}
        strokeWidth={Math.max(wall.thickness + 0.3, 14 * px)}
        style={{ pointerEvents: interactive ? "stroke" : "none", cursor: "ew-resize" }}
      />
    </g>
  );
}

function WindowSymbol({ plan, win, px, selected, interactive }: { plan: FloorPlan; win: WindowEl; px: number; selected: boolean; interactive: boolean }) {
  const wall = plan.walls.find((w) => w.id === win.wallId);
  if (!wall) return null;
  const a = pointOnWall(wall, win.offset - win.width / 2);
  const b = pointOnWall(wall, win.offset + win.width / 2);
  const nl = wallLeftNormal(wall);
  const t = wall.thickness / 2;
  const color = selected ? "#f97316" : "#0284c7";
  const sw = (selected ? 2 : 1.3) * px;
  return (
    <g>
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#e0f2fe" strokeWidth={wall.thickness} style={{ pointerEvents: "none" }} />
      {[-t, 0, t].map((o) => (
        <line key={o} x1={a.x + nl.x * o} y1={a.y + nl.y * o} x2={b.x + nl.x * o} y2={b.y + nl.y * o} stroke={color} strokeWidth={sw} style={{ pointerEvents: "none" }} />
      ))}
      <line
        data-kind="window"
        data-id={win.id}
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        stroke={selected ? "rgba(249,115,22,0.25)" : "transparent"}
        strokeWidth={Math.max(wall.thickness + 0.3, 14 * px)}
        style={{ pointerEvents: interactive ? "stroke" : "none", cursor: "ew-resize" }}
      />
    </g>
  );
}
