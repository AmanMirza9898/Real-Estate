import type { FloorPlan, Point, Room, RoomType, Wall } from "@/types/plan";
import { boundsAround, uid, type Bounds } from "./geometry";
import { scalePlan } from "./planOps";
import type { OcrLine } from "./ocr";

/** Room keywords used on Indian plans → type. Order matters (first match wins). */
const KEYWORDS: [RegExp, RoomType][] = [
  [/\b(M\.?\s*BED|MASTER)/, "bedroom"],
  [/\b(LIVING|DRAWING|HALL|LOUNGE|FAMILY)/, "living"],
  [/\b(BED\s*R(OO)?M|BED|B\.\s*R\.?|GUEST|KIDS|CHILD)/, "bedroom"],
  [/\b(KITCHEN|KIT\b|PANTRY)/, "kitchen"],
  [/\b(TOILET|TOI\b|BATH|W\.?\s*C\b|WASH\s*ROOM|POWDER|T\s*&\s*B)/, "bathroom"],
  [/\b(DINING|DINNING)/, "dining"],
  [/\b(BALCONY|BALC|SIT\s*OUT|TERRACE|VERANDA|DECK)/, "balcony"],
  [/\b(UTILITY|WASH|STORE|POOJA|PUJA|MANDIR|STUDY|DRESS|FOYER|LOBBY|PASSAGE|SERVANT|LAUNDRY)/, "utility"],
];

function roomTypeOf(text: string): RoomType | null {
  const t = text.toUpperCase();
  for (const [re, type] of KEYWORDS) if (re.test(t)) return type;
  return null;
}

function niceName(text: string): string {
  const cleaned = text
    .replace(/[^A-Za-z/&.\s0-9-]/g, " ")
    .replace(/\d+\s*['x×X].*$/, "") // drop a size written on the same line
    .replace(/\s+/g, " ")
    .trim();
  return cleaned
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/\bW\.?c\b/i, "WC")
    .slice(0, 28);
}

/** Parses "12'-6" x 11'", "12' X 14'", "12x14", "3.6 x 4.2" (metres) → [a, b] in feet. */
export function parseSize(text: string): [number, number] | null {
  const t = text.replace(/[’′`´]/g, "'").replace(/[”″]/g, '"').replace(/''/g, '"');
  const part = String.raw`(\d{1,2}(?:\.\d{1,2})?)\s*'?\s*(?:-?\s*(\d{1,2})\s*"?)?\s*["']?`;
  const m = t.match(new RegExp(part + String.raw`\s*[xX×*]\s*` + part));
  if (!m) return null;
  const metric = !t.includes("'") && (m[1].includes(".") || m[3].includes(".")) && +m[1] < 10 && +m[3] < 10;
  const val = (ft: string, inch?: string) => (metric ? +ft * 3.2808 : +ft + (inch ? Math.min(+inch, 11) / 12 : 0));
  const a = val(m[1], m[2]);
  const b = val(m[3], m[4]);
  if (a < 3 || b < 3 || a > 60 || b > 60) return null;
  return [a, b];
}

/** Interior bounds of the room that contains p, or null when p is outside the building. */
function boundsAt(p: Point, walls: Wall[]): Bounds | null {
  const { bounds, missed } = boundsAround(p, walls, 300);
  return missed ? null : bounds;
}

const inside = (b: Bounds, p: Point) => p.x > b.minX && p.x < b.maxX && p.y > b.minY && p.y < b.maxY;
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

export interface TextResult {
  plan: FloorPlan;
  /** Scale correction applied (1 = none). */
  scale: number;
  named: number;
  sizesUsed: number;
}

/**
 * Uses text read from the plan to (1) name and type rooms and
 * (2) fix the overall scale from written room sizes.
 * @param ftPerPx plan feet per image pixel (as used by the detector)
 */
export function applyPlanText(plan: FloorPlan, lines: OcrLine[], ftPerPx: number): TextResult {
  const toPlan = (l: OcrLine): Point => ({ x: l.x * ftPerPx, y: l.y * ftPerPx });

  // ---- 1. Scale from written sizes --------------------------------------
  const ks: number[] = [];
  for (const l of lines) {
    const size = parseSize(l.text);
    if (!size) continue;
    const b = boundsAt(toPlan(l), plan.walls);
    if (!b) continue;
    const W = b.maxX - b.minX;
    const H = b.maxY - b.minY;
    if (W < 2 || H < 2) continue;
    const [a, c] = size;
    // Try both orientations; keep the one where width and depth agree.
    const opts = [
      [a / W, c / H],
      [c / W, a / H],
    ].map(([k1, k2]) => ({ k: (k1 + k2) / 2, diff: Math.abs(k1 - k2) / ((k1 + k2) / 2) }));
    const best = opts[0].diff <= opts[1].diff ? opts[0] : opts[1];
    if (best.diff < 0.22) ks.push(best.k);
  }
  let k = 1;
  if (ks.length) {
    const m = median(ks);
    const agreeing = ks.filter((v) => Math.abs(v - m) / m < 0.15);
    if (m > 0.35 && m < 3 && (agreeing.length >= 2 || ks.length === 1)) k = median(agreeing);
  }
  let next = Math.abs(k - 1) > 0.02 ? scalePlan(plan, { x: 0, y: 0 }, k) : plan;
  const ftPerPx2 = ftPerPx * (Math.abs(k - 1) > 0.02 ? k : 1);

  // ---- 2. Room names ----------------------------------------------------
  const rooms: Room[] = next.rooms.map((r) => ({ ...r }));
  const claimed = new Set<string>();
  let named = 0;
  for (const l of lines) {
    const type = roomTypeOf(l.text);
    if (!type) continue;
    const p = { x: l.x * ftPerPx2, y: l.y * ftPerPx2 };
    const b = boundsAt(p, next.walls);
    if (!b || (b.maxX - b.minX) * (b.maxY - b.minY) < 10) continue;
    const name = niceName(l.text) || type;
    const hit = rooms.find((r) => !claimed.has(r.id) && inside(b, r.position));
    if (hit) {
      hit.name = name;
      hit.type = type;
      hit.position = { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
      claimed.add(hit.id);
    } else if (!rooms.some((r) => inside(b, r.position))) {
      // A room the detector skipped (e.g. a small toilet).
      const id = uid("room");
      rooms.push({ id, name, type, position: { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 } });
      claimed.add(id);
    } else continue;
    named++;
  }
  // Rooms the plan text didn't name: re-guess small ones now that the size is right.
  for (const r of rooms) {
    if (claimed.has(r.id) || r.type === "bathroom") continue;
    const b = boundsAt(r.position, next.walls);
    if (b && (b.maxX - b.minX) * (b.maxY - b.minY) < 50) {
      r.type = "bathroom";
      r.name = "Toilet";
    }
  }
  next = { ...next, rooms };
  return { plan: next, scale: Math.abs(k - 1) > 0.02 ? k : 1, named, sizesUsed: ks.length };
}
