"use client";

import { create } from "zustand";
import type { Door, FloorPlan, FurnitureItem, FurnitureKind, Wall } from "@/types/plan";
import { useProjectStore } from "./useProjectStore";
import { updateDoor } from "@/lib/planOps";
import { insideBounds, wallSideNormal, wallSidesFacingRoom, type PaintSide } from "@/lib/geometry";
import { roomLayouts } from "@/lib/rooms";
import { doorJiggle, viewFocus } from "@/lib/runtime";
import { CATALOG, effectiveFurniture, materialize } from "@/lib/furniture";
import { uid } from "@/lib/geometry";
import { findFreeSpot } from "@/lib/placement";
import { roomViewpoint } from "@/lib/rooms";

/**
 * 3D viewer interaction state: which doors are open, and the wall-paint tool.
 * Door open/closed is a viewing state (not saved); the LOCK and wall PAINT are
 * part of the plan, so they are undoable, saved and exported with the layout.
 */

export type PaintScope = "wall" | "room";
export type Quality = "realistic" | "fast";

/** Saved choice, else realistic on desktops and fast on phones/tablets. */
function initialQuality(): Quality {
  if (typeof window === "undefined") return "realistic";
  try {
    const saved = localStorage.getItem("naksha3d-quality");
    if (saved === "realistic" || saved === "fast") return saved;
  } catch {
    /* ignore */
  }
  return window.matchMedia?.("(pointer: coarse)").matches ? "fast" : "realistic";
}

interface InteractState {
  /** Door id → open? A door without an entry is open (unless it is locked). */
  doorOpen: Record<string, boolean>;
  /** Door the walkthrough player is standing at (for the on-screen prompt). */
  focusDoor: string | null;
  paintMode: boolean;
  /** Hex colour, or null = eraser (back to plain plaster). */
  paintColor: string | null;
  paintScope: PaintScope;
  toast: { text: string; nonce: number } | null;
  /** Furniture arrange mode: drag pieces, add from the catalog. */
  arrangeMode: boolean;
  selectedFurniture: string | null;
  /** Rendering quality: realistic (AO, reflections, room lights) or fast (phones). */
  quality: Quality;
  setQuality: (q: Quality) => void;
  /** Auto tour: walks through every room on its own. */
  tour: TourState;
  /** Ask the dollhouse camera to fly to a spot (plan ft). */
  focusRequest: { x: number; y: number; size: number; nonce: number } | null;

  setDoorOpen: (id: string, open: boolean) => void;
  setFocusDoor: (id: string | null) => void;
  setPaintMode: (on: boolean) => void;
  setPaintColor: (c: string | null) => void;
  setPaintScope: (s: PaintScope) => void;
  flash: (text: string) => void;
  resetDoors: () => void;
  setArrangeMode: (on: boolean) => void;
  selectFurniture: (id: string | null) => void;
  focusOn: (x: number, y: number, size: number) => void;
  startTour: () => void;
  stopTour: (message?: string) => void;
  toggleTourPause: () => void;
  setTourSpeed: (speed: number) => void;
  setTourProgress: (index: number, total: number, room: string) => void;
}

export interface TourState {
  active: boolean;
  paused: boolean;
  /** Playback speed multiplier (0.5 – 3). */
  speed: number;
  /** Bumped on every start so the camera re-plans. */
  nonce: number;
  index: number;
  total: number;
  room: string;
}

export const TOUR_SPEEDS = [0.5, 1, 1.5, 2, 3];

