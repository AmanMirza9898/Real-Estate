import * as THREE from "three";
import type { RoomType } from "@/types/plan";

/**
 * Shared, cached materials and procedural canvas textures. Everything is
 * generated in-browser so the viewer has zero external asset requests.
 */

const matCache = new Map<string, THREE.MeshStandardMaterial>();

export function mat(color: string, roughness = 0.7, metalness = 0, extra?: Partial<THREE.MeshStandardMaterialParameters>) {
  const key = `${color}|${roughness}|${metalness}|${extra ? JSON.stringify(extra) : ""}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
    matCache.set(key, m);
  }
  return m;
}

export const COLORS = {
  plaster: "#f4f0e8",
  wallCap: "#5b5e66",
  wood: "#8a5a36",
  woodDark: "#5a3620",
  woodLight: "#c49a6c",
  fabric: "#7d8a99",
  fabricWarm: "#c9b79c",
  white: "#f7f7f5",
  granite: "#26272b",
  steel: "#b9bec4",
  black: "#18191c",
  glass: "#a9cfe0",
  aluminium: "#d3d6da",
  plant: "#4f8a4b",
  terracotta: "#b5653b",
};

// ---------------------------------------------------------------------------
// Normal maps (generated from height canvases) for a less "flat CG" look
// ---------------------------------------------------------------------------

/** Turn a grayscale height canvas into a tangent-space normal map. */
function normalFromHeight(src: HTMLCanvasElement, strength: number): THREE.CanvasTexture {
  const w = src.width;
  const h = src.height;
  const data = src.getContext("2d")!.getImageData(0, 0, w, h).data;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const octx = out.getContext("2d")!;
  const img = octx.createImageData(w, h);
  const H = (x: number, y: number) => data[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      img.data[i] = (-dx / len) * 127 + 128;
      img.data[i + 1] = (dy / len) * 127 + 128;
      img.data[i + 2] = (1 / len) * 127 + 128;
      img.data[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(out);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

let plasterNormalTex: THREE.Texture | null = null;
/** Subtle hand-applied plaster / putty texture. One repeat covers PLASTER_TEX_FT. */
export const PLASTER_TEX_FT = 6;
export function plasterNormal(): THREE.Texture {
  if (plasterNormalTex) return plasterNormalTex;
  const px = 256;
  const c = document.createElement("canvas");
  c.width = c.height = px;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, px, px);
  // Soft blotches + fine grain, drawn wrapped so the texture tiles seamlessly.
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * px;
    const y = Math.random() * px;
    const r = 2 + Math.random() * 10;
    const v = 128 + (Math.random() - 0.5) * 30;
    ctx.fillStyle = `rgba(${v},${v},${v},0.25)`;
    for (const ox of [-px, 0, px])
      for (const oy of [-px, 0, px]) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
  }
  for (let i = 0; i < px * 40; i++) {
    const v = 128 + (Math.random() - 0.5) * 60;
    ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    ctx.fillRect(Math.random() * px, Math.random() * px, 1, 1);
  }
  plasterNormalTex = normalFromHeight(c, 1.6);
  return plasterNormalTex;
}

const wallMatCache = new Map<string, THREE.MeshStandardMaterial>();
/** Painted / plaster wall face with a subtle surface texture. */
export function wallMaterial(color: string, textured: boolean): THREE.MeshStandardMaterial {
  const key = `${color}|${textured}`;
  let m = wallMatCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0 });
    if (textured) {
      m.normalMap = plasterNormal();
      m.normalScale = new THREE.Vector2(0.35, 0.35);
    }
    wallMatCache.set(key, m);
  }
  return m;
}

/**
 * Box geometry whose UVs are in world units (ft / texFt), so textures keep
 * their real-world scale on wall pieces of any size.
 */
export function worldUVBox(sx: number, sy: number, sz: number, texFt: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // Face order: +x, -x, +y, -y, +z, -z; 4 vertices each. [u span, v span] per face.
  const spans: [number, number][] = [
    [sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy],
  ];
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, (uv.getX(i) * spans[f][0]) / texFt, (uv.getY(i) * spans[f][1]) / texFt);
    }
  }
  uv.needsUpdate = true;
  return g;
}

export const glassMaterial = new THREE.MeshStandardMaterial({
  color: COLORS.glass,
  roughness: 0.05,
  metalness: 0.1,
  transparent: true,
  opacity: 0.28,
  depthWrite: false,
  side: THREE.DoubleSide,
});

// ---------------------------------------------------------------------------
// Procedural floor textures
// ---------------------------------------------------------------------------

interface TexSpec {
  /** Real-world size covered by one texture repeat, in ft. */
  size: number;
  draw: (ctx: CanvasRenderingContext2D, px: number) => void;
}

function noise(ctx: CanvasRenderingContext2D, px: number, amount: number, count: number) {
  for (let i = 0; i < count; i++) {
    const v = Math.random() * amount;
    ctx.fillStyle = `rgba(0,0,0,${v})`;
    ctx.fillRect(Math.random() * px, Math.random() * px, 2, 2);
  }
}

function tiles(base: string, grout: string, n: number, variance = 6): TexSpec["draw"] {
  return (ctx, px) => {
    const t = px / n;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const c = new THREE.Color(base).offsetHSL(0, 0, (Math.random() - 0.5) * variance * 0.01);
        ctx.fillStyle = `#${c.getHexString()}`;
        ctx.fillRect(i * t, j * t, t, t);
      }
    }
    noise(ctx, px, 0.04, px * 4);
    ctx.strokeStyle = grout;
    ctx.lineWidth = Math.max(1, px / 256);
    for (let i = 0; i <= n; i++) {
      ctx.beginPath();
      ctx.moveTo(i * t, 0);
      ctx.lineTo(i * t, px);
      ctx.moveTo(0, i * t);
      ctx.lineTo(px, i * t);
      ctx.stroke();
    }
  };
}

