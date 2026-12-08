import type { FloorPlan, FurnitureItem, FurnitureKind } from "@/types/plan";
import type { RoomLayout } from "./rooms";
import { roomLayouts } from "./rooms";

/**
 * Furniture is a flat list of items placed in plan coordinates. Rooms that
 * the user hasn't customised yet get an automatic layout; the first time any
 * piece is moved/added/removed, the automatic pieces are "materialised" into
 * plan.furniture so they become individually editable.
 */

export type FurnitureCategory = "Living" | "Bedroom" | "Dining" | "Kitchen" | "Bathroom" | "Decor & more";

export interface CatalogEntry {
  label: string;
  category: FurnitureCategory;
  /** Default params when added from the catalog. */
  defaults?: { w?: number; d?: number; v?: number };
  /** Hidden from the add menu (used only by auto layouts). */
  hidden?: boolean;
}

export const CATALOG: Record<FurnitureKind, CatalogEntry> = {
  sofaL: { label: "L-shaped sofa", category: "Living", defaults: { w: 7.5, d: 2.2 } },
  sofa3: { label: "3-seater sofa", category: "Living", defaults: { w: 7 } },
  armchair: { label: "Armchair", category: "Living" },
  tvUnit: { label: "TV unit", category: "Living", defaults: { w: 5.5 } },
  coffeeTable: { label: "Coffee table", category: "Living" },
  rug: { label: "Rug", category: "Living", defaults: { w: 6, d: 4.5 } },
  bed: { label: "Double bed", category: "Bedroom", defaults: { w: 6, d: 6.6 } },
  singleBed: { label: "Single bed", category: "Bedroom" },
  sideTable: { label: "Side table + lamp", category: "Bedroom" },
  wardrobe: { label: "Wardrobe", category: "Bedroom", defaults: { w: 6 } },
  dressingTable: { label: "Dressing table", category: "Bedroom" },
  studyDesk: { label: "Study desk", category: "Bedroom" },
  diningSet: { label: "Dining table (4)", category: "Dining", defaults: { v: 4 } },
  diningSet6: { label: "Dining table (6)", category: "Dining" },
  chair: { label: "Chair", category: "Dining" },
  counter: { label: "Kitchen counter", category: "Kitchen", defaults: { w: 4 } },
  counterHob: { label: "Counter + hob + chimney", category: "Kitchen", defaults: { w: 6, v: -0.18 } },
  counterSink: { label: "Counter + sink", category: "Kitchen", defaults: { w: 4 } },
  fridge: { label: "Fridge", category: "Kitchen" },
  wc: { label: "Toilet (WC)", category: "Bathroom" },
  basin: { label: "Wash basin + mirror", category: "Bathroom" },
  shower: { label: "Shower", category: "Bathroom", defaults: { w: 3 } },
  showerHead: { label: "Shower head", category: "Bathroom", hidden: true },
  washingMachine: { label: "Washing machine", category: "Bathroom" },
  utilitySink: { label: "Utility sink", category: "Bathroom" },
  plant: { label: "Plant", category: "Decor & more", defaults: { v: 1 } },
  bookshelf: { label: "Bookshelf", category: "Decor & more" },
  mandir: { label: "Pooja mandir", category: "Decor & more" },
  shoeRack: { label: "Shoe rack", category: "Decor & more" },
  floorLamp: { label: "Floor lamp", category: "Decor & more" },
  cafeTable: { label: "Round table", category: "Decor & more" },
};

export const FURNITURE_KINDS = Object.keys(CATALOG) as FurnitureKind[];

