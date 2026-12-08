/**
 * Automatic floor-plan recognition, 100% in the browser (no server, no AI API).
 *
 * Works best on typical CAD-style plans: white background, walls drawn as thick
 * dark strokes or filled bands. Thin lines (text, dimensions, door arcs,
 * furniture outlines) are ignored. Produces a FIRST DRAFT that the user then
 * corrects in the editor.
 *
 * Pipeline:
 *   1. grayscale → Otsu threshold → dark-pixel mask
 *   2. per-pixel stroke thickness = min(horizontal run, vertical run)
 *   3. find the dominant thick stroke width (= wall thickness) and keep only thick pixels
 *   4. extract horizontal / vertical wall bands → centre-line segments
 *   5. merge collinear pieces; door/window-sized gaps become openings
 *   6. snap wall ends onto perpendicular walls (closed corners, T-junctions)
 *   7. estimate scale (ft/px) from wall thickness, sanity-checked with room sizes
 *   8. rasterise walls, flood-fill → enclosed rooms → label by size
 */
import type { Door, Point, Room, RoomType, Wall, WindowEl } from "@/types/plan";

export interface DetectOutput {
  ok: boolean;
  message: string;
  /** Feet per pixel of the ORIGINAL image passed in (width = imageWidth). */
  ftPerPx: number;
  walls: Wall[];
  doors: Door[];
  windows: WindowEl[];
  rooms: Room[];
}

const MAX_SIDE = 1400;

// ---------------------------------------------------------------------------
// Image → mask
// ---------------------------------------------------------------------------

async function loadLuminance(dataUrl: string): Promise<{ lum: Uint8Array; w: number; h: number; k: number }> {
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error("Image could not be read"));
    i.src = dataUrl;
  });
  const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k));
  const h = Math.max(1, Math.round(img.naturalHeight * k));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const lum = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
    lum[i] = (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000;
  }
  return { lum, w, h, k };
}

function otsu(lum: Uint8Array): number {
  const hist = new Float64Array(256);
  for (let i = 0; i < lum.length; i++) hist[lum[i]]++;
  const total = lum.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0,
    wB = 0,
    best = 0,
    th = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      th = t;
    }
  }
  return th;
}

/** Per-pixel stroke thickness: min(horizontal run, vertical run) through that pixel. */
function thickness(mask: Uint8Array, w: number, h: number): Uint16Array {
  const hr = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) {
    let x = 0;
    const row = y * w;
    while (x < w) {
      if (!mask[row + x]) {
        x++;
        continue;
      }
      const s = x;
      while (x < w && mask[row + x]) x++;
      const len = Math.min(x - s, 65535);
      for (let i = s; i < x; i++) hr[row + i] = len;
    }
  }
  const t = new Uint16Array(w * h);
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (!mask[y * w + x]) {
        y++;
        continue;
      }
      const s = y;
      while (y < h && mask[y * w + x]) y++;
      const len = Math.min(y - s, 65535);
      for (let i = s; i < y; i++) t[i * w + x] = Math.min(len, hr[i * w + x]);
    }
  }
  return t;
}

/** Binary dilate / erode with a square kernel (separable box). */
function morph(mask: Uint8Array, w: number, h: number, r: number, dilate: boolean): Uint8Array {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  const want = dilate ? 1 : 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = dilate ? 0 : 1;
      for (let d = -r; d <= r; d++) {
        const xx = x + d;
        const m = xx < 0 || xx >= w ? 0 : mask[y * w + xx];
        if (m === want) {
          v = want;
          break;
        }
      }
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = dilate ? 0 : 1;
      for (let d = -r; d <= r; d++) {
        const yy = y + d;
        const m = yy < 0 || yy >= h ? 0 : tmp[yy * w + x];
        if (m === want) {
          v = want;
          break;
        }
      }
      out[y * w + x] = v;
    }
  }
  return out;
}

