import type { FloorPlan, FurnitureItem, FurnitureKind } from "@/types/plan";
import type { Bounds } from "./geometry";
import { doorCenter } from "./geometry";
import { footprint } from "./furniture";
import type { RoomLayout } from "./rooms";

/**
 * Find a free spot for a new piece inside a room: inside the walls, clear of
 * door swings, not overlapping any existing furniture. Pieces that normally
 * stand against a wall (bed, wardrobe, TV unit, counters…) are pushed back
 * against one, facing into the room; decor goes to corners; tables go central.
 */

type Placement = "wall" | "corner" | "centre";

const PLACEMENT: Partial<Record<FurnitureKind, Placement>> = {
  plant: "corner",
  floorLamp: "corner",
  coffeeTable: "centre",
  rug: "centre",
  diningSet: "centre",
  diningSet6: "centre",
  cafeTable: "centre",
  chair: "centre",
  armchair: "corner",
  showerHead: "wall",
};
const placementOf = (k: FurnitureKind): Placement => PLACEMENT[k] ?? "wall";

/** Rugs lie on the floor: other pieces may stand on them. */
const isFloorLayer = (k: FurnitureKind) => k === "rug";

interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** World-space axis-aligned box of an item's footprint. */
export function itemBox(it: FurnitureItem): Box {
  const fp = footprint(it);
  const c = Math.cos(it.rot);
  const s = Math.sin(it.rot);
  const pts = [
    [fp.cx - fp.w / 2, fp.cz - fp.d / 2],
    [fp.cx + fp.w / 2, fp.cz - fp.d / 2],
    [fp.cx - fp.w / 2, fp.cz + fp.d / 2],
    [fp.cx + fp.w / 2, fp.cz + fp.d / 2],
  ].map(([lx, lz]) => ({ x: it.x + lx * c + lz * s, y: it.y - lx * s + lz * c }));
  return {
    minX: Math.min(...pts.map((p) => p.x)),
    maxX: Math.max(...pts.map((p) => p.x)),
    minY: Math.min(...pts.map((p) => p.y)),
    maxY: Math.max(...pts.map((p) => p.y)),
  };
}

const overlaps = (a: Box, b: Box, gap = 0) =>
  a.minX < b.maxX + gap && a.maxX > b.minX - gap && a.minY < b.maxY + gap && a.maxY > b.minY - gap;

const insideRoom = (a: Box, b: Bounds, m: number) =>
  a.minX >= b.minX + m && a.maxX <= b.maxX - m && a.minY >= b.minY + m && a.maxY <= b.maxY - m;

/** Floor area each door needs to swing / be walked through. */
function doorZones(plan: FloorPlan): Box[] {
  const out: Box[] = [];
  for (const d of plan.doors) {
    const c = doorCenter(plan, d);
    if (!c) continue;
    const r = d.width * 0.55 + 0.6;
    out.push({ minX: c.x - r, maxX: c.x + r, minY: c.y - r, maxY: c.y + r });
  }
  return out;
}

const ROTATIONS = [0, Math.PI / 2, Math.PI, -Math.PI / 2];

/** Walking space kept free in front of a piece (wardrobe doors, desk chair, sofa legroom…). */
const FRONT_CLEAR = 1.5;

/** The item's box grown towards its front by `by` ft (front = local +z). */
function withFront(it: FurnitureItem, box: Box, by: number): Box {
  const fx = Math.sin(it.rot);
  const fy = Math.cos(it.rot);
  return {
    minX: box.minX + Math.min(0, fx * by),
    maxX: box.maxX + Math.max(0, fx * by),
    minY: box.minY + Math.min(0, fy * by),
    maxY: box.maxY + Math.max(0, fy * by),
  };
}

const needsFront = (k: FurnitureKind) => placementOf(k) === "wall" && k !== "showerHead" && k !== "shower";

export interface SpotResult {
  item: FurnitureItem;
  /** False when the room is too full: the piece was dropped in the middle instead. */
  fits: boolean;
  /** True when a resizable piece (wardrobe, counter, sofa…) was made narrower to fit. */
  shrunk?: boolean;
}

/** Kinds whose width can sensibly shrink to fit (wardrobe 6 ft → 4.5 ft, …). */
const RESIZABLE: FurnitureKind[] = ["wardrobe", "counter", "counterHob", "counterSink", "sofa3", "tvUnit", "rug"];

/**
 * Free spot for a new piece; if a resizable piece doesn't fit, retry it a bit
 * narrower before giving up.
 */