/** Footprint on the floor in the item's local frame: size + centre offset (front = +z). */
export function footprint(it: FurnitureItem): { w: number; d: number; cx: number; cz: number } {
  const w = it.w ?? CATALOG[it.kind].defaults?.w;
  const d = it.d ?? CATALOG[it.kind].defaults?.d;
  switch (it.kind) {
    case "bed":
      return { w: (w ?? 6) + 0.3, d: (d ?? 6.6) + 0.3, cx: 0, cz: -0.1 };
    case "singleBed":
      return { w: 3.3, d: 6.9, cx: 0, cz: -0.1 };
    case "sideTable":
      return { w: 1.5, d: 1.3, cx: 0, cz: 0 };
    case "wardrobe":
      return { w: w ?? 6, d: 2, cx: 0, cz: 0 };
    case "sofaL":
      return { w: w ?? 7.5, d: 3 + (d ?? 2.2), cx: 0, cz: (d ?? 2.2) / 2 };
    case "sofa3":
      return { w: w ?? 7, d: 3, cx: 0, cz: 0 };
    case "armchair":
      return { w: 2.8, d: 2.8, cx: 0, cz: 0 };
    case "tvUnit":
      return { w: (w ?? 5.5) + 1.5, d: 1.1, cx: 0, cz: 0 };
    case "coffeeTable":
      return { w: 3.6, d: 2, cx: 0, cz: 0 };
    case "rug":
      return { w: w ?? 6, d: d ?? 4.5, cx: 0, cz: 0 };
    case "chair":
      return { w: 1.5, d: 1.5, cx: 0, cz: 0 };
    case "diningSet":
    case "diningSet6": {
      const len = it.kind === "diningSet6" || it.v === 6 ? 6 : 4.5;
      return { w: 5.8, d: len, cx: 0, cz: 0 };
    }
    case "counter":
    case "counterHob":
    case "counterSink":
      return { w: w ?? 4, d: 2.1, cx: 0, cz: 0.05 };
    case "fridge":
      return { w: 2.3, d: 2.2, cx: 0, cz: 0 };
    case "wc":
      return { w: 1.4, d: 1.95, cx: 0, cz: -0.25 };
    case "basin":
      return { w: 1.8, d: 1.3, cx: 0, cz: 0 };
    case "shower":
      return { w: w ?? 3, d: w ?? 3, cx: 0, cz: 0 };
    case "showerHead":
      return { w: 0.8, d: 0.8, cx: 0, cz: 0 };
    case "washingMachine":
      return { w: 2, d: 2, cx: 0, cz: 0 };
    case "utilitySink":
      return { w: 2, d: 1.8, cx: 0, cz: 0 };
    case "plant": {
      const s = it.v ?? 1;
      return { w: 1.3 * s, d: 1.3 * s, cx: 0, cz: 0 };
    }
    case "bookshelf":
      return { w: 3, d: 1.2, cx: 0, cz: 0 };
    case "mandir":
      return { w: 2.4, d: 1.6, cx: 0, cz: 0 };
    case "shoeRack":
      return { w: 3, d: 1.2, cx: 0, cz: 0 };
    case "floorLamp":
      return { w: 1, d: 1, cx: 0, cz: 0 };
    case "cafeTable":
      return { w: 2.2, d: 2.2, cx: 0, cz: 0 };
    case "dressingTable":
      return { w: 3, d: 1.5, cx: 0, cz: 0 };
    case "studyDesk":
      return { w: 4, d: 2, cx: 0, cz: 0 };
  }
}

// ---------------------------------------------------------------------------
// Automatic layouts (room-local frame: origin at room centre, back wall at
// z = -D/2, front +z) → converted to plan coordinates.
// ---------------------------------------------------------------------------

interface Local {
  kind: FurnitureKind;
  x: number;
  z: number;
  ry?: number;
  w?: number;
  d?: number;
  v?: number;
}

function bedroom(W: number, D: number, free: number): Local[] {
  const out: Local[] = [];
  const bedW = W >= 11 ? 6 : 5;
  const bedL = 6.6;
  out.push({ kind: "bed", x: 0, z: -D / 2 + bedL / 2 + 0.3, w: bedW, d: bedL });
  if (W >= bedW + 3.6) for (const s of [-1, 1]) out.push({ kind: "sideTable", x: s * (bedW / 2 + 0.95), z: -D / 2 + 0.85 });
  const wardLen = Math.min(6, D - bedL - 1.2);
  if (wardLen >= 3) out.push({ kind: "wardrobe", x: free * (W / 2 - 1.05), z: D / 2 - wardLen / 2 - 0.3, ry: free * -Math.PI / 2, w: wardLen });
  return out;
}

function living(W: number, D: number): Local[] {
  const out: Local[] = [];
  const split = W >= 16;
  const lx = split ? -W / 4 : 0;
  const tvW = Math.min(6, (split ? W / 2 : W) - 1.5);
  const sofaW = Math.min(7.5, (split ? W / 2 : W) - 1);
  const sofaZ = Math.min(-D / 2 + 10, D / 2 - 2);
  const mid = (-D / 2 + 1.1 + sofaZ - 1.5) / 2;
  out.push({ kind: "tvUnit", x: lx, z: -D / 2 + 0.55, w: tvW });
  out.push({ kind: "rug", x: lx, z: mid, w: sofaW, d: Math.max(3, sofaZ + D / 2 - 4) });
  out.push({ kind: "coffeeTable", x: lx, z: mid - 0.3 });
  out.push({ kind: "sofaL", x: lx, z: sofaZ, ry: Math.PI, w: sofaW, d: Math.min(2.2, Math.max(0, sofaZ + D / 2 - 7)) });
  out.push({ kind: "plant", x: W / 2 - 0.9, z: D / 2 - 0.9, v: 1 });
  if (split) out.push({ kind: D >= 14 ? "diningSet6" : "diningSet", x: W / 4, z: Math.min(0, D / 2 - 5) });
  return out;
}

