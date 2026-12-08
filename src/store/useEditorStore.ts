"use client";

import { create } from "zustand";
import type { Point, RoomType } from "@/types/plan";
import type { Selection } from "@/lib/planOps";

export type Tool = "select" | "wall" | "door" | "window" | "room" | "delete" | "calibrate" | "moveImage";

export type Layout = "split" | "2d" | "3d";

interface EditorState {
  tool: Tool;
  selection: Selection | null;
  roomType: RoomType;
  gridOn: boolean;
  ortho: boolean;
  layout: Layout;
  /** Calibration clicks (plan ft) while the calibrate tool is active. */
  calib: Point[];
  /** Bumped to ask the canvas to fit everything into view. */
  fitNonce: number;
  /** Banner shown after an upload. */
  notice: { kind: "success" | "warn" | "error"; text: string } | null;
  busy: boolean;

  setTool: (t: Tool) => void;
  select: (s: Selection | null) => void;
  setRoomType: (t: RoomType) => void;
  toggleGrid: () => void;
  toggleOrtho: () => void;
  setLayout: (l: Layout) => void;
  setCalib: (pts: Point[]) => void;
  requestFit: () => void;
  setNotice: (n: EditorState["notice"]) => void;
  setBusy: (b: boolean) => void;
}

export const useEditorStore = create<EditorState>()((set) => ({
  tool: "select",
  selection: null,
  roomType: "bedroom",
  gridOn: true,
  ortho: true,
  layout: "split",
  calib: [],
  fitNonce: 0,
  notice: null,
  busy: false,

  setTool: (tool) => set((s) => ({ tool, calib: [], selection: tool === "select" ? s.selection : null })),
  select: (selection) => set({ selection }),
  setRoomType: (roomType) => set({ roomType }),
  toggleGrid: () => set((s) => ({ gridOn: !s.gridOn })),
  toggleOrtho: () => set((s) => ({ ortho: !s.ortho })),
  setLayout: (layout) => set({ layout }),
  setCalib: (calib) => set({ calib }),
  requestFit: () => set((s) => ({ fitNonce: s.fitNonce + 1 })),
  setNotice: (notice) => set({ notice }),
  setBusy: (busy) => set({ busy }),
}));
