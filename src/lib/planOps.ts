/**
 * Pure, immutable edit operations on a FloorPlan. The editor composes these;
 * the store records them in undo history.
 */
import {
  DEFAULTS,
  ROOM_TYPE_LABELS,
  type Door,
  type FloorPlan,
  type Point,
  type Room,
  type RoomType,
  type Wall,
  type WindowEl,
} from "@/types/plan";
import { uid, wallLength } from "./geometry";

export type SelKind = "wall" | "door" | "window" | "room";
export interface Selection {
  kind: SelKind;
  id: string;
}

const SAME = 0.01;
export const samePoint = (a: Point, b: Point) => Math.abs(a.x - b.x) < SAME && Math.abs(a.y - b.y) < SAME;
const round = (v: number) => Math.round(v * 1000) / 1000;
const rp = (p: Point): Point => ({ x: round(p.x), y: round(p.y) });

/** Keep every door/window inside its wall after a wall changed length. */
export function clampOpenings(plan: FloorPlan): FloorPlan {
  const lens = new Map(plan.walls.map((w) => [w.id, wallLength(w)]));
  const fix = <T extends Door | WindowEl>(o: T): T | null => {
    const len = lens.get(o.wallId);
    if (len === undefined) return null; // wall gone
    if (len < o.width + 0.2) return { ...o, offset: len / 2 }; // too short: centre it
    const half = o.width / 2 + 0.1;
    const offset = Math.min(Math.max(o.offset, half), len - half);
    return offset === o.offset ? o : { ...o, offset };
  };
  return {
    ...plan,
    doors: plan.doors.map(fix).filter((d): d is Door => !!d),
    windows: plan.windows.map(fix).filter((w): w is WindowEl => !!w),
  };
}

export function addWall(plan: FloorPlan, start: Point, end: Point): { plan: FloorPlan; id: string } {
  const id = uid("w");
  const wall: Wall = {
    id,
    start: rp(start),
    end: rp(end),
    thickness: plan.settings.wallThickness,
    height: plan.settings.wallHeight,
  };
  return { plan: { ...plan, walls: [...plan.walls, wall] }, id };
}

export function updateWall(plan: FloorPlan, id: string, patch: Partial<Wall>): FloorPlan {
  return clampOpenings({ ...plan, walls: plan.walls.map((w) => (w.id === id ? { ...w, ...patch } : w)) });
}

/** Move every wall endpoint that sits at `from` to `to` (keeps corners joined). */
export function moveVertex(plan: FloorPlan, from: Point, to: Point): FloorPlan {
  const t = rp(to);
  return clampOpenings({
    ...plan,
    walls: plan.walls.map((w) => {
      const s = samePoint(w.start, from);
      const e = samePoint(w.end, from);
      return s || e ? { ...w, start: s ? t : w.start, end: e ? t : w.end } : w;
    }),
  });
}

/** Translate a wall; connected wall ends follow so corners stay closed. */
export function translateWall(plan: FloorPlan, id: string, dx: number, dy: number): FloorPlan {
  const wall = plan.walls.find((w) => w.id === id);
  if (!wall) return plan;
  const a = wall.start;
  const b = wall.end;
  const shift = (p: Point) => rp({ x: p.x + dx, y: p.y + dy });
  return clampOpenings({
    ...plan,
    walls: plan.walls.map((w) => {
      const ns = samePoint(w.start, a) || samePoint(w.start, b) ? shift(w.start) : w.start;
      const ne = samePoint(w.end, a) || samePoint(w.end, b) ? shift(w.end) : w.end;
      return ns === w.start && ne === w.end ? w : { ...w, start: ns, end: ne };
    }),
  });
}

/** Change a wall's length by moving its end point along its direction. */
export function setWallLength(plan: FloorPlan, id: string, length: number): FloorPlan {
  const w = plan.walls.find((x) => x.id === id);
  if (!w || length < 0.5) return plan;
  const len = wallLength(w) || 1;
  const to = {
    x: w.start.x + ((w.end.x - w.start.x) / len) * length,
    y: w.start.y + ((w.end.y - w.start.y) / len) * length,
  };
  return moveVertex(plan, w.end, to);
}

export function openingFits(
  plan: FloorPlan,
  wallId: string,
  offset: number,
  width: number,
  ignoreId?: string,
): boolean {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall) return false;
  const len = wallLength(wall);
  if (offset - width / 2 < 0.05 || offset + width / 2 > len - 0.05) return false;
  const others = [...plan.doors, ...plan.windows].filter((o) => o.wallId === wallId && o.id !== ignoreId);
  return others.every((o) => Math.abs(o.offset - offset) >= (o.width + width) / 2 + 0.1);
}

