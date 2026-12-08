/**
 * Naksha3D floor plan schema.
 *
 * Units: all distances are in FEET.
 * 2D coordinate system: x → right, y → down (like a drawing / canvas).
 * 3D mapping: plan (x, y) → world (x, 0, y) with Y as "up".
 */

export interface Point {
  x: number;
  y: number;
}

export interface Wall {
  id: string;
  start: Point;
  end: Point;
  /** Wall thickness in ft (default 0.5 ft ≈ 6"). Exterior walls are usually 0.75 ft (9"). */
  thickness: number;
  /** Wall height in ft (default 10 ft). Balcony parapets are ~3.5 ft. */
  height: number;
  /** Paint colour (hex) of the face on the LEFT of start → end. Unset = plain plaster. */
  paintLeft?: string;
  /** Paint colour (hex) of the face on the RIGHT of start → end. Unset = plain plaster. */
  paintRight?: string;
}

export type DoorType = "hinged" | "main" | "sliding";

export interface Door {
  id: string;
  wallId: string;
  /** Distance in ft from the wall's start point to the CENTRE of the door. */
  offset: number;
  width: number;
  height: number;
  type: DoorType;
  /** Which side of the opening the hinge is on, looking from wall start → end. */
  hinge: "start" | "end";
  /** Which side of the wall the leaf swings into (left/right of the start → end direction). */
  swing: "left" | "right";
  /** Locked doors stay shut and block the walkthrough until unlocked. */
  locked?: boolean;
}

export interface WindowEl {
  id: string;
  wallId: string;
  /** Distance in ft from the wall's start point to the CENTRE of the window. */
  offset: number;
  width: number;
  height: number;
  /** Height of the window's bottom edge above the floor, in ft. */
  sillHeight: number;
}

export type RoomType =
  | "bedroom"
  | "living"
  | "kitchen"
  | "bathroom"
  | "balcony"
  | "dining"
  | "utility";

export type WallSide = "top" | "bottom" | "left" | "right";

export interface Room {
  id: string;
  name: string;
  type: RoomType;
  /** Label anchor; also used as the seed point to auto-detect the room's extents. */
  position: Point;
  /** Optional override: which wall the main furniture (bed head / TV / counter) backs onto. */
  furnitureWall?: WallSide;
}

export type FurnitureKind =
  | "sofaL" | "sofa3" | "armchair" | "tvUnit" | "coffeeTable" | "rug"
  | "bed" | "singleBed" | "sideTable" | "wardrobe" | "dressingTable" | "studyDesk"
  | "diningSet" | "diningSet6" | "chair"
  | "counter" | "counterHob" | "counterSink" | "fridge"
  | "wc" | "basin" | "shower" | "showerHead" | "washingMachine" | "utilitySink"
  | "plant" | "bookshelf" | "mandir" | "shoeRack" | "floorLamp" | "cafeTable";

/** A piece of furniture placed on the plan. Its "front" faces local +z before rotation. */
export interface FurnitureItem {
  id: string;
  kind: FurnitureKind;
  /** Plan position (ft) of the item's origin on the floor. */
  x: number;
  y: number;
  /** Rotation about the vertical axis, radians. */
  rot: number;
  /** Optional size parameters (meaning depends on kind: width / depth / variant). */
  w?: number;
  d?: number;
  v?: number;
}

export interface PlanMeta {
  title: string;
  location: string;
  brokerName: string;
  brokerPhone: string;
}

export interface PlanSettings {
  wallHeight: number;
  wallThickness: number;
}

export interface FloorPlan {
  version: 1;
  meta: PlanMeta;
  settings: PlanSettings;
  walls: Wall[];
  doors: Door[];
  windows: WindowEl[];
  rooms: Room[];
  /** Customised furniture. Rooms listed in furnishedRooms use only these items; others get an automatic layout. */
  furniture?: FurnitureItem[];
  furnishedRooms?: string[];
}

export const ROOM_TYPE_LABELS: Record<RoomType, string> = {
  bedroom: "Bedroom",
  living: "Living Room",
  kitchen: "Kitchen",
  bathroom: "Bathroom",
  balcony: "Balcony",
  dining: "Dining",
  utility: "Utility",
};

export const DEFAULTS = {
  wallHeight: 10,
  wallThickness: 0.5,
  eyeHeight: 5.5,
  doorHeight: 7,
  doorWidth: 3,
  windowWidth: 4,
  windowHeight: 4,
  windowSill: 3,
} as const;

export function emptyPlan(): FloorPlan {
  return {
    version: 1,
    meta: { title: "Untitled Property", location: "", brokerName: "", brokerPhone: "" },
    settings: { wallHeight: DEFAULTS.wallHeight, wallThickness: DEFAULTS.wallThickness },
    walls: [],
    doors: [],
    windows: [],
    rooms: [],
  };
}