function kitchen(W: number, D: number, free: number): Local[] {
  const out: Local[] = [];
  const legLen = Math.max(0, Math.min(D - 2 - 3, 6));
  out.push({ kind: "counterHob", x: 0, z: -D / 2 + 1, w: W, v: -free * 0.18 });
  if (legLen > 1) out.push({ kind: "counterSink", x: free * (W / 2 - 1), z: -D / 2 + 2 + legLen / 2, ry: free * -Math.PI / 2, w: legLen });
  if (D >= 7) out.push({ kind: "fridge", x: -free * (W / 2 - 1.3), z: D / 2 - 1.5, ry: free * Math.PI / 2 });
  return out;
}

function bathroom(W: number, D: number, free: number): Local[] {
  const out: Local[] = [{ kind: "wc", x: free * (W / 2 - 1.1), z: -D / 2 + 1.25 }];
  if (W >= 4.5) out.push({ kind: "basin", x: -free * (W / 2 - 1.1), z: -D / 2 + 0.7 });
  if (D >= 6.5) out.push({ kind: "shower", x: free * (W / 2 - 1.55), z: D / 2 - 1.55, ry: Math.PI, w: 3 });
  else out.push({ kind: "showerHead", x: 0, z: -D / 2 + 0.45 });
  return out;
}

function balcony(W: number, D: number): Local[] {
  return [
    { kind: "cafeTable", x: 0, z: 0 },
    { kind: "chair", x: -2, z: 0, ry: Math.PI / 2 },
    { kind: "chair", x: 2, z: 0, ry: -Math.PI / 2 },
    { kind: "plant", x: -W / 2 + 0.9, z: -D / 2 + 0.9, v: 1 },
    { kind: "plant", x: W / 2 - 0.9, z: D / 2 - 0.9, v: 0.8 },
  ];
}

function utility(W: number, D: number): Local[] {
  const out: Local[] = [{ kind: "washingMachine", x: -W / 2 + 1.3, z: -D / 2 + 1.15 }];
  if (W >= 5) out.push({ kind: "utilitySink", x: W / 2 - 1.3, z: -D / 2 + 1 });
  return out;
}

export function autoFurniture(l: RoomLayout): FurnitureItem[] {
  const { W, D, freeSide, room, center, rotation } = l;
  if (W < 3 || D < 3) return [];
  let local: Local[] = [];
  switch (room.type) {
    case "bedroom":
      local = bedroom(W, D, freeSide);
      break;
    case "living":
    case "dining":
      local = living(W, D);
      break;
    case "kitchen":
      local = kitchen(W, D, freeSide);
      break;
    case "bathroom":
      local = bathroom(W, D, freeSide);
      break;
    case "balcony":
      local = balcony(W, D);
      break;
    case "utility":
      local = utility(W, D);
      break;
  }
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  return local.map((p, i) => ({
    id: `auto-${room.id}-${i}`,
    kind: p.kind,
    // Rotation θ about world Y maps local (x, z) to (x·cosθ + z·sinθ, −x·sinθ + z·cosθ).
    x: center.x + p.x * c + p.z * s,
    y: center.y - p.x * s + p.z * c,
    rot: rotation + (p.ry ?? 0),
    ...(p.w !== undefined ? { w: p.w } : {}),
    ...(p.d !== undefined ? { d: p.d } : {}),
    ...(p.v !== undefined ? { v: p.v } : {}),
  }));
}

/** Everything to draw: customised items + automatic layouts for rooms not customised yet. */
export function effectiveFurniture(plan: FloorPlan, layouts: RoomLayout[] = roomLayouts(plan)): FurnitureItem[] {
  const done = new Set(plan.furnishedRooms ?? []);
  const auto = layouts.filter((l) => !done.has(l.room.id)).flatMap(autoFurniture);
  return [...(plan.furniture ?? []), ...auto];
}

/** Freeze the automatic layouts into plan.furniture so each piece can be edited. */
export function materialize(plan: FloorPlan): FloorPlan {
  const allRooms = plan.rooms.map((r) => r.id);
  const done = plan.furnishedRooms ?? [];
  if (plan.furniture && allRooms.every((id) => done.includes(id))) return plan;
  return { ...plan, furniture: effectiveFurniture(plan), furnishedRooms: allRooms };
}