export const useInteractStore = create<InteractState>()((set) => ({
  doorOpen: {},
  focusDoor: null,
  paintMode: false,
  paintColor: "#c8dbe6",
  paintScope: "wall",
  toast: null,

  setDoorOpen: (id, open) => set((s) => ({ doorOpen: { ...s.doorOpen, [id]: open } })),
  setFocusDoor: (focusDoor) => set((s) => (s.focusDoor === focusDoor ? {} : { focusDoor })),
  setPaintMode: (paintMode) => set(paintMode ? { paintMode, arrangeMode: false, selectedFurniture: null } : { paintMode }),
  setPaintColor: (paintColor) => set({ paintColor }),
  setPaintScope: (paintScope) => set({ paintScope }),
  flash: (text) => set({ toast: { text, nonce: Date.now() + Math.random() } }),
  resetDoors: () => set({ doorOpen: {}, focusDoor: null }),
  arrangeMode: false,
  selectedFurniture: null,
  setArrangeMode: (arrangeMode) =>
    set(arrangeMode ? { arrangeMode, paintMode: false } : { arrangeMode, selectedFurniture: null }),
  selectFurniture: (selectedFurniture) => set({ selectedFurniture }),
  quality: initialQuality(),
  setQuality: (quality) => {
    try {
      localStorage.setItem("naksha3d-quality", quality);
    } catch {
      /* ignore */
    }
    set({ quality });
  },
  tour: { active: false, paused: false, speed: 1, nonce: 0, index: 0, total: 0, room: "" },
  startTour: () => {
    useProjectStore.getState().setMode("walk");
    set((s) => ({
      tour: { ...s.tour, active: true, paused: false, nonce: s.tour.nonce + 1, index: 0, total: 0, room: "" },
      paintMode: false,
      arrangeMode: false,
      selectedFurniture: null,
    }));
  },
  stopTour: (message) =>
    set((s) => ({ tour: { ...s.tour, active: false, paused: false }, ...(message ? { toast: { text: message, nonce: Date.now() } } : {}) })),
  toggleTourPause: () => set((s) => ({ tour: { ...s.tour, paused: !s.tour.paused } })),
  setTourSpeed: (speed) => set((s) => ({ tour: { ...s.tour, speed } })),
  setTourProgress: (index, total, room) => set((s) => ({ tour: { ...s.tour, index, total, room } })),
  focusRequest: null,
  focusOn: (x, y, size) => set({ focusRequest: { x, y, size, nonce: Date.now() + Math.random() } }),
}));

export function isDoorOpen(door: Door, doorOpen: Record<string, boolean>): boolean {
  return !door.locked && (doorOpen[door.id] ?? true);
}

export function doorLabel(door: Door): string {
  return door.type === "main" ? "Main door" : door.type === "sliding" ? "Sliding door" : "Door";
}

// ---------------------------------------------------------------------------
// Door actions
// ---------------------------------------------------------------------------

const findDoor = (id: string) => useProjectStore.getState().plan.doors.find((d) => d.id === id);

/** Open ↔ close. A locked door just rattles. */
export function toggleDoor(id: string) {
  const door = findDoor(id);
  if (!door) return;
  const st = useInteractStore.getState();
  if (door.locked) {
    doorJiggle.set(id, performance.now());
    st.flash(`🔒 ${doorLabel(door)} is locked — unlock it first`);
    return;
  }
  st.setDoorOpen(id, !isDoorOpen(door, st.doorOpen));
}

/** Lock ↔ unlock. Locking an open door shuts it first. */
export function toggleLock(id: string) {
  const door = findDoor(id);
  if (!door) return;
  const st = useInteractStore.getState();
  const locking = !door.locked;
  useProjectStore.getState().commit((p) => updateDoor(p, id, { locked: locking }));
  st.setDoorOpen(id, false);
  st.flash(locking ? `🔒 ${doorLabel(door)} closed & locked` : `🔓 ${doorLabel(door)} unlocked`);
}

// ---------------------------------------------------------------------------
// Paint actions
// ---------------------------------------------------------------------------

function withPaint(w: Wall, side: PaintSide, color: string | null): Wall {
  const key = side === "left" ? "paintLeft" : "paintRight";
  const next = { ...w };
  if (color) next[key] = color;
  else delete next[key];
  return next;
}

function applyPaint(targets: { wallId: string; side: PaintSide }[], color: string | null) {
  if (!targets.length) return;
  const bySide = new Map<string, PaintSide[]>();
  for (const t of targets) bySide.set(t.wallId, [...(bySide.get(t.wallId) ?? []), t.side]);
  useProjectStore.getState().commit(
    (p): FloorPlan => ({
      ...p,
      walls: p.walls.map((w) => {
        const sides = bySide.get(w.id);
        return sides ? sides.reduce((acc, s) => withPaint(acc, s, color), w) : w;
      }),
    }),
  );
}

/**
 * Paint the clicked wall face — or, in "room" scope, every wall face of the
 * room that face belongs to. `hit` is the clicked point in plan coordinates.
 */
export function paintAt(wallId: string, side: PaintSide, hit: { x: number; y: number }) {
  const { paintColor, paintScope, flash } = useInteractStore.getState();
  const plan = useProjectStore.getState().plan;
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall) return;

  if (paintScope === "room") {
    const n = wallSideNormal(wall, side);
    const probe = { x: hit.x + n.x * 0.6, y: hit.y + n.y * 0.6 };
    const layout = roomLayouts(plan).find((l) => insideBounds(probe, l.bounds));
    if (layout) {
      applyPaint(wallSidesFacingRoom(plan, layout.bounds), paintColor);
      flash(`🎨 ${layout.room.name} painted`);
      return;
    }
    flash("No labelled room on this side — painted just this wall");
  }
  applyPaint([{ wallId, side }], paintColor);
}

