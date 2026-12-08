import type { Door, FloorPlan, Point, Room, Wall, WallSide, WindowEl } from "@/types/plan";

export const EPS = 1e-6;

export function uid(prefix = "id"): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function wallLength(w: Wall): number {
  return Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);
}

/** Unit direction vector start → end. */
export function wallDir(w: Wall): Point {
  const len = wallLength(w) || 1;
  return { x: (w.end.x - w.start.x) / len, y: (w.end.y - w.start.y) / len };
}

/** Normal pointing to the LEFT of start → end (screen coordinates, y down). */
export function wallLeftNormal(w: Wall): Point {
  const d = wallDir(w);
  return { x: d.y, y: -d.x };
}

/** Rotation about world Y that maps local +X onto the wall direction. */
export function wallYRotation(w: Wall): number {
  return -Math.atan2(w.end.y - w.start.y, w.end.x - w.start.x);
}

export function pointOnWall(w: Wall, offset: number): Point {
  const d = wallDir(w);
  return { x: w.start.x + d.x * offset, y: w.start.y + d.y * offset };
}

export function formatFeet(ft: number): string {
  return `${(Math.round(ft * 10) / 10).toFixed(1)} ft`;
}

// ---------------------------------------------------------------------------
// Openings → wall pieces
// ---------------------------------------------------------------------------

export interface Opening {
  kind: "door" | "window";
  id: string;
  /** Along-wall distance from wall start (not including corner extension). */
  from: number;
  to: number;
  /** Vertical extent of the hole. */
  bottom: number;
  top: number;
}

export function openingsForWall(plan: FloorPlan, wall: Wall): Opening[] {
  const len = wallLength(wall);
  const list: Opening[] = [];
  const clamp = (v: number) => Math.max(0, Math.min(len, v));
  for (const d of plan.doors) {
    if (d.wallId !== wall.id) continue;
    list.push({
      kind: "door",
      id: d.id,
      from: clamp(d.offset - d.width / 2),
      to: clamp(d.offset + d.width / 2),
      bottom: 0,
      top: Math.min(d.height, wall.height),
    });
  }
  for (const w of plan.windows) {
    if (w.wallId !== wall.id) continue;
    list.push({
      kind: "window",
      id: w.id,
      from: clamp(w.offset - w.width / 2),
      to: clamp(w.offset + w.width / 2),
      bottom: Math.min(w.sillHeight, wall.height),
      top: Math.min(w.sillHeight + w.height, wall.height),
    });
  }
  return list.filter((o) => o.to - o.from > EPS).sort((a, b) => a.from - b.from);
}

/** A solid box of wall, in wall-local coordinates (x along the wall from its start). */
export interface WallPiece {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * Split a wall into solid boxes around its openings. Each wall is extended by
 * half its thickness at both ends so corners and T-junctions close cleanly.
 */
export function wallPieces(wall: Wall, openings: Opening[]): WallPiece[] {
  const len = wallLength(wall);
  const ext = wall.thickness / 2;
  const H = wall.height;
  const pieces: WallPiece[] = [];
  let cursor = -ext;
  for (const o of openings) {
    if (o.from > cursor + EPS) pieces.push({ x0: cursor, x1: o.from, y0: 0, y1: H });
    if (o.bottom > EPS) pieces.push({ x0: o.from, x1: o.to, y0: 0, y1: o.bottom });
    if (o.top < H - EPS) pieces.push({ x0: o.from, x1: o.to, y0: o.top, y1: H });
    cursor = Math.max(cursor, o.to);
  }
  if (len + ext > cursor + EPS) pieces.push({ x0: cursor, x1: len + ext, y0: 0, y1: H });
  return pieces;
}

// ---------------------------------------------------------------------------
// Collision (first-person walkthrough)
// ---------------------------------------------------------------------------

export interface CollisionSegment {
  a: Point;
  b: Point;
  halfThickness: number;
}

/** Walls minus door openings (windows stay solid). */
export function collisionSegments(plan: FloorPlan): CollisionSegment[] {
  const out: CollisionSegment[] = [];
  for (const wall of plan.walls) {
    const len = wallLength(wall);
    if (len < EPS) continue;
    const doors = openingsForWall(plan, wall).filter((o) => o.kind === "door");
    let cursor = 0;
    const push = (s: number, e: number) => {
      if (e - s > EPS) {
        out.push({ a: pointOnWall(wall, s), b: pointOnWall(wall, e), halfThickness: wall.thickness / 2 });
      }
    };
    for (const d of doors) {
      push(cursor, d.from);
      cursor = Math.max(cursor, d.to);
    }
    push(cursor, len);
  }
  return out;
}

export function closestPointOnSegment(p: Point, a: Point, b: Point): Point {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < EPS) return { ...a };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq));
  return { x: a.x + abx * t, y: a.y + aby * t };
}

