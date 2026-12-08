import type { FloorPlan } from "@/types/plan";

/**
 * Sample Indian 2BHK flat (~880 sq ft carpet, 31 ft × 27 ft + balcony).
 *
 *        x=0          13     19            31
 *   y=0   ┌────────────┬──────┬─────────────┐
 *         │  Master    │ Bath │  Bedroom 2  │
 *         │  Bedroom   │ (att)│             │
 *   y=8   │            ├──────┤             │
 *         │            D Lobby D            │
 *   y=13  ├────────────┘      └─────────────┤
 *         │                   │  Kitchen    │
 *  main D │   Living / Dining D             │
 *         │                   │             │
 *   y=22  │                   ├──────┬──D───┤
 *         │                   D Bath2│Utility│
 *   y=27  ├──────[slider]─────┴──────┴──────┘
 *         │  Balcony   │
 *   y=32  └────────────┘  (3.5 ft parapet)
 */
export const SAMPLE_2BHK: FloorPlan = {
  version: 1,
  meta: {
    title: "2BHK · Sunrise Residency, Tower B — Flat 704",
    location: "Wakad, Pune",
    brokerName: "Your Name",
    brokerPhone: "+91 98765 43210",
  },
  settings: { wallHeight: 10, wallThickness: 0.5 },
  walls: [
    // Exterior (9")
    { id: "w-top", start: { x: 0, y: 0 }, end: { x: 31, y: 0 }, thickness: 0.75, height: 10 },
    { id: "w-right", start: { x: 31, y: 0 }, end: { x: 31, y: 27 }, thickness: 0.75, height: 10 },
    { id: "w-bottom", start: { x: 31, y: 27 }, end: { x: 0, y: 27 }, thickness: 0.75, height: 10 },
    { id: "w-left", start: { x: 0, y: 27 }, end: { x: 0, y: 0 }, thickness: 0.75, height: 10 },
    // Interior (6")
    { id: "w-i1", start: { x: 13, y: 0 }, end: { x: 13, y: 13 }, thickness: 0.5, height: 10 },
    { id: "w-i2", start: { x: 19, y: 0 }, end: { x: 19, y: 13 }, thickness: 0.5, height: 10 },
    { id: "w-i3", start: { x: 13, y: 8 }, end: { x: 19, y: 8 }, thickness: 0.5, height: 10 },
    { id: "w-i4", start: { x: 0, y: 13 }, end: { x: 13, y: 13 }, thickness: 0.5, height: 10 },
    { id: "w-i5", start: { x: 19, y: 13 }, end: { x: 31, y: 13 }, thickness: 0.5, height: 10 },
    { id: "w-i6", start: { x: 19, y: 13 }, end: { x: 19, y: 27 }, thickness: 0.5, height: 10 },
    { id: "w-i7", start: { x: 19, y: 22 }, end: { x: 31, y: 22 }, thickness: 0.5, height: 10 },
    { id: "w-i8", start: { x: 25, y: 22 }, end: { x: 25, y: 27 }, thickness: 0.5, height: 10 },
    // Balcony parapet
    { id: "w-b1", start: { x: 0, y: 27 }, end: { x: 0, y: 32 }, thickness: 0.5, height: 3.5 },
    { id: "w-b2", start: { x: 0, y: 32 }, end: { x: 12, y: 32 }, thickness: 0.5, height: 3.5 },
    { id: "w-b3", start: { x: 12, y: 32 }, end: { x: 12, y: 27 }, thickness: 0.5, height: 3.5 },
  ],
  doors: [
    // Main entrance into living room (left wall runs y 27 → 0, so y = 27 - offset)
    { id: "d-main", wallId: "w-left", offset: 10.5, width: 3.5, height: 7, type: "main", hinge: "end", swing: "right" },
    // Attached bath from master bedroom
    { id: "d-bath1", wallId: "w-i1", offset: 4, width: 2.5, height: 7, type: "hinged", hinge: "start", swing: "left" },
    // Master bedroom from lobby
    { id: "d-master", wallId: "w-i1", offset: 10.5, width: 3, height: 7, type: "hinged", hinge: "end", swing: "right" },
    // Bedroom 2 from lobby
    { id: "d-bed2", wallId: "w-i2", offset: 10.5, width: 3, height: 7, type: "hinged", hinge: "end", swing: "left" },
    // Kitchen from living
    { id: "d-kitchen", wallId: "w-i6", offset: 4.5, width: 3, height: 7, type: "hinged", hinge: "start", swing: "left" },
    // Common bath from living
    { id: "d-bath2", wallId: "w-i6", offset: 11.5, width: 2.5, height: 7, type: "hinged", hinge: "end", swing: "left" },
    // Utility from kitchen
    { id: "d-utility", wallId: "w-i7", offset: 9, width: 2.5, height: 7, type: "hinged", hinge: "end", swing: "right" },
    // Sliding door to balcony (bottom wall runs x 31 → 0, so x = 31 - offset)
    { id: "d-balcony", wallId: "w-bottom", offset: 25, width: 6, height: 7, type: "sliding", hinge: "start", swing: "left" },
  ],
  windows: [
    { id: "win-master", wallId: "w-top", offset: 6.5, width: 5, height: 4.5, sillHeight: 3 },
    { id: "win-bath1", wallId: "w-top", offset: 16, width: 2, height: 1.75, sillHeight: 6 },
    { id: "win-bed2", wallId: "w-top", offset: 25, width: 5, height: 4.5, sillHeight: 3 },
    { id: "win-kitchen", wallId: "w-right", offset: 17.5, width: 4, height: 3.5, sillHeight: 3.5 },
    { id: "win-bath2", wallId: "w-bottom", offset: 9, width: 2, height: 1.75, sillHeight: 6 },
    { id: "win-utility", wallId: "w-bottom", offset: 3, width: 3, height: 3.5, sillHeight: 3.5 },
    { id: "win-living", wallId: "w-left", offset: 4, width: 5, height: 4.5, sillHeight: 3 },
  ],
  rooms: [
    { id: "r-master", name: "Master Bedroom", type: "bedroom", position: { x: 6.5, y: 6.5 } },
    { id: "r-bath1", name: "Attached Bathroom", type: "bathroom", position: { x: 16, y: 4 } },
    { id: "r-bed2", name: "Bedroom 2", type: "bedroom", position: { x: 25, y: 6.5 } },
    { id: "r-living", name: "Living / Dining", type: "living", position: { x: 9.5, y: 19 }, furnitureWall: "top" },
    { id: "r-kitchen", name: "Kitchen", type: "kitchen", position: { x: 25, y: 17.5 } },
    { id: "r-bath2", name: "Common Bathroom", type: "bathroom", position: { x: 22, y: 24.5 } },
    { id: "r-utility", name: "Utility", type: "utility", position: { x: 28, y: 24.5 } },
    { id: "r-balcony", name: "Balcony", type: "balcony", position: { x: 6, y: 29.5 } },
  ],
};