function woodPlanks(): TexSpec["draw"] {
  return (ctx, px) => {
    const rows = 8;
    const h = px / rows;
    for (let r = 0; r < rows; r++) {
      const shift = (r % 2) * px * 0.45 + Math.random() * px * 0.1;
      for (let k = -1; k < 2; k++) {
        const c = new THREE.Color("#b07d4f").offsetHSL(0, (Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.08);
        ctx.fillStyle = `#${c.getHexString()}`;
        ctx.fillRect(shift + k * px, r * h, px, h);
        ctx.strokeStyle = "rgba(60,35,15,0.55)";
        ctx.lineWidth = 2;
        ctx.strokeRect(shift + k * px, r * h, px, h);
      }
      for (let g = 0; g < 14; g++) {
        ctx.strokeStyle = `rgba(80,45,20,${0.05 + Math.random() * 0.1})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        const y = r * h + Math.random() * h;
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(px * 0.3, y + 3, px * 0.6, y - 3, px, y);
        ctx.stroke();
      }
    }
  };
}

const FLOOR_SPECS: Record<"base" | RoomType, TexSpec> = {
  base: { size: 8, draw: tiles("#e8e1d5", "#cfc6b7", 4, 4) }, // 2'×2' vitrified
  living: { size: 8, draw: tiles("#ece6dc", "#d2c9ba", 4, 4) },
  dining: { size: 8, draw: tiles("#ece6dc", "#d2c9ba", 4, 4) },
  bedroom: { size: 8, draw: woodPlanks() }, // laminate
  kitchen: { size: 8, draw: tiles("#d9d4cc", "#a9a297", 4, 6) },
  bathroom: { size: 4, draw: tiles("#b9c4c9", "#8c979c", 4, 8) }, // 1'×1' anti-skid
  utility: { size: 4, draw: tiles("#c3c0b8", "#8f8b82", 4, 8) },
  balcony: { size: 4, draw: tiles("#b8754e", "#7e4c31", 4, 10) }, // terracotta
};

const texCache = new Map<string, THREE.Texture>();
const floorNormalCache = new Map<string, THREE.Texture>();

export function floorTexture(kind: "base" | RoomType): { map: THREE.Texture; size: number } {
  const spec = FLOOR_SPECS[kind];
  let tex = texCache.get(kind);
  if (!tex) {
    const px = 512;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = px;
    const ctx = canvas.getContext("2d")!;
    spec.draw(ctx, px);
    tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    texCache.set(kind, tex);
    // Grout lines / plank gaps are the darkest pixels → use luminance as height.
    floorNormalCache.set(kind, normalFromHeight(canvas, kind === "bedroom" ? 2.5 : 4));
  }
  return { map: tex, size: spec.size };
}

const floorMatCache = new Map<string, THREE.MeshStandardMaterial>();

/** `realistic` adds grout / plank relief and a glossier, reflective finish (needs an environment map). */
export function floorMaterial(kind: "base" | RoomType, realistic = false): THREE.MeshStandardMaterial {
  const key = `${kind}|${realistic}`;
  let m = floorMatCache.get(key);
  if (!m) {
    const { map } = floorTexture(kind);
    const glossy = kind === "base" || kind === "living" || kind === "dining" || kind === "kitchen";
    m = new THREE.MeshStandardMaterial({
      map,
      roughness: realistic ? (kind === "bedroom" ? 0.42 : glossy ? 0.16 : 0.5) : kind === "bedroom" ? 0.6 : 0.35,
      metalness: 0,
      polygonOffset: kind !== "base",
      polygonOffsetFactor: -1,
    });
    if (realistic) {
      m.normalMap = floorNormalCache.get(kind) ?? null;
      m.normalScale = new THREE.Vector2(0.6, 0.6);
      m.envMapIntensity = glossy ? 1.2 : 0.7;
    }
    floorMatCache.set(key, m);
  }
  return m;
}

/** A plane geometry lying on XZ whose UVs are in world-feet / textureSize (so tiles stay true-to-scale). */
export function worldUVPlane(width: number, depth: number, texSize: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(width, depth);
  g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (uv.getX(i) * width) / texSize, (uv.getY(i) * depth) / texSize);
  }
  uv.needsUpdate = true;
  return g;
}