/** Dominant thick stroke width (prefers the thickest strong peak ≥ 4 px). */
function wallStroke(mask: Uint8Array, t: Uint16Array): { T: number; strength: number } {
  const hist = new Float64Array(130);
  let dark = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    dark++;
    hist[Math.min(t[i], 129)]++;
  }
  if (!dark) return { T: 0, strength: 0 };
  const s = (i: number) => hist[i - 1] + hist[i] + hist[i + 1];
  let max = 0;
  for (let i = 4; i < 128; i++) max = Math.max(max, s(i));
  let T = 0;
  for (let i = 127; i >= 4; i--) {
    const v = s(i);
    if (v >= 0.45 * max && v >= s(i - 1) && v >= s(i + 1)) {
      T = i;
      break;
    }
  }
  return { T, strength: max / dark };
}

// ---------------------------------------------------------------------------
// Bands → segments (pixel space)
// ---------------------------------------------------------------------------

interface Seg {
  horizontal: boolean;
  /** Centre-line coordinate across the wall (y for horizontal, x for vertical). */
  c: number;
  /** Extent along the wall. */
  s: number;
  e: number;
  /** Thickness in px. */
  t: number;
}

const median = (a: number[]) => {
  const b = [...a].sort((x, y) => x - y);
  return b[b.length >> 1];
};

function extractBands(mask: Uint8Array, w: number, h: number, T: number, horizontal: boolean): Seg[] {
  const L = horizontal ? w : h;
  const R = horizontal ? h : w;
  const at = horizontal ? (i: number, j: number) => mask[j * w + i] : (i: number, j: number) => mask[i * w + j];
  const minLen = Math.max(Math.round(2.5 * T), 14);

  interface Band {
    a: number;
    b: number;
    starts: number[];
    ends: number[];
    ls: number;
    le: number;
  }
  let active: Band[] = [];
  const done: Band[] = [];
  for (let j = 0; j < R; j++) {
    const runs: [number, number][] = [];
    let i = 0;
    while (i < L) {
      if (!at(i, j)) {
        i++;
        continue;
      }
      const s = i;
      while (i < L && at(i, j)) i++;
      if (i - s >= minLen) runs.push([s, i - 1]);
    }
    const next: Band[] = [];
    const used = new Set<Band>();
    for (const [s, e] of runs) {
      let match: Band | null = null;
      for (const b of active) {
        if (used.has(b)) continue;
        const ov = Math.min(e, b.le) - Math.max(s, b.ls);
        if (ov >= 0.5 * Math.min(e - s, b.le - b.ls)) {
          match = b;
          break;
        }
      }
      if (match) {
        match.b = j;
        match.starts.push(s);
        match.ends.push(e);
        match.ls = s;
        match.le = e;
        used.add(match);
        next.push(match);
      } else {
        const nb: Band = { a: j, b: j, starts: [s], ends: [e], ls: s, le: e };
        used.add(nb);
        next.push(nb);
      }
    }
    for (const b of active) if (!used.has(b)) done.push(b);
    active = next;
  }
  done.push(...active);

  const out: Seg[] = [];
  for (const b of done) {
    const th = b.b - b.a + 1;
    if (th < Math.max(2, 0.4 * T) || th > 3.2 * T) continue;
    out.push({ horizontal, c: (b.a + b.b) / 2, s: median(b.starts), e: median(b.ends), t: th });
  }
  return out;
}

interface Gap {
  horizontal: boolean;
  c: number;
  from: number;
  to: number;
}