export function addDoor(plan: FloorPlan, d: Omit<Door, "id">): { plan: FloorPlan; id: string } {
  const id = uid("d");
  return { plan: { ...plan, doors: [...plan.doors, { ...d, offset: round(d.offset), id }] }, id };
}

export function addWindow(plan: FloorPlan, w: Omit<WindowEl, "id">): { plan: FloorPlan; id: string } {
  const id = uid("win");
  return { plan: { ...plan, windows: [...plan.windows, { ...w, offset: round(w.offset), id }] }, id };
}

export function defaultRoomName(plan: FloorPlan, type: RoomType): string {
  const base = ROOM_TYPE_LABELS[type];
  const count = plan.rooms.filter((r) => r.type === type).length;
  return count === 0 ? base : `${base} ${count + 1}`;
}

export function addRoom(plan: FloorPlan, type: RoomType, position: Point): { plan: FloorPlan; id: string } {
  const id = uid("r");
  const room: Room = { id, type, name: defaultRoomName(plan, type), position: rp(position) };
  return { plan: { ...plan, rooms: [...plan.rooms, room] }, id };
}

export function updateDoor(plan: FloorPlan, id: string, patch: Partial<Door>): FloorPlan {
  return clampOpenings({ ...plan, doors: plan.doors.map((d) => (d.id === id ? { ...d, ...patch } : d)) });
}

export function updateWindow(plan: FloorPlan, id: string, patch: Partial<WindowEl>): FloorPlan {
  return clampOpenings({ ...plan, windows: plan.windows.map((w) => (w.id === id ? { ...w, ...patch } : w)) });
}

export function updateRoom(plan: FloorPlan, id: string, patch: Partial<Room>): FloorPlan {
  return { ...plan, rooms: plan.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)) };
}

export function deleteElement(plan: FloorPlan, sel: Selection): FloorPlan {
  switch (sel.kind) {
    case "wall":
      return {
        ...plan,
        walls: plan.walls.filter((w) => w.id !== sel.id),
        doors: plan.doors.filter((d) => d.wallId !== sel.id),
        windows: plan.windows.filter((w) => w.wallId !== sel.id),
      };
    case "door":
      return { ...plan, doors: plan.doors.filter((d) => d.id !== sel.id) };
    case "window":
      return { ...plan, windows: plan.windows.filter((w) => w.id !== sel.id) };
    case "room":
      return { ...plan, rooms: plan.rooms.filter((r) => r.id !== sel.id) };
  }
}

export function elementExists(plan: FloorPlan, sel: Selection | null): boolean {
  if (!sel) return false;
  const list = { wall: plan.walls, door: plan.doors, window: plan.windows, room: plan.rooms }[sel.kind];
  return list.some((e) => e.id === sel.id);
}

export const NEW_DOOR: Omit<Door, "id" | "wallId" | "offset" | "swing"> = {
  width: DEFAULTS.doorWidth,
  height: DEFAULTS.doorHeight,
  type: "hinged",
  hinge: "start",
};

export const NEW_WINDOW: Omit<WindowEl, "id" | "wallId" | "offset"> = {
  width: DEFAULTS.windowWidth,
  height: DEFAULTS.windowHeight,
  sillHeight: DEFAULTS.windowSill,
};

/** Cycle a hinged door through its 4 orientations (hinge side × swing side). */
export function rotateDoor(plan: FloorPlan, id: string): FloorPlan {
  const d = plan.doors.find((x) => x.id === id);
  if (!d) return plan;
  const order: [Door["hinge"], Door["swing"]][] = [
    ["start", "left"],
    ["end", "left"],
    ["end", "right"],
    ["start", "right"],
  ];
  const i = order.findIndex(([h, s]) => h === d.hinge && s === d.swing);
  const [hinge, swing] = order[(i + 1) % order.length];
  return updateDoor(plan, id, { hinge, swing });
}

/** Scale all geometry by k about point `a` (used when calibrating an auto-detected plan). */
export function scalePlan(plan: FloorPlan, a: Point, k: number): FloorPlan {
  const sp = (p: Point): Point => rp({ x: a.x + (p.x - a.x) * k, y: a.y + (p.y - a.y) * k });
  return clampOpenings({
    ...plan,
    walls: plan.walls.map((w) => ({ ...w, start: sp(w.start), end: sp(w.end) })),
    doors: plan.doors.map((d) => ({ ...d, offset: round(d.offset * k) })),
    windows: plan.windows.map((w) => ({ ...w, offset: round(w.offset * k) })),
    rooms: plan.rooms.map((r) => ({ ...r, position: sp(r.position) })),
  });
}
