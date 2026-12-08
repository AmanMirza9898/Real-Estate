import type { FloorPlan, Point, Wall } from "@/types/plan";
import { closestPointOnSegment, wallDir, wallLength, wallLeftNormal } from "./geometry";

export type SnapKind = "vertex" | "wall" | "grid" | "free";

export interface SnapResult {
  p: Point;
  kind: SnapKind;
}

export function snapToGrid(p: Point, grid: number): Point {
  return { x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid };
}

/** Lock `p` to the horizontal or vertical axis through `from`, whichever is closer. */
export function orthoLock(from: Point, p: Point): Point {
  return Math.abs(p.x - from.x) >= Math.abs(p.y - from.y) ? { x: p.x, y: from.y } : { x: from.x, y: p.y };
}

function vertices(plan: FloorPlan): Point[] {
  const out: Point[] = [];
  for (const w of plan.walls) out.push(w.start, w.end);
  return out;
}

/**
 * Snap a pointer position for wall drawing. Priority:
 * existing wall corner → point on an existing wall → grid.
 * With `from` + `ortho`, the result is kept on a 0°/90° line from `from`.
 */
export function snapPoint(
  plan: FloorPlan,
  raw: Point,
  opts: { grid: number; tol: number; from?: Point | null; ortho: boolean; gridOn: boolean },
): SnapResult {
  const { grid, tol, from, ortho, gridOn } = opts;
  const locked = (q: Point) => (from && ortho ? orthoLock(from, q) : q);
  const onAxis = (q: Point) => !from || !ortho || Math.abs(q.x - from.x) < 0.02 || Math.abs(q.y - from.y) < 0.02;

  // 1. existing corners
  let best: Point | null = null;
  let bestD = tol;
  for (const v of vertices(plan)) {
    const d = Math.hypot(v.x - raw.x, v.y - raw.y);
    if (d < bestD && onAxis(v)) {
      best = v;
      bestD = d;
    }
  }
  if (best) return { p: { ...best }, kind: "vertex" };

  // 2. along an existing wall (T-junctions)
  const base = locked(raw);
  for (const w of plan.walls) {
    const c = closestPointOnSegment(base, w.start, w.end);
    if (Math.hypot(c.x - base.x, c.y - base.y) < tol * 0.8) {
      let q = c;
      // keep ortho: intersect the locked axis with the wall instead of projecting freely
      if (from && ortho) {
        const horizontalAxis = Math.abs(base.y - from.y) < 1e-6;
        const d = wallDir(w);
        if (horizontalAxis && Math.abs(d.y) > 1e-3) {
          const t = (from.y - w.start.y) / d.y;
          q = { x: w.start.x + d.x * t, y: from.y };
        } else if (!horizontalAxis && Math.abs(d.x) > 1e-3) {
          const t = (from.x - w.start.x) / d.x;
          q = { x: from.x, y: w.start.y + d.y * t };
        } else continue;
        const len = wallLength(w);
        const along = (q.x - w.start.x) * d.x + (q.y - w.start.y) * d.y;
        if (along < 0 || along > len) continue;
      }
      return { p: q, kind: "wall" };
    }
  }

  // 3. grid
  if (gridOn) {
    const g = snapToGrid(raw, grid);
    return { p: locked(g), kind: "grid" };
  }
  return { p: base, kind: "free" };
}

export interface WallHit {
  wall: Wall;
  dist: number;
  /** Along-wall distance of the projection from the wall start. */
  along: number;
  side: "left" | "right";
}

/** Nearest wall to `p` within `maxDist` (measured from the wall's face). */
export function nearestWall(plan: FloorPlan, p: Point, maxDist: number): WallHit | null {
  let best: WallHit | null = null;
  for (const w of plan.walls) {
    const len = wallLength(w);
    if (len < 0.1) continue;
    const c = closestPointOnSegment(p, w.start, w.end);
    const dist = Math.max(0, Math.hypot(p.x - c.x, p.y - c.y) - w.thickness / 2);
    if (dist > maxDist || (best && dist >= best.dist)) continue;
    const d = wallDir(w);
    const along = (c.x - w.start.x) * d.x + (c.y - w.start.y) * d.y;
    const n = wallLeftNormal(w);
    const side = (p.x - c.x) * n.x + (p.y - c.y) * n.y >= 0 ? "left" : "right";
    best = { wall: w, dist, along, side };
  }
  return best;
}