/** Merge collinear pieces. Small gaps close; door/window-sized gaps become openings. */
function mergeCollinear(segs: Seg[], T: number, ftPerPx: number, perp: Seg[] = []): { segs: Seg[]; gaps: Gap[] } {
  const sorted = [...segs].sort((a, b) => a.c - b.c);
  const clusters: Seg[][] = [];
  for (const s of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(s.c - last[0].c) < 0.7 * T) last.push(s);
    else clusters.push([s]);
  }
  const out: Seg[] = [];
  const gaps: Gap[] = [];
  for (const cl of clusters) {
    const lenSum = cl.reduce((a, s) => a + (s.e - s.s), 0) || 1;
    const c = cl.reduce((a, s) => a + s.c * (s.e - s.s), 0) / lenSum;
    const list = [...cl].sort((a, b) => a.s - b.s);
    let cur = { ...list[0], c };
    for (let k = 1; k < list.length; k++) {
      const n = list[k];
      const gap = n.s - cur.e;
      const gapFt = gap * ftPerPx;
      // Two doors side by side with a partition between them (e.g. two bedrooms
      // opening onto one passage): split the gap where the partition meets it.
      const splits = perp
        .filter((p) => p.c > cur.e + T && p.c < n.s - T && c >= p.s - 1.5 * T && c <= p.e + 1.5 * T)
        .sort((a, b) => a.c - b.c);
      if (splits.length && gap > 1.2 * T) {
        const parts: [number, number][] = [];
        let a = cur.e;
        for (const p of splits) {
          parts.push([a, p.c - p.t / 2]);
          a = p.c + p.t / 2;
        }
        parts.push([a, n.s]);
        if (parts.every(([x, y]) => (y - x) * ftPerPx >= 1.75 && (y - x) * ftPerPx <= 6.5)) {
          for (const [x, y] of parts) gaps.push({ horizontal: cur.horizontal, c, from: x, to: y });
          cur.e = Math.max(cur.e, n.e);
          cur.t = Math.max(cur.t, n.t);
          continue;
        }
      }
      if (gap <= 1.2 * T) {
        cur.e = Math.max(cur.e, n.e);
        cur.t = Math.max(cur.t, n.t);
      } else if (gapFt >= 2 && gapFt <= 6.5) {
        gaps.push({ horizontal: cur.horizontal, c, from: cur.e, to: n.s });
        cur.e = Math.max(cur.e, n.e);
        cur.t = Math.max(cur.t, n.t);
      } else {
        out.push(cur);
        cur = { ...n, c };
      }
    }
    out.push(cur);
  }
  return { segs: out, gaps };
}

/** Pull each wall end onto the centre line of a perpendicular wall it touches. */
function snapEnds(segs: Seg[], T: number): Seg[] {
  const H = segs.filter((s) => s.horizontal);
  const V = segs.filter((s) => !s.horizontal);
  const snapOne = (s: Seg, others: Seg[]): Seg => {
    const r = { ...s };
    const tol = 1.6 * T;
    for (const end of ["s", "e"] as const) {
      const pos = s[end];
      let best: Seg | null = null;
      let bestD = Infinity;
      for (const o of others) {
        const d = Math.abs(o.c - pos);
        if (d > tol) continue;
        if (s.c < o.s - tol || s.c > o.e + tol) continue;
        if (d < bestD) {
          bestD = d;
          best = o;
        }
      }
      if (best) r[end] = best.c;
      else r[end] = end === "s" ? pos + s.t / 2 : pos - s.t / 2; // free end: outer face → centre
    }
    return r;
  };
  return [...H.map((h) => snapOne(h, V)), ...V.map((v) => snapOne(v, H))].filter((s) => s.e - s.s > T);
}

/**
 * A wall that stops a door-width short of a perpendicular wall is almost always a
 * doorway at the corner (typical for the main entry). Extend the wall and record
 * the opening, so it becomes a door instead of a hole.
 */