/** Push a circle (player) out of all wall segments. Returns the resolved position. */
export function resolveCollisions(p: Point, radius: number, segs: CollisionSegment[]): Point {
  let pos = { ...p };
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (const s of segs) {
      const c = closestPointOnSegment(pos, s.a, s.b);
      const dx = pos.x - c.x;
      const dy = pos.y - c.y;
      const dist = Math.hypot(dx, dy);
      const min = radius + s.halfThickness;
      if (dist < min) {
        if (dist < EPS) continue;
        const push = (min - dist) / dist;
        pos = { x: pos.x + dx * push, y: pos.y + dy * push };
        moved = true;
      }
    }
    if (!moved) break;
  }
  return pos;
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export function boundsCenter(b: Bounds): Point {
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

/** Bounding box of a set of walls, including their thickness. */
export function planBounds(walls: Wall[], filter?: (w: Wall) => boolean): Bounds | null {
  const list = filter ? walls.filter(filter) : walls;
  if (!list.length) return null;
  const b: Bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const w of list) {
    const t = w.thickness / 2;
    for (const p of [w.start, w.end]) {
      b.minX = Math.min(b.minX, p.x - t);
      b.maxX = Math.max(b.maxX, p.x + t);
      b.minY = Math.min(b.minY, p.y - t);
      b.maxY = Math.max(b.maxY, p.y + t);
    }
  }
  return b;
}

/** Distance along a ray to the inner face of the first wall it hits. */
export function castRay(origin: Point, dir: Point, walls: Wall[], maxDist: number): number {
  let best = maxDist;
  for (const w of walls) {
    const sx = w.end.x - w.start.x;
    const sy = w.end.y - w.start.y;
    const denom = dir.x * sy - dir.y * sx;
    if (Math.abs(denom) < EPS) continue; // parallel
    const qx = w.start.x - origin.x;
    const qy = w.start.y - origin.y;
    const t = (qx * sy - qy * sx) / denom;
    const u = (qx * dir.y - qy * dir.x) / denom;
    if (t <= EPS || u < -0.01 || u > 1.01) continue;
    // Convert centre-line distance to inner-face distance.
    const len = Math.hypot(sx, sy);
    const cos = Math.abs((dir.x * -sy + dir.y * sx) / len);
    const face = t - w.thickness / 2 / Math.max(cos, 0.2);
    if (face < best) best = face;
  }
  return best;
}

/**
 * Auto-detect a room's rectangular extents by casting rays from its label
 * point to the nearest walls on each side. Works for drawn plans too.
 */
/**
 * Interior bounds around p. Each direction casts a few parallel rays and keeps the nearest
 * wall, so a single door/window gap (or a split wall) doesn't let the measurement escape.
 * `missed` is true when some direction hits nothing at all (p is outside the building).
 */
export function boundsAround(p: Point, walls: Wall[], max = 200): { bounds: Bounds; missed: boolean } {
  const raw = (dx: number, dy: number, o = 0) =>
    castRay({ x: p.x + (dy ? o : 0), y: p.y + (dx ? o : 0) }, { x: dx, y: dy }, walls, max);
  const r0 = raw(1, 0), l0 = raw(-1, 0), d0 = raw(0, 1), u0 = raw(0, -1);
  // Offsets stay inside the room: at most 40% of the perpendicular extent.
  const spanX = Math.min(r0, l0, 50), spanY = Math.min(d0, u0, 50);
  const near = (dx: number, dy: number, first: number) => {
    const lim = Math.min(2.4, 0.8 * (dx ? spanY : spanX));
    let best = first;
    for (const f of [-1, 1, -0.5, 0.5]) best = Math.min(best, raw(dx, dy, f * lim));
    return best;
  };
  const r = near(1, 0, r0), l = near(-1, 0, l0), d = near(0, 1, d0), u = near(0, -1, u0);
  const missed = [r, l, d, u].some((v) => v >= max);
  const FALLBACK = 5; // open side
  const f = (v: number) => (v >= max ? FALLBACK : Math.max(v, 0.5));
  return { bounds: { minX: p.x - f(l), maxX: p.x + f(r), minY: p.y - f(u), maxY: p.y + f(d) }, missed };
}

export function computeRoomBounds(room: Room, walls: Wall[]): Bounds {
  return boundsAround(room.position, walls).bounds;
}

