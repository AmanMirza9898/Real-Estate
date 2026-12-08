"use client";

import { ArrowDown, ArrowUp, RotateCcw, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { moveInput, type MoveKey } from "@/lib/runtime";

function HoldButton({ k, label, children, className = "" }: { k: MoveKey; label: string; children: ReactNode; className?: string }) {
  const set = (v: boolean) => () => {
    moveInput[k] = v;
  };
  return (
    <button
      aria-label={label}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        moveInput[k] = true;
      }}
      onPointerUp={set(false)}
      onPointerCancel={set(false)}
      onLostPointerCapture={set(false)}
      onContextMenu={(e) => e.preventDefault()}
      className={`no-select flex h-14 w-14 touch-none items-center justify-center rounded-2xl bg-slate-900/55 text-white shadow-lg ring-1 ring-white/20 backdrop-blur active:bg-orange-500/90 ${className}`}
    >
      {children}
    </button>
  );
}

/** Forward / Back / Turn Left / Turn Right pad for phones (also usable with a mouse). */
export default function TouchControls() {
  return (
    <div className="pointer-events-auto grid grid-cols-3 grid-rows-2 gap-2">
      <div />
      <HoldButton k="forward" label="Move forward">
        <ArrowUp className="h-6 w-6" />
      </HoldButton>
      <div />
      <HoldButton k="turnLeft" label="Turn left">
        <RotateCcw className="h-6 w-6" />
      </HoldButton>
      <HoldButton k="back" label="Move back">
        <ArrowDown className="h-6 w-6" />
      </HoldButton>
      <HoldButton k="turnRight" label="Turn right">
        <RotateCw className="h-6 w-6" />
      </HoldButton>
    </div>
  );
}
