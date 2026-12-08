import type { FloorPlan, Room, WallSide } from "@/types/plan";
import {
  boundsCenter,
  computeRoomBounds,
  LOCAL_RIGHT_OF,
  OPPOSITE,
  pickBackWall,
  sideScore,
  SIDE_ROTATION,
  type Bounds,
} from "./geometry";

export interface RoomLayout {
  room: Room;
  bounds: Bounds;
  center: { x: number; y: number };
  /** Wall the main furniture backs onto. */
  back: WallSide;
  /** Rotation about world Y that maps the room's local frame (back wall at -z) to world. */
  rotation: number;
  /** Local width (along local x) and depth (along local z, back → front). */
  W: number;
  D: number;
  /** Which local side (-1 = left, +1 = right) is freer of doors, for wardrobes / L-counters. */
  freeSide: -1 | 1;
}

export function roomLayout(plan: FloorPlan, room: Room): RoomLayout {
  const bounds = computeRoomBounds(room, plan.walls);
  const back = pickBackWall(plan, room, bounds);
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;
  const horizontal = back === "top" || back === "bottom";
  const rightSide = LOCAL_RIGHT_OF[back];
  const leftSide = OPPOSITE[rightSide];
  const freeSide = sideScore(plan, bounds, rightSide) <= sideScore(plan, bounds, leftSide) ? 1 : -1;
  return {
    room,
    bounds,
    center: boundsCenter(bounds),
    back,
    rotation: SIDE_ROTATION[back],
    W: horizontal ? spanX : spanY,
    D: horizontal ? spanY : spanX,
    freeSide,
  };
}

export function roomLayouts(plan: FloorPlan): RoomLayout[] {
  return plan.rooms.map((r) => roomLayout(plan, r));
}

/** A good standing point + heading for "Go to <room>": near the front, facing the back wall. */
export function roomViewpoint(l: RoomLayout): { x: number; y: number; yaw: number } {
  const pull = Math.min(l.D * 0.3, 4);
  // Local +z (towards the front) in plan coordinates for rotation θ is (sinθ, cosθ).
  const x = l.center.x + Math.sin(l.rotation) * pull;
  const y = l.center.y + Math.cos(l.rotation) * pull;
  return { x, y, yaw: l.rotation };
}

export function areaSqFt(l: RoomLayout): number {
  return Math.round((l.bounds.maxX - l.bounds.minX) * (l.bounds.maxY - l.bounds.minY));
}
