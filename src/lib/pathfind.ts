import type { Point } from "@/types/plan";
import { closestPointOnSegment, type Bounds, type CollisionSegment } from "./geometry";

/**
 * Grid A* through the plan for the auto tour, so the camera walks through
 * doorways instead of through walls.
 */

const CELL = 0.5; // ft

export interface NavGrid {
  minX: number;
  minY: number;
  cols: number;
  rows: number;
  blocked: Uint8Array;
}

export function buildNavGrid(bounds: Bounds, segs: CollisionSegment[], clearance: number): NavGrid {
  const pad = 3;
  const minX = bounds.minX - pad;
  const minY = bounds.minY - pad;
  const cols = Math.ceil((bounds.maxX - bounds.minX + pad * 2) / CELL);
  const rows = Math.ceil((bounds.maxY - bounds.minY + pad * 2) / CELL);
  const blocked = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = { x: minX + (c + 0.5) * CELL, y: minY + (r + 0.5) * CELL };
      for (const s of segs) {
        const q = closestPointOnSegment(p, s.a, s.b);
        if (Math.hypot(p.x - q.x, p.y - q.y) < s.halfThickness + clearance) {
          blocked[r * cols + c] = 1;
          break;
        }
      }
    }
  }
  return { minX, minY, cols, rows, blocked };
}

const toCell = (g: NavGrid, p: Point) => ({
  c: Math.max(0, Math.min(g.cols - 1, Math.floor((p.x - g.minX) / CELL))),
  r: Math.max(0, Math.min(g.rows - 1, Math.floor((p.y - g.minY) / CELL))),
});
const toPoint = (g: NavGrid, c: number, r: number): Point => ({ x: g.minX + (c + 0.5) * CELL, y: g.minY + (r + 0.5) * CELL });
const isFree = (g: NavGrid, c: number, r: number) => c >= 0 && r >= 0 && c < g.cols && r < g.rows && !g.blocked[r * g.cols + c];

/** Nearest walkable cell (spiral search), for start/goal points that sit too close to a wall. */
function nearestFree(g: NavGrid, c: number, r: number): { c: number; r: number } | null {
  if (isFree(g, c, r)) return { c, r };
  for (let rad = 1; rad < 12; rad++) {
    let best: { c: number; r: number; d: number } | null = null;
    for (let dr = -rad; dr <= rad; dr++)
      for (let dc = -rad; dc <= rad; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad || !isFree(g, c + dc, r + dr)) continue;
        const d = dc * dc + dr * dr;
        if (!best || d < best.d) best = { c: c + dc, r: r + dr, d };
      }
    if (best) return best;
  }
  return null;
}

/** Straight line between two points stays on walkable cells? */
function lineOfSight(g: NavGrid, a: Point, b: Point): boolean {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.ceil(len / (CELL * 0.4));
  for (let i = 1; i < n; i++) {
    const p = { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n };
    const { c, r } = toCell(g, p);
    if (!isFree(g, c, r)) return false;
  }
  return true;
}

/** Walkable polyline from a to b (inclusive), or null if b can't be reached. */
export function findPath(g: NavGrid, a: Point, b: Point): Point[] | null {
  const s0 = toCell(g, a);
  const t0 = toCell(g, b);
  const s = nearestFree(g, s0.c, s0.r);
  const t = nearestFree(g, t0.c, t0.r);
  if (!s || !t) return null;

  const N = g.cols * g.rows;
  const gScore = new Float32Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const start = s.r * g.cols + s.c;
  const goal = t.r * g.cols + t.c;
  gScore[start] = 0;
  const h = (i: number) => Math.hypot((i % g.cols) - t.c, Math.floor(i / g.cols) - t.r);
  // Small binary heap of [f, index].
  const heap: [number, number][] = [[h(start), start]];
  const push = (e: [number, number]) => {
    heap.push(e);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };

  const DIRS = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
  ];
  let found = false;
  while (heap.length) {
    const [, cur] = pop();
    if (closed[cur]) continue;
    if (cur === goal) {
      found = true;
      break;
    }
    closed[cur] = 1;
    const cc = cur % g.cols;
    const cr = Math.floor(cur / g.cols);
    for (const [dc, dr, cost] of DIRS) {
      const nc = cc + dc;
      const nr = cr + dr;
      if (!isFree(g, nc, nr)) continue;
      if (dc && dr && (!isFree(g, cc + dc, cr) || !isFree(g, cc, cr + dr))) continue; // no corner cutting
      const ni = nr * g.cols + nc;
      const ng = gScore[cur] + cost;
      if (ng < gScore[ni]) {
        gScore[ni] = ng;
        came[ni] = cur;
        push([ng + h(ni), ni]);
      }
    }
  }
  if (!found) return null;

  const cells: Point[] = [];
  for (let i = goal; i !== -1; i = came[i]) cells.push(toPoint(g, i % g.cols, Math.floor(i / g.cols)));
  cells.reverse();
  const raw = [a, ...cells, b];

  // String-pull: skip intermediate points that are in direct sight.
  const out: Point[] = [raw[0]];
  let i = 0;
  while (i < raw.length - 1) {
    let j = raw.length - 1;
    while (j > i + 1 && !lineOfSight(g, raw[i], raw[j])) j--;
    out.push(raw[j]);
    i = j;
  }
  return out;
}
