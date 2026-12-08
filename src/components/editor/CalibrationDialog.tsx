"use client";

import { useState } from "react";
import { Ruler } from "lucide-react";
import type { Point } from "@/types/plan";
import { useBackgroundStore } from "@/store/useBackgroundStore";
import { useEditorStore } from "@/store/useEditorStore";
import { useProjectStore } from "@/store/useProjectStore";
import { scalePlan } from "@/lib/planOps";

/** Asks for the real length between the two clicked points and rescales the image. */
export default function CalibrationDialog({ a, b }: { a: Point; b: Point }) {
  const measured = Math.hypot(b.x - a.x, b.y - a.y);
  const [ft, setFt] = useState("");
  const [inch, setInch] = useState("");
  const real = (parseFloat(ft) || 0) + (parseFloat(inch) || 0) / 12;

  const apply = () => {
    if (real <= 0 || measured <= 0) return;
    useBackgroundStore.getState().calibrate(a, measured, real);
    // Walls traced/detected on the image must scale with it.
    const k = real / measured;
    if (useProjectStore.getState().plan.walls.length) useProjectStore.getState().commit((p) => scalePlan(p, a, k));
    const ed = useEditorStore.getState();
    ed.setCalib([]);
    ed.setTool("select");
    ed.requestFit();
  };

  return (
    <div className="absolute left-1/2 top-3 z-10 w-[min(22rem,calc(100%-1rem))] -translate-x-1/2 rounded-xl bg-white p-3 shadow-xl ring-1 ring-pink-200">
      <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-slate-800">
        <Ruler className="h-4 w-4 text-pink-600" /> Real length of this line?
      </div>
      <p className="mb-2 text-[11px] text-slate-500">
        Look at the dimension written on your plan for this wall (e.g. 12′-6″). The image and the walls will be resized to match.
      </p>
      <form
        className="flex items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <input
          autoFocus
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          placeholder="12"
          value={ft}
          onChange={(e) => setFt(e.target.value)}
          className="w-16 rounded-md border border-slate-200 px-2 py-1.5 text-sm focus:border-pink-400 focus:outline-none"
        />
        <span className="text-xs text-slate-500">ft</span>
        <input
          type="number"
          inputMode="decimal"
          min={0}
          max={11.99}
          step="any"
          placeholder="0"
          value={inch}
          onChange={(e) => setInch(e.target.value)}
          className="w-14 rounded-md border border-slate-200 px-2 py-1.5 text-sm focus:border-pink-400 focus:outline-none"
        />
        <span className="text-xs text-slate-500">in</span>
        <button type="submit" disabled={real <= 0} className="ml-auto rounded-md bg-pink-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-pink-700 disabled:opacity-40">
          Apply
        </button>
        <button type="button" onClick={() => useEditorStore.getState().setCalib([])} className="rounded-md px-2 py-1.5 text-xs text-slate-500 hover:bg-slate-100">
          Redo
        </button>
      </form>
    </div>
  );
}