function bridgeCornerGaps(segs: Seg[], gaps: Gap[], T: number, ftPerPx: number): { segs: Seg[]; gaps: Gap[] } {
  const out = segs.map((x) => ({ ...x }));
  const newGaps = [...gaps];
  const tol = 1.6 * T;
  for (const sg of out) {
    const others = out.filter((o) => o.horizontal !== sg.horizontal);
    for (const end of ["s", "e"] as const) {
      const pos = sg[end];
      const dir = end === "s" ? -1 : 1;
      const crosses = (o: Seg) => sg.c >= o.s - T && sg.c <= o.e + T;
      if (others.some((o) => crosses(o) && Math.abs(o.c - pos) < tol)) continue; // already joined
      let best: Seg | null = null;
      let bestD = Infinity;
      for (const o of others) {
        if (!crosses(o)) continue;
        const d = (o.c - pos) * dir - o.t / 2;
        if (d <= 0) continue;
        const ft = d * ftPerPx;
        if (ft >= 2.25 && ft <= 5.5 && d < bestD) {
          bestD = d;
          best = o;
        }
      }
      if (!best) continue;
      const face = best.c - (dir * best.t) / 2;
      newGaps.push({ horizontal: sg.horizontal, c: sg.c, from: Math.min(pos, face), to: Math.max(pos, face) });
      sg[end] = best.c;
    }
  }
  return { segs: out, gaps: newGaps };
}

// ---------------------------------------------------------------------------
// Plan building (feet)
// ---------------------------------------------------------------------------

const r2 = (v: number) => Math.round(v * 20) / 20; // 0.05 ft

interface Built {
  walls: Wall[];
  doors: Door[];
  windows: WindowEl[];
  rooms: Room[];
  roomAreas: { type: RoomType; area: number }[];
}

/** Square (Chebyshev) dilation of a 0/1 grid by r cells, separable. */
function dilate(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(m.length);
  const out = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) {
    let run = -1e9; // last set index seen
    const row = y * w;
    // forward + backward passes: distance to nearest set cell along the row
    const dist = new Int32Array(w).fill(1e9);
    for (let x = 0; x < w; x++) {
      if (m[row + x]) run = x;
      dist[x] = x - run;
    }
    run = 1e9;
    for (let x = w - 1; x >= 0; x--) {
      if (m[row + x]) run = x;
      dist[x] = Math.min(dist[x], run - x);
      if (dist[x] <= r) tmp[row + x] = 1;
    }
  }
  for (let x = 0; x < w; x++) {
    let run = -1e9;
    const dist = new Int32Array(h).fill(1e9);
    for (let y = 0; y < h; y++) {
      if (tmp[y * w + x]) run = y;
      dist[y] = y - run;
    }
    run = 1e9;
    for (let y = h - 1; y >= 0; y--) {
      if (tmp[y * w + x]) run = y;
      dist[y] = Math.min(dist[y], run - y);
      if (dist[y] <= r) out[y * w + x] = 1;
    }
  }
  return out;
}

