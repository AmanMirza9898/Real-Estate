"use client";

import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { SAMPLE_2BHK } from "@/data/sample2bhk";
import { emptyPlan, type FloorPlan, type PlanMeta } from "@/types/plan";
import { parseFloorPlan } from "@/lib/planIO";
import { resetPlayer } from "@/lib/runtime";

export type ViewMode = "dollhouse" | "walk";

export interface CameraRequest {
  /** Plan coordinates (ft). */
  x: number;
  y: number;
  /** Heading in radians (0 = looking toward -y / "up" on the plan). */
  yaw: number;
  nonce: number;
}

interface ViewState {
  mode: ViewMode;
  showCeiling: boolean;
  showFurniture: boolean;
  clientMode: boolean;
}

const HISTORY_LIMIT = 80;

interface ProjectState {
  plan: FloorPlan;
  past: FloorPlan[];
  future: FloorPlan[];
  /** Bumps when a different plan is loaded, so cameras can re-frame. */
  planEpoch: number;
  view: ViewState;
  cameraRequest: CameraRequest | null;

  /** Apply an edit and record it in undo history. */
  commit: (updater: (p: FloorPlan) => FloorPlan) => void;
  /** Record the current plan in history once (call at the start of a drag)… */
  beginChange: () => void;
  /** …then update freely without adding history entries. */
  setPlanSilently: (plan: FloorPlan) => void;
  undo: () => void;
  redo: () => void;

  updateMeta: (meta: Partial<PlanMeta>) => void;
  loadSample: () => void;
  /** Replace the plan with a new one (undoable), e.g. from auto-detection. */
  loadPlan: (plan: FloorPlan) => void;
  clearPlan: () => void;
  importJSON: (text: string) => void;
  exportJSON: () => string;

  setMode: (mode: ViewMode) => void;
  toggleCeiling: () => void;
  toggleFurniture: () => void;
  setClientMode: (on: boolean) => void;
  /** Re-frame the dollhouse camera on the whole plan. */
  reframe: () => void;
  /** Teleport the walkthrough camera (switches to walk mode). */
  jumpTo: (x: number, y: number, yaw: number) => void;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const pushPast = (past: FloorPlan[], p: FloorPlan) => [...past, p].slice(-HISTORY_LIMIT);

/** localStorage that never throws (quota / private mode) – the app keeps working in memory. */
export const safeLocalStorage: StateStorage = {
  getItem: (n) => {
    try {
      return localStorage.getItem(n);
    } catch {
      return null;
    }
  },
  setItem: (n, v) => {
    try {
      localStorage.setItem(n, v);
    } catch (e) {
      console.warn(`Naksha3D: could not save "${n}" to browser storage`, e);
    }
  },
  removeItem: (n) => {
    try {
      localStorage.removeItem(n);
    } catch {
      /* ignore */
    }
  },
};

export const useProjectStore = create<ProjectState>()(
  persist(
    (set, get) => {
      /** Replace the whole plan (load / import / clear), undoable. */
      const replacePlan = (plan: FloorPlan) => {
        resetPlayer();
        set((s) => ({
          plan,
          past: pushPast(s.past, s.plan),
          future: [],
          planEpoch: s.planEpoch + 1,
          cameraRequest: null,
          view: { ...s.view, mode: "dollhouse", showCeiling: false },
        }));
      };

      return {
        plan: clone(SAMPLE_2BHK),
        past: [],
        future: [],
        planEpoch: 0,
        view: { mode: "dollhouse", showCeiling: false, showFurniture: true, clientMode: false },
        cameraRequest: null,

        commit: (updater) =>
          set((s) => {
            const next = updater(s.plan);
            if (next === s.plan) return {};
            return { plan: next, past: pushPast(s.past, s.plan), future: [] };
          }),
        beginChange: () => set((s) => ({ past: pushPast(s.past, s.plan), future: [] })),
        setPlanSilently: (plan) => set({ plan }),
        undo: () =>
          set((s) => {
            const prev = s.past[s.past.length - 1];
            if (!prev) return {};
            return { plan: prev, past: s.past.slice(0, -1), future: [s.plan, ...s.future].slice(0, HISTORY_LIMIT) };
          }),
        redo: () =>
          set((s) => {
            const next = s.future[0];
            if (!next) return {};
            return { plan: next, past: pushPast(s.past, s.plan), future: s.future.slice(1) };
          }),

        updateMeta: (meta) => get().commit((p) => ({ ...p, meta: { ...p.meta, ...meta } })),
        loadSample: () => replacePlan(clone(SAMPLE_2BHK)),
        loadPlan: (plan) => replacePlan(plan),
        clearPlan: () => replacePlan({ ...emptyPlan(), meta: get().plan.meta }),
        importJSON: (text) => replacePlan(parseFloorPlan(JSON.parse(text))), // throws before touching state
        exportJSON: () => JSON.stringify(get().plan, null, 2),

        setMode: (mode) => set((s) => ({ view: { ...s.view, mode, showCeiling: mode === "walk" } })),
        toggleCeiling: () => set((s) => ({ view: { ...s.view, showCeiling: !s.view.showCeiling } })),
        toggleFurniture: () => set((s) => ({ view: { ...s.view, showFurniture: !s.view.showFurniture } })),
        setClientMode: (on) => set((s) => ({ view: { ...s.view, clientMode: on } })),
        reframe: () =>
          set((s) => ({ planEpoch: s.planEpoch + 1, view: { ...s.view, mode: "dollhouse", showCeiling: false } })),
        jumpTo: (x, y, yaw) =>
          set((s) => ({
            view: { ...s.view, mode: "walk", showCeiling: true },
            cameraRequest: { x, y, yaw, nonce: Date.now() + Math.random() },
          })),
      };
    },
    {
      name: "naksha3d-project",
      version: 1,
      storage: createJSONStorage(() => safeLocalStorage),
      partialize: (s) => ({ plan: s.plan }),
      merge: (persisted, current) => {
        try {
          const p = (persisted as { plan?: unknown })?.plan;
          return p ? { ...current, plan: parseFloorPlan(p) } : current;
        } catch {
          return current; // corrupt storage → fall back to sample
        }
      },
    },
  ),
);