// ---------------------------------------------------------------------------
// Furniture actions
// ---------------------------------------------------------------------------

const project = () => useProjectStore.getState();

export function findFurniture(id: string): FurnitureItem | undefined {
  return effectiveFurniture(project().plan).find((f) => f.id === id);
}

function editFurniture(fn: (items: FurnitureItem[]) => FurnitureItem[]) {
  project().commit((p) => {
    const m = materialize(p);
    return { ...m, furniture: fn(m.furniture ?? []) };
  });
}

/** Add a catalog piece at the centre of the view, and select it. */
export function addFurniture(kind: FurnitureKind) {
  const plan = project().plan;
  let x = viewFocus.x;
  let y = viewFocus.y;
  if (!viewFocus.valid) {
    const xs = plan.walls.flatMap((w) => [w.start.x, w.end.x]);
    const ys = plan.walls.flatMap((w) => [w.start.y, w.end.y]);
    x = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
    y = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 0;
  }
  const item: FurnitureItem = { id: uid("f"), kind, x, y, rot: 0, ...(CATALOG[kind].defaults ?? {}) };
  editFurniture((items) => [...items, item]);
  const st = useInteractStore.getState();
  st.selectFurniture(item.id);
  st.flash(`${CATALOG[kind].label} added — drag it where you want`);
}

/**
 * Add a catalog piece to a room: it is placed in a free spot (against a wall,
 * clear of doors and other furniture) and the camera moves to that room.
 */
export function addFurnitureToRoom(kind: FurnitureKind, roomId: string): boolean {
  const { plan, view, jumpTo } = project();
  const layout = roomLayouts(plan).find((l) => l.room.id === roomId);
  if (!layout) {
    addFurniture(kind);
    return true;
  }
  const st = useInteractStore.getState();
  const base = { id: uid("f"), kind, ...(CATALOG[kind].defaults ?? {}) };
  const { item, fits, shrunk } = findFreeSpot(plan, layout, base, effectiveFurniture(plan));
  if (!fits) {
    // Never push it on top of other things: tell the user instead.
    st.flash(`No free space for the ${CATALOG[kind].label} in ${layout.room.name} — move/delete something or pick another room`);
    return false;
  }
  editFurniture((items) => [...items, item]);

  st.selectFurniture(item.id);
  const b = layout.bounds;
  if (view.mode === "walk") {
    const vp = roomViewpoint(layout);
    jumpTo(vp.x, vp.y, vp.yaw);
  } else {
    st.focusOn((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, Math.max(b.maxX - b.minX, b.maxY - b.minY));
  }
  st.flash(`${CATALOG[kind].label} placed in ${layout.room.name}${shrunk ? ` (made ${item.w} ft wide to fit)` : ""}`);
  return true;
}

/** Live drag: the first call records one undo step, later calls just update. */
export function dragFurniture(id: string, x: number, y: number, first: boolean) {
  const { beginChange, setPlanSilently, plan } = project();
  if (first) beginChange();
  const m = materialize(plan);
  setPlanSilently({ ...m, furniture: (m.furniture ?? []).map((f) => (f.id === id ? { ...f, x, y } : f)) });
}

export function rotateFurniture(id: string, delta: number) {
  editFurniture((items) => items.map((f) => (f.id === id ? { ...f, rot: f.rot + delta } : f)));
}

export function duplicateFurniture(id: string) {
  const src = findFurniture(id);
  if (!src) return;
  const copy = { ...src, id: uid("f"), x: src.x + 1.5, y: src.y + 1.5 };
  editFurniture((items) => [...items, copy]);
  useInteractStore.getState().selectFurniture(copy.id);
}

export function deleteFurniture(id: string) {
  editFurniture((items) => items.filter((f) => f.id !== id));
  useInteractStore.getState().selectFurniture(null);
}

/** Throw away all customisation and go back to the automatic layouts. */
export function resetFurniture() {
  project().commit((p) => {
    const next = { ...p };
    delete next.furniture;
    delete next.furnishedRooms;
    return next;
  });
  useInteractStore.getState().selectFurniture(null);
  useInteractStore.getState().flash("Furniture reset to the automatic layout");
}