function build(segsPx: Seg[], gapsPx: Gap[], T: number, s: number): Built {
  const walls: Wall[] = segsPx.map((g, i) => {
    const tFt = g.t * s;
    const thicknessFt = tFt >= 0.62 ? 0.75 : 0.5;
    const start: Point = g.horizontal ? { x: r2(g.s * s), y: r2(g.c * s) } : { x: r2(g.c * s), y: r2(g.s * s) };
    const end: Point = g.horizontal ? { x: r2(g.e * s), y: r2(g.c * s) } : { x: r2(g.c * s), y: r2(g.e * s) };
    return { id: `aw-${i}`, start, end, thickness: thicknessFt, height: 10 };
  });

  // ---- raster for rooms / exterior --------------------------------------
  const g = 0.25;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const w of walls) {
    minX = Math.min(minX, w.start.x, w.end.x);
    minY = Math.min(minY, w.start.y, w.end.y);
    maxX = Math.max(maxX, w.start.x, w.end.x);
    maxY = Math.max(maxY, w.start.y, w.end.y);
  }
  const M = 6; // margin (ft) – wider than the gap-closing radius used below
  const ox = minX - M;
  const oy = minY - M;
  const gw = Math.ceil((maxX - minX + 2 * M) / g);
  const gh = Math.ceil((maxY - minY + 2 * M) / g);
  const N = gw * gh;
  const wallCell = new Uint8Array(N);
  const markRect = (x0: number, y0: number, x1: number, y1: number) => {
    const a = Math.max(0, Math.floor((x0 - ox) / g));
    const b = Math.min(gw - 1, Math.ceil((x1 - ox) / g));
    const c = Math.max(0, Math.floor((y0 - oy) / g));
    const d = Math.min(gh - 1, Math.ceil((y1 - oy) / g));
    for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) wallCell[y * gw + x] = 1;
  };
  for (const w of walls) {
    const t = w.thickness / 2;
    markRect(Math.min(w.start.x, w.end.x) - t, Math.min(w.start.y, w.end.y) - t, Math.max(w.start.x, w.end.x) + t, Math.max(w.start.y, w.end.y) + t);
  }
  // label: -1 wall, 0 exterior, >0 room id
  const label = new Int32Array(N).fill(-2);
  for (let i = 0; i < N; i++) if (wallCell[i]) label[i] = -1;
  const queue = new Int32Array(N);
  const fill = (seed: number, id: number) => {
    let head = 0,
      tail = 0;
    queue[tail++] = seed;
    label[seed] = id;
    let count = 0;
    while (head < tail) {
      const i = queue[head++];
      count++;
      const x = i % gw;
      const y = (i / gw) | 0;
      const nb = [x > 0 ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, y > 0 ? i - gw : -1, y < gh - 1 ? i + gw : -1];
      for (const n of nb) {
        if (n >= 0 && label[n] === -2) {
          label[n] = id;
          queue[tail++] = n;
        }
      }
    }
    return count;
  };
  for (let x = 0; x < gw; x++) {
    if (label[x] === -2) fill(x, 0);
    const b = (gh - 1) * gw + x;
    if (label[b] === -2) fill(b, 0);
  }
  for (let y = 0; y < gh; y++) {
    if (label[y * gw] === -2) fill(y * gw, 0);
    const b = y * gw + gw - 1;
    if (label[b] === -2) fill(b, 0);
  }
  // An open doorway with no detected door (often the main entry) lets the
  // "outside" flood leak into the flat. Re-run the flood with walls thickened
  // enough to close door-sized gaps, then grow the result back to the walls:
  // anything it can't reach is really inside.
  {
    const r = Math.round(2.75 / g);
    const thick = dilate(wallCell, gw, gh, r);
    const reach = new Uint8Array(N);
    const q2: number[] = [];
    const seed = (i: number) => {
      if (!thick[i] && !reach[i]) {
        reach[i] = 1;
        q2.push(i);
      }
    };
    for (let x = 0; x < gw; x++) {
      seed(x);
      seed((gh - 1) * gw + x);
    }
    for (let y = 0; y < gh; y++) {
      seed(y * gw);
      seed(y * gw + gw - 1);
    }
    for (let h = 0; h < q2.length; h++) {
      const i = q2[h];
      const x = i % gw;
      if (x > 0) seed(i - 1);
      if (x < gw - 1) seed(i + 1);
      if (i >= gw) seed(i - gw);
      if (i < N - gw) seed(i + gw);
    }
    const outside = dilate(reach, gw, gh, r + 1);
    for (let i = 0; i < N; i++) if (label[i] === 0 && !outside[i]) label[i] = -2;
  }
  let nextId = 1;
  for (let i = 0; i < N; i++) if (label[i] === -2) fill(i, nextId++);

  interface Comp {
    id: number;
    n: number;
    sx: number;
    sy: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  }
  const comps = new Map<number, Comp>();
  for (let i = 0; i < N; i++) {
    const id = label[i];
    if (id <= 0) continue;
    const x = i % gw;
    const y = (i / gw) | 0;
    let c = comps.get(id);
    if (!c) {
      c = { id, n: 0, sx: 0, sy: 0, x0: x, y0: y, x1: x, y1: y };
      comps.set(id, c);
    }
    c.n++;
    c.sx += x;
    c.sy += y;
    c.x0 = Math.min(c.x0, x);
    c.y0 = Math.min(c.y0, y);
    c.x1 = Math.max(c.x1, x);
    c.y1 = Math.max(c.y1, y);
  }
  const areaOf = (id: number) => (id > 0 ? (comps.get(id)?.n ?? 0) * g * g : Infinity);
  const regionAt = (p: Point) => {
    const x = Math.floor((p.x - ox) / g);
    const y = Math.floor((p.y - oy) / g);
    if (x < 0 || y < 0 || x >= gw || y >= gh) return 0;
    return label[y * gw + x];
  };

  // ---- rooms ----------------------------------------------------------------
  const candidates = [...comps.values()]
    .map((c) => {
      const wFt = (c.x1 - c.x0 + 1) * g;
      const hFt = (c.y1 - c.y0 + 1) * g;
      return { c, area: c.n * g * g, minDim: Math.min(wFt, hFt), aspect: Math.max(wFt, hFt) / Math.max(0.1, Math.min(wFt, hFt)) };
    })
    .filter((r) => r.area >= 22 && r.minDim >= 3.5 && !(r.minDim < 4.5 && r.aspect > 2.5))
    .sort((a, b) => b.area - a.area);

  const typed: { comp: Comp; type: RoomType; area: number }[] = [];
  const big = candidates.filter((r) => r.area >= 48);
  const small = candidates.filter((r) => r.area < 48);
  big.forEach((r, i) => {
    let type: RoomType = "bedroom";
    if (i === 0) type = "living";
    else if (big.length >= 3 && i === big.length - 1) type = "kitchen";
    typed.push({ comp: r.c, type, area: r.area });
  });
  small.forEach((r) => typed.push({ comp: r.c, type: "bathroom", area: r.area }));

  const counts: Partial<Record<RoomType, number>> = {};
  const names: Record<RoomType, string> = {
    living: "Living Room",
    bedroom: "Bedroom",
    kitchen: "Kitchen",
    bathroom: "Bathroom",
    balcony: "Balcony",
    dining: "Dining",
    utility: "Utility",
  };
  const rooms: Room[] = typed.map((t, i) => {
    const n = (counts[t.type] = (counts[t.type] ?? 0) + 1);
    let name = names[t.type];
    if (t.type === "bedroom") name = n === 1 ? "Master Bedroom" : `Bedroom ${n}`;
    else if (n > 1) name = `${name} ${n}`;
    // label point: the room cell nearest its centroid (centroid can fall outside L-shapes)
    const cx = t.comp.sx / t.comp.n;
    const cy = t.comp.sy / t.comp.n;
    let best = { x: cx, y: cy };
    let bestD = Infinity;
    for (let y = t.comp.y0; y <= t.comp.y1; y++) {
      for (let x = t.comp.x0; x <= t.comp.x1; x++) {
        if (label[y * gw + x] !== t.comp.id) continue;
        const d = (x - cx) ** 2 + (y - cy) ** 2;
        if (d < bestD) {
          bestD = d;
          best = { x, y };
        }
      }
    }
    return {
      id: `ar-${i}`,
      name,
      type: t.type,
      position: { x: r2(ox + (best.x + 0.5) * g), y: r2(oy + (best.y + 0.5) * g) },
    };
  });

  // ---- openings ----------------------------------------------------------
  const doors: Door[] = [];
  const windows: WindowEl[] = [];
  interface Opening {
    i: number;
    wall: Wall;
    offset: number;
    width: number;
    leftR: number;
    rightR: number;
    exterior: boolean;
  }
  const openings: Opening[] = [];
  gapsPx.forEach((gp, i) => {
    const c = gp.c * s;
    const a = gp.from * s;
    const b = gp.to * s;
    const width = Math.round((b - a) * 4) / 4;
    const mid = (a + b) / 2;
    const wall = walls.find((w) => {
      const horiz = Math.abs(w.start.y - w.end.y) < 1e-6;
      if (horiz !== gp.horizontal) return false;
      const across = horiz ? w.start.y : w.start.x;
      if (Math.abs(across - c) > Math.max(T * s, 0.6)) return false;
      const lo = horiz ? Math.min(w.start.x, w.end.x) : Math.min(w.start.y, w.end.y);
      const hi = horiz ? Math.max(w.start.x, w.end.x) : Math.max(w.start.y, w.end.y);
      return a >= lo - 0.05 && b <= hi + 0.05;
    });
    if (!wall) return;
    const horiz = gp.horizontal;
    const startAlong = horiz ? wall.start.x : wall.start.y;
    const dirSign = (horiz ? wall.end.x - wall.start.x : wall.end.y - wall.start.y) >= 0 ? 1 : -1;
    const offset = Math.round((mid - startAlong) * dirSign * 20) / 20;
    // which region lies on each side (left normal = (d.y, -d.x))
    const d = horiz ? { x: dirSign, y: 0 } : { x: 0, y: dirSign };
    const nl = { x: d.y, y: -d.x };
    const centre = horiz ? { x: mid, y: c } : { x: c, y: mid };
    const probe = wall.thickness / 2 + 0.75;
    const leftR = regionAt({ x: centre.x + nl.x * probe, y: centre.y + nl.y * probe });
    const rightR = regionAt({ x: centre.x - nl.x * probe, y: centre.y - nl.y * probe });
    openings.push({ i, wall, offset, width, leftR, rightR, exterior: leftR === 0 || rightR === 0 });
  });

  // One main door: the door-sized outside opening that leads into the biggest room.
  const insideOf = (o: Opening) => (o.leftR === 0 ? o.rightR : o.leftR);
  const biggest = Math.max(0, ...[...comps.values()].map((c) => c.n * g * g));
  const mainDoor = openings
    .filter((o) => o.exterior && o.width >= 2.75 && o.width <= 6.5 && areaOf(insideOf(o)) >= 0.45 * biggest)
    // door-like width (~3.5 ft; windows are usually wider) and leading into a big room
    .map((o) => ({ o, score: Math.abs(o.width - 3.5) + 1.5 * (1 - areaOf(insideOf(o)) / biggest) }))
    .sort((a, b) => a.score - b.score)[0]?.o;

  for (const { i, wall, offset, width, leftR, rightR, exterior } of openings) {
    if (exterior && mainDoor?.i !== i) {
      windows.push({ id: `awin-${i}`, wallId: wall.id, offset, width, height: Math.min(4.5, Math.max(2, width * 0.8)), sillHeight: width < 3 ? 4.5 : 3 });
      continue;
    }
    let swing: "left" | "right";
    if (exterior) swing = leftR === 0 ? "right" : "left"; // main door opens inwards
    else swing = areaOf(leftR) <= areaOf(rightR) ? "left" : "right"; // into the smaller room (e.g. bathroom)
    doors.push({
      id: `ad-${i}`,
      wallId: wall.id,
      offset,
      width: Math.min(width, exterior ? 4 : 3.5),
      height: 7,
      type: exterior ? "main" : "hinged",
      hinge: "start",
      swing,
    });
  }

  return { walls, doors, windows, rooms, roomAreas: typed.map((t) => ({ type: t.type, area: t.area })) };
}