export function doorCenter(plan: FloorPlan, d: Door | WindowEl): Point | null {
  const wall = plan.walls.find((w) => w.id === d.wallId);
  return wall ? pointOnWall(wall, d.offset) : null;
}

/** How "busy" a side of the room is (doors heavily penalised, low windows slightly). */
export function sideScore(plan: FloorPlan, b: Bounds, side: WallSide): number {
  const tol = 1.2;
  const onSide = (p: Point) => {
    switch (side) {
      case "top":
        return Math.abs(p.y - b.minY) < tol && p.x > b.minX - tol && p.x < b.maxX + tol;
      case "bottom":
        return Math.abs(p.y - b.maxY) < tol && p.x > b.minX - tol && p.x < b.maxX + tol;
      case "left":
        return Math.abs(p.x - b.minX) < tol && p.y > b.minY - tol && p.y < b.maxY + tol;
      case "right":
        return Math.abs(p.x - b.maxX) < tol && p.y > b.minY - tol && p.y < b.maxY + tol;
    }
  };
  let score = 0;
  for (const d of plan.doors) {
    const c = doorCenter(plan, d);
    if (c && onSide(c)) score += 10;
  }
  for (const w of plan.windows) {
    const c = doorCenter(plan, w);
    if (c && onSide(c)) score += w.sillHeight < 5 ? 1 : 0.2;
  }
  return score;
}

export const OPPOSITE: Record<WallSide, WallSide> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};

/** World side that lies to the local RIGHT (+x) when facing away from `back`. */
export const LOCAL_RIGHT_OF: Record<WallSide, WallSide> = {
  top: "right",
  bottom: "left",
  left: "top",
  right: "bottom",
};

export const SIDE_ROTATION: Record<WallSide, number> = {
  top: 0,
  bottom: Math.PI,
  left: Math.PI / 2,
  right: -Math.PI / 2,
};

export function pickBackWall(plan: FloorPlan, room: Room, b: Bounds): WallSide {
  if (room.furnitureWall) return room.furnitureWall;
  const order: WallSide[] = ["top", "bottom", "left", "right"];
  let best: WallSide = "top";
  let bestScore = Infinity;
  for (const s of order) {
    const sc = sideScore(plan, b, s);
    if (sc < bestScore - EPS) {
      best = s;
      bestScore = sc;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Interactive doors & wall paint
// ---------------------------------------------------------------------------

/** A solid segment spanning a CLOSED door's opening, so the walkthrough can't pass through it. */
export function doorBlockSegment(plan: FloorPlan, door: Door): CollisionSegment | null {
  const wall = plan.walls.find((w) => w.id === door.wallId);
  if (!wall) return null;
  const len = wallLength(wall);
  const from = Math.max(0, door.offset - door.width / 2);
  const to = Math.min(len, door.offset + door.width / 2);
  if (to - from < EPS) return null;
  return { a: pointOnWall(wall, from), b: pointOnWall(wall, to), halfThickness: 0.12 };
}

export type PaintSide = "left" | "right";

/** Unit normal pointing out of the given face of a wall (plan coordinates). */
export function wallSideNormal(w: Wall, side: PaintSide): Point {
  const n = wallLeftNormal(w);
  return side === "left" ? n : { x: -n.x, y: -n.y };
}

export function insideBounds(p: Point, b: Bounds, margin = 0): boolean {
  return p.x > b.minX + margin && p.x < b.maxX - margin && p.y > b.minY + margin && p.y < b.maxY - margin;
}

/**
 * Every wall face that lines the given room interior. A face qualifies when
 * points just in front of it (sampled along the wall) sit inside the room,
 * right next to one of its edges.
 */
export function wallSidesFacingRoom(plan: FloorPlan, b: Bounds): { wallId: string; side: PaintSide }[] {
  const out: { wallId: string; side: PaintSide }[] = [];
  const SAMPLES = 24;
  for (const w of plan.walls) {
    const len = wallLength(w);
    if (len < EPS) continue;
    for (const side of ["left", "right"] as const) {
      const n = wallSideNormal(w, side);
      const off = w.thickness / 2 + 0.25;
      let hit = false;
      for (let i = 0; i <= SAMPLES && !hit; i++) {
        const c = pointOnWall(w, (len * i) / SAMPLES);
        const p = { x: c.x + n.x * off, y: c.y + n.y * off };
        if (!insideBounds(p, b, 0.12)) continue;
        const edge = Math.min(p.x - b.minX, b.maxX - p.x, p.y - b.minY, b.maxY - p.y);
        if (edge < 0.6) hit = true;
      }
      if (hit) out.push({ wallId: w.id, side });
    }
  }
  return out;
}
