"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Point } from "@/types/plan";
import { safeLocalStorage } from "./useProjectStore";

/** Reference image (the broker's PNG/JPG floor plan) shown under the 2D editor. */
export interface PlanBackground {
  dataUrl: string;
  /** Pixel size of the stored (possibly downscaled) image. */
  width: number;
  height: number;
  /** Feet per image pixel. */
  scale: number;
  /** Plan position (ft) of the image's top-left corner. */
  x: number;
  y: number;
  opacity: number;
  visible: boolean;
  /** True once the user has calibrated the scale against a known length. */
  calibrated: boolean;
}

interface BackgroundState {
  bg: PlanBackground | null;
  setBackground: (bg: PlanBackground | null) => void;
  patch: (p: Partial<PlanBackground>) => void;
  /** Rescale so the distance a→b (currently `measured` ft) becomes `real` ft, keeping `a` fixed. */
  calibrate: (a: Point, measured: number, real: number) => void;
}

// Kept in its own storage key: the image is large and changes rarely, so wall
// edits (which save on every drag) never re-serialise it.
export const useBackgroundStore = create<BackgroundState>()(
  persist(
    (set) => ({
      bg: null,
      setBackground: (bg) => set({ bg }),
      patch: (p) => set((s) => (s.bg ? { bg: { ...s.bg, ...p } } : {})),
      calibrate: (a, measured, real) =>
        set((s) => {
          if (!s.bg || measured <= 0 || real <= 0) return {};
          const k = real / measured;
          return {
            bg: {
              ...s.bg,
              scale: s.bg.scale * k,
              x: a.x - (a.x - s.bg.x) * k,
              y: a.y - (a.y - s.bg.y) * k,
              calibrated: true,
            },
          };
        }),
    }),
    { name: "naksha3d-background", version: 1, storage: createJSONStorage(() => safeLocalStorage) },
  ),
);

const MAX_SIDE = 2400;

/** Read an image file, downscale it if huge, and return a compact data URL. */
export async function loadImageFile(file: File): Promise<{ dataUrl: string; width: number; height: number }> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose a PNG or JPG image.");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("This image could not be opened."));
      i.src = url;
    });
    const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.round(img.naturalWidth * k);
    const height = Math.round(img.naturalHeight * k);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff"; // flatten transparent PNGs onto white
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return { dataUrl: canvas.toDataURL("image/jpeg", 0.85), width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}