// ---------------------------------------------------------------------------

export async function detectFloorPlan(dataUrl: string, imageWidth: number): Promise<DetectOutput> {
  const fail = (message: string): DetectOutput => ({ ok: false, message, ftPerPx: 40 / imageWidth, walls: [], doors: [], windows: [], rooms: [] });
  const { lum, w, h } = await loadLuminance(dataUrl);
  const th = Math.min(190, Math.max(70, otsu(lum)));
  let mask: Uint8Array = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = lum[i] < th ? 1 : 0;

  let t = thickness(mask, w, h);
  let { T } = wallStroke(mask, t);
  const keep = (m: Uint8Array, tt: Uint16Array, TT: number) => {
    const out = new Uint8Array(m.length);
    // Interior partitions are often ~half as thick as outer walls (4½" vs 9"),
    // so keep anything ≥ 35% of the main wall stroke. Text, door arcs and
    // dimension lines are much thinner than that.
    const min = Math.max(3, Math.floor(TT * 0.35));
    let n = 0;
    for (let i = 0; i < m.length; i++) if (m[i] && tt[i] >= min) {
      out[i] = 1;
      n++;
    }
    return { out, n };
  };
  let kept = keep(mask, t, T);

  // Walls drawn as two thin parallel lines: close them into solid bands and retry.
  if (T < 4 || kept.n < 0.003 * w * h) {
    const r = Math.max(2, Math.round(Math.max(w, h) / 400));
    mask = morph(morph(mask, w, h, r, true), w, h, r, false);
    t = thickness(mask, w, h);
    ({ T } = wallStroke(mask, t));
    kept = keep(mask, t, T);
  }
  if (T < 3 || kept.n < 0.002 * w * h) return fail("Could not find thick wall lines in this image.");

  const raw = [...extractBands(kept.out, w, h, T, true), ...extractBands(kept.out, w, h, T, false)];
  if (raw.length < 3) return fail("Too few walls were recognised in this image.");

  // ---- scale estimate: thickest common wall ≈ 9" (0.75 ft) ----------------
  const weighted: number[] = [];
  for (const sg of raw) for (let k = 0; k < Math.max(1, Math.round((sg.e - sg.s) / 10)); k++) weighted.push(sg.t);
  weighted.sort((a, b) => a - b);
  const tThick = weighted[Math.floor(weighted.length * 0.8)] || T;
  let s = 0.75 / tThick;
  let ext = 0;
  {
    const xs = raw.flatMap((r) => (r.horizontal ? [r.s, r.e] : [r.c]));
    const ys = raw.flatMap((r) => (r.horizontal ? [r.c] : [r.s, r.e]));
    ext = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const ftExt = ext * s;
    if (ftExt < 18 || ftExt > 150) s = 45 / ext;
  }

  const run = (scale: number) => {
    const H = raw.filter((r) => r.horizontal);
    const V = raw.filter((r) => !r.horizontal);
    const mh = mergeCollinear(H, T, scale, V);
    const mv = mergeCollinear(V, T, scale, H);
    const snapped = snapEnds([...mh.segs, ...mv.segs], T);
    const bridged = bridgeCornerGaps(snapped, [...mh.gaps, ...mv.gaps], T, scale);
    return build(bridged.segs, bridged.gaps, T, scale);
  };

  let built = run(s);
  // Sanity check with room sizes: typical Indian flat rooms are ~80–200 sq ft.
  const living = built.roomAreas.filter((r) => r.type !== "bathroom").map((r) => r.area);
  if (living.length) {
    const med = median(living);
    if (med < 60 || med > 280) {
      const f = Math.min(2.5, Math.max(0.4, Math.sqrt(130 / med)));
      s *= f;
      if (ext * s >= 12 && ext * s <= 200) built = run(s);
    }
  }

  if (built.walls.length < 4) return fail("Only a few walls were recognised in this image.");
  return {
    ok: true,
    message: `Found ${built.walls.length} walls, ${built.doors.length} doors, ${built.windows.length} windows and ${built.rooms.length} rooms.`,
    ftPerPx: (s * w) / imageWidth,
    walls: built.walls,
    doors: built.doors,
    windows: built.windows,
    rooms: built.rooms,
  };
}
