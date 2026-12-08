"use client";

import { emptyPlan } from "@/types/plan";
import { useProjectStore } from "@/store/useProjectStore";
import { useEditorStore } from "@/store/useEditorStore";
import { loadImageFile, useBackgroundStore } from "@/store/useBackgroundStore";
import { detectFloorPlan } from "./autoDetect";
import { clampOpenings } from "./planOps";
import { readPlanText, type OcrLine } from "./ocr";
import { applyPlanText } from "./planText";

/**
 * One-click flow: image → auto-detected walls/doors/rooms → 3D.
 * The image stays underneath as a faint reference so mistakes are easy to fix.
 * Everything is undoable (Ctrl+Z restores the previous plan).
 */
export async function importNakshaImage(file: File): Promise<void> {
  const ed = useEditorStore.getState();
  ed.setBusy(true);
  ed.setNotice(null);
  try {
    const img = await loadImageFile(file);
    // OCR runs in a worker, in parallel with wall detection.
    const ocr: Promise<OcrLine[] | null> = readPlanText(file, img.width).catch((e) => {
      console.warn("Naksha3D: could not read text on the plan", e);
      return null;
    });
    // Let the spinner paint before the (synchronous) image analysis runs.
    await new Promise((r) => setTimeout(r, 30));
    const result = await detectFloorPlan(img.dataUrl, img.width);
    const project = useProjectStore.getState();
    const meta = project.plan.meta;
    let ftPerPx = result.ftPerPx;
    let textInfo = "";
    let calibrated = false;
    let summary = result.message;

    if (result.ok) {
      let plan = clampOpenings({
        ...emptyPlan(),
        meta,
        walls: result.walls,
        doors: result.doors,
        windows: result.windows,
        rooms: result.rooms,
      });
      const lines = await ocr;
      if (lines?.length) {
        const t = applyPlanText(plan, lines, ftPerPx);
        plan = clampOpenings(t.plan);
        ftPerPx *= t.scale;
        calibrated = t.sizesUsed > 0;
        if (t.named) textInfo += ` Read ${t.named} room name${t.named > 1 ? "s" : ""} from the plan.`;
        if (calibrated) textInfo += " Size set from the dimensions written on it.";
      }
      const n = (c: number, w: string) => `${c} ${w}${c === 1 ? "" : "s"}`;
      summary = `Found ${n(plan.walls.length, "wall")}, ${n(plan.doors.length, "door")}, ${n(plan.windows.length, "window")} and ${n(plan.rooms.length, "room")}.`;
      project.loadPlan(plan);
    } else {
      project.loadPlan({ ...emptyPlan(), meta });
    }

    useBackgroundStore.getState().setBackground({
      ...img,
      scale: ftPerPx,
      x: 0,
      y: 0,
      opacity: result.ok ? 0.35 : 0.6,
      visible: true,
      calibrated,
    });

    const e = useEditorStore.getState();
    e.select(null);
    if (e.layout === "3d") e.setLayout("split");
    e.requestFit();
    if (result.ok) {
      e.setTool("select");
      e.setNotice({
        kind: "success",
        text: `3D ready! ${summary}${textInfo} ${
          calibrated ? "" : "Size looks off? Press “Scale” and enter one wall's real length. "
        }Wrong room name? Click the label to change it.`,
      });
    } else {
      e.setTool("calibrate");
      e.setNotice({
        kind: "warn",
        text: `${result.message} This happens with photos, coloured or hand-drawn plans. Set the scale (click both ends of a wall), then trace walls with the Wall tool.`,
      });
    }
  } catch (err) {
    useEditorStore.getState().setNotice({ kind: "error", text: (err as Error).message });
  } finally {
    useEditorStore.getState().setBusy(false);
  }
}
