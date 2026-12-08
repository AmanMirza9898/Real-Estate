import { FURNITURE_KINDS } from "./furniture";
import { DEFAULTS, emptyPlan, type Door, type FurnitureItem, type FurnitureKind, type FloorPlan, type Point, type Room, type RoomType, type WallSide } from "@/types/plan";

const ROOM_TYPES: RoomType[] = ["bedroom", "living", "kitchen", "bathroom", "balcony", "dining", "utility"];

function num(v: unknown, field: string, fallback?: number): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`Invalid number for "${field}"`);
}

function str(v: unknown, fallback: string): string {
  return typeof v === "string" ? v : fallback;
}

function point(v: unknown, field: string): Point {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== "object") throw new Error(`Missing point "${field}"`);
  return { x: num(o.x, `${field}.x`), y: num(o.y, `${field}.y`) };
}

const HEX = /^#[0-9a-f]{6}$/i;
function paint(v: unknown): string | undefined {
  return typeof v === "string" && HEX.test(v) ? v.toLowerCase() : undefined;
}

function arr(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Record<string, unknown>[]) : [];
}

/** Validate + normalise unknown JSON into a FloorPlan. Throws a readable error if unusable. */
export function parseFloorPlan(input: unknown): FloorPlan {
  if (!input || typeof input !== "object") throw new Error("Layout file is not a JSON object");
  const o = input as Record<string, unknown>;
  const base = emptyPlan();
  const meta = (o.meta ?? {}) as Record<string, unknown>;
  const settings = (o.settings ?? {}) as Record<string, unknown>;
  const wallHeight = num(settings.wallHeight, "settings.wallHeight", DEFAULTS.wallHeight);
  const wallThickness = num(settings.wallThickness, "settings.wallThickness", DEFAULTS.wallThickness);

  const walls = arr(o.walls).map((w, i) => ({
    id: str(w.id, `w-${i}`),
    start: point(w.start, `walls[${i}].start`),
    end: point(w.end, `walls[${i}].end`),
    thickness: num(w.thickness, "thickness", wallThickness),
    height: num(w.height, "height", wallHeight),
    ...(paint(w.paintLeft) ? { paintLeft: paint(w.paintLeft) } : {}),
    ...(paint(w.paintRight) ? { paintRight: paint(w.paintRight) } : {}),
  }));
  const wallIds = new Set(walls.map((w) => w.id));

  const doors = arr(o.doors)
    .filter((d) => wallIds.has(String(d.wallId)))
    .map((d, i): Door => ({
      id: str(d.id, `d-${i}`),
      wallId: String(d.wallId),
      offset: num(d.offset, `doors[${i}].offset`),
      width: num(d.width, "width", DEFAULTS.doorWidth),
      height: num(d.height, "height", DEFAULTS.doorHeight),
      type: d.type === "main" ? "main" : d.type === "sliding" ? "sliding" : "hinged",
      hinge: d.hinge === "end" ? ("end" as const) : ("start" as const),
      swing: d.swing === "right" ? ("right" as const) : ("left" as const),
      ...(d.locked === true ? { locked: true } : {}),
    }));

  const windows = arr(o.windows)
    .filter((w) => wallIds.has(String(w.wallId)))
    .map((w, i) => ({
      id: str(w.id, `win-${i}`),
      wallId: String(w.wallId),
      offset: num(w.offset, `windows[${i}].offset`),
      width: num(w.width, "width", DEFAULTS.windowWidth),
      height: num(w.height, "height", DEFAULTS.windowHeight),
      sillHeight: num(w.sillHeight, "sillHeight", DEFAULTS.windowSill),
    }));

  const rooms = arr(o.rooms).map((r, i): Room => {
    const type = ROOM_TYPES.includes(r.type as RoomType) ? (r.type as RoomType) : "living";
    const fw = r.furnitureWall as WallSide | undefined;
    return {
      id: str(r.id, `r-${i}`),
      name: str(r.name, type),
      type,
      position: point(r.position, `rooms[${i}].position`),
      ...(fw === "top" || fw === "bottom" || fw === "left" || fw === "right" ? { furnitureWall: fw } : {}),
    };
  });

  const optNum = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const furniture = Array.isArray(o.furniture)
    ? arr(o.furniture)
        .filter((f) => FURNITURE_KINDS.includes(f.kind as FurnitureKind))
        .map((f, i): FurnitureItem => {
          const w = optNum(f.w), d = optNum(f.d), v = optNum(f.v);
          return {
            id: str(f.id, `f-${i}`),
            kind: f.kind as FurnitureKind,
            x: num(f.x, `furniture[${i}].x`),
            y: num(f.y, `furniture[${i}].y`),
            rot: num(f.rot, "rot", 0),
            ...(w !== undefined ? { w } : {}),
            ...(d !== undefined ? { d } : {}),
            ...(v !== undefined ? { v } : {}),
          };
        })
    : undefined;
  const furnishedRooms = Array.isArray(o.furnishedRooms) ? o.furnishedRooms.filter((x): x is string => typeof x === "string") : undefined;

  return {
    ...(furniture ? { furniture } : {}),
    ...(furnishedRooms ? { furnishedRooms } : {}),
    version: 1,
    meta: {
      title: str(meta.title, base.meta.title),
      location: str(meta.location, ""),
      brokerName: str(meta.brokerName, ""),
      brokerPhone: str(meta.brokerPhone, ""),
    },
    settings: { wallHeight, wallThickness },
    walls,
    doors,
    windows,
    rooms,
  };
}

export function downloadJSON(filename: string, text: string) {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