export function findFreeSpot(
  plan: FloorPlan,
  layout: RoomLayout,
  base: Omit<FurnitureItem, "x" | "y" | "rot">,
  existing: FurnitureItem[],
): SpotResult {
  const first = findSpot(plan, layout, base, existing);
  if (first.fits || base.w === undefined || !RESIZABLE.includes(base.kind)) return first;
  for (const k of [0.8, 0.65, 0.5]) {
    const w = Math.round(base.w * k * 2) / 2;
    if (w < 3) break;
    const r = findSpot(plan, layout, { ...base, w }, existing);
    if (r.fits) return { ...r, shrunk: true };
  }
  return first;
}

function findSpot(
  plan: FloorPlan,
  layout: RoomLayout,
  base: Omit<FurnitureItem, "x" | "y" | "rot">,
  existing: FurnitureItem[],
): SpotResult {
  const b = layout.bounds;
  const kind = base.kind;
  const mode = placementOf(kind);
  const floorLayer = isFloorLayer(kind);
  const solid = existing.filter((f) => !floorLayer && !isFloorLayer(f.kind));
  const obstacles = solid.map(itemBox);
  // Keep-clear zones in front of existing pieces (a new piece must not block them).
  const fronts = solid.filter((f) => needsFront(f.kind)).map((f) => withFront(f, itemBox(f), FRONT_CLEAR));
  const doors = doorZones(plan);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const STEP = 0.25;
  const EDGE = 0.08; // gap left to the wall face

  const search = (strict: boolean) => {
    let best: { item: FurnitureItem; score: number } | null = null;

    // Try the room's natural facing first, so ties prefer it.
    const rots = [layout.rotation, ...ROTATIONS.filter((r) => Math.abs(Math.sin((r - layout.rotation) / 2)) > 1e-3)];

    for (const rot of rots) {
      const probe: FurnitureItem = { ...base, x: 0, y: 0, rot };
      const rel = itemBox(probe); // box relative to the item origin
      // Back direction of the piece in plan coordinates (local −z).
      const bx = Math.round(-Math.sin(rot));
      const by = Math.round(-Math.cos(rot));

      for (let x = b.minX - rel.minX + EDGE; x <= b.maxX - rel.maxX - EDGE + 1e-6; x += STEP) {
        for (let y = b.minY - rel.minY + EDGE; y <= b.maxY - rel.maxY - EDGE + 1e-6; y += STEP) {
          const box: Box = { minX: x + rel.minX, maxX: x + rel.maxX, minY: y + rel.minY, maxY: y + rel.maxY };
          if (!insideRoom(box, b, EDGE - 1e-6)) continue;
          if (!floorLayer && doors.some((d) => overlaps(box, d))) continue;
          if (obstacles.some((o) => overlaps(box, o, 0.25))) continue;
          if (!floorLayer && fronts.some((o) => overlaps(box, o))) continue;
          if (needsFront(kind)) {
            const mine = withFront(probe, box, FRONT_CLEAR);
            const clear = { minX: mine.minX, maxX: mine.maxX, minY: mine.minY, maxY: mine.maxY };
            if (obstacles.some((o) => overlaps(clear, o, 0.05))) continue;
          // The walking space in front must be inside the room (so it never faces a wall).
          if (!insideRoom(clear, b, -0.01)) continue;
          }

          const gapL = box.minX - b.minX;
          const gapR = b.maxX - box.maxX;
          const gapT = box.minY - b.minY;
          const gapB = b.maxY - box.maxY;
          const mx = (box.minX + box.maxX) / 2;
          const my = (box.minY + box.maxY) / 2;
          let score: number;
          if (mode === "wall") {
            // Gap behind the piece (its back should touch a wall) + stay centred along that wall.
            const back = bx === -1 ? gapL : bx === 1 ? gapR : by === -1 ? gapT : gapB;
            if (strict && back > EDGE + 0.3) continue; // must stand against a wall
            const along = bx !== 0 ? Math.abs(my - cy) : Math.abs(mx - cx);
            score = back * 10 + along * 0.15;
          } else if (mode === "corner") {
            score = Math.min(gapL, gapR) + Math.min(gapT, gapB);
          } else {
            score = Math.hypot(mx - cx, my - cy);
          }
          // Prefer the room's natural orientation a little.
          if (rot !== layout.rotation) score += 0.3;
          if (!best || score < best.score) best = { item: { ...probe, x, y }, score };
        }
      }
    }

    return best;
  };

  // Wall pieces: first insist on a wall; if no wall has room, any free floor spot.
  const best = search(mode === "wall") ?? (mode === "wall" ? search(false) : null);

  if (best) {
    const r = (v: number) => Math.round(v * 100) / 100;
    return { item: { ...best.item, x: r(best.item.x), y: r(best.item.y) }, fits: true };
  }
  return { item: { ...base, x: cx, y: cy, rot: layout.rotation }, fits: false };
}
