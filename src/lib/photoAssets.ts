import * as THREE from "three";
import type { FurnitureKind, RoomType } from "@/types/plan";

/**
 * Photo-real assets (all CC0 from Poly Haven, stored in /public/assets):
 * PBR textures, glTF furniture models and an indoor HDRI. Used only in
 * "Realistic" quality, so the Fast mode never downloads them.
 */

export const HDRI_URL = "/assets/hdri/lebombo_1k.hdr";

// ---------------------------------------------------------------------------
// PBR textures
// ---------------------------------------------------------------------------

const loader = typeof window !== "undefined" ? new THREE.TextureLoader() : null;
const texCache = new Map<string, THREE.Texture>();

/**
 * Load (once) a repeating texture and hand it to `onReady` when its image has
 * arrived – immediately if it is already cached. The texture is passed as an
 * argument, so callers never touch a variable that isn't assigned yet.
 */
function tex(url: string, srgb: boolean, onReady: (t: THREE.Texture) => void): void {
  if (!loader) return;
  let t = texCache.get(url);
  if (t) {
    if (t.image) onReady(t);
    else (t.userData.waiters as ((t: THREE.Texture) => void)[]).push(onReady);
    return;
  }
  const waiters: ((t: THREE.Texture) => void)[] = [onReady];
  const loaded = loader.load(url, (tx) => waiters.splice(0).forEach((f) => f(tx)));
  loaded.userData.waiters = waiters;
  loaded.wrapS = loaded.wrapT = THREE.RepeatWrapping;
  loaded.anisotropy = 8;
  if (srgb) loaded.colorSpace = THREE.SRGBColorSpace;
  t = loaded;
  texCache.set(url, t);
}

interface PhotoSpec {
  /** Poly Haven texture id (files: <id>_diff.jpg, _nor.jpg, _rough.jpg). */
  id: string;
  /** Use the photo colour (diffuse); otherwise only relief + roughness, keeping our colour. */
  diffuse: boolean;
  /** Tint multiplied with the diffuse photo (or the base colour when diffuse = false). */
  color?: string;
  normalScale?: number;
  roughness?: number;
  envMapIntensity?: number;
}

const photoMatCache = new Map<string, THREE.MeshStandardMaterial>();

/**
 * Material with photo textures. It renders immediately with the base colour
 * and picks up each map as soon as it has downloaded.
 */
export function photoMaterial(spec: PhotoSpec, extra?: Partial<THREE.MeshStandardMaterialParameters>): THREE.MeshStandardMaterial {
  const key = JSON.stringify([spec, extra]);
  let m = photoMatCache.get(key);
  if (m) return m;
  const mat = new THREE.MeshStandardMaterial({
    color: spec.color ?? "#ffffff",
    roughness: spec.roughness ?? 1,
    metalness: 0,
    envMapIntensity: spec.envMapIntensity ?? 1,
    ...extra,
  });
  m = mat;
  const base = `/assets/textures/${spec.id}`;
  const ns = spec.normalScale ?? 1;
  if (spec.diffuse) {
    tex(`${base}_diff.jpg`, true, (t) => {
      mat.map = t;
      mat.needsUpdate = true;
    });
  }
  tex(`${base}_nor.jpg`, false, (t) => {
    mat.normalMap = t;
    mat.normalScale.set(ns, ns);
    mat.needsUpdate = true;
  });
  tex(`${base}_rough.jpg`, false, (t) => {
    mat.roughnessMap = t;
    mat.needsUpdate = true;
  });
  photoMatCache.set(key, m);
  return m;
}

/** Floors: texture + how many ft one repeat covers. */
const FLOORS: Record<"base" | RoomType, { spec: PhotoSpec; size: number }> = {
  base: { spec: { id: "marble_01", diffuse: true, roughness: 0.6, envMapIntensity: 1.1 }, size: 6 },
  living: { spec: { id: "marble_01", diffuse: true, roughness: 0.6, envMapIntensity: 1.1 }, size: 6 },
  dining: { spec: { id: "marble_01", diffuse: true, roughness: 0.6, envMapIntensity: 1.1 }, size: 6 },
  bedroom: { spec: { id: "laminate_floor_02", diffuse: true, envMapIntensity: 0.8 }, size: 7 },
  kitchen: { spec: { id: "floor_tiles_06", diffuse: true, envMapIntensity: 1 }, size: 5 },
  bathroom: { spec: { id: "anti_skid_tiles", diffuse: true, envMapIntensity: 0.7 }, size: 3.5 },
  utility: { spec: { id: "anti_skid_tiles", diffuse: true, envMapIntensity: 0.7 }, size: 3.5 },
  balcony: { spec: { id: "brown_floor_tiles", diffuse: true, envMapIntensity: 0.7 }, size: 4 },
};

export function photoFloor(kind: "base" | RoomType): { material: THREE.MeshStandardMaterial; size: number } {
  const f = FLOORS[kind];
  return {
    material: photoMaterial(f.spec, kind === "base" ? {} : { polygonOffset: true, polygonOffsetFactor: -1 }),
    size: f.size,
  };
}

/** Painted plaster: real wall relief, our paint colour. One repeat = WALL_TEX_FT. */
export const WALL_TEX_FT = 6;
export function photoWall(color: string): THREE.MeshStandardMaterial {
  return photoMaterial({ id: "beige_wall_001", diffuse: false, color, normalScale: 0.8 });
}

/** Furniture colours → photo wood / fabric. Returns null for colours that stay plain. */
const FURNITURE_PHOTO: Record<string, PhotoSpec> = {
  // woods (see COLORS in materials.ts)
  "#c49a6c": { id: "oak_veneer_01", diffuse: true },
  "#8a5a36": { id: "oak_veneer_01", diffuse: true, color: "#b07a52" },
  "#5a3620": { id: "mocha_oak_veneer", diffuse: true, color: "#9c7a66" },
  "#7a5236": { id: "mocha_oak_veneer", diffuse: true },
  "#d9cbb6": { id: "oak_veneer_01", diffuse: true, color: "#f1e6d6" },
  "#9a6a3c": { id: "oak_veneer_01", diffuse: true, color: "#c08a5a" },
  // fabrics
  "#7d8a99": { id: "hessian_230", diffuse: false, color: "#7d8a99", normalScale: 0.9 },
  "#c9b79c": { id: "hessian_230", diffuse: false, color: "#c9b79c", normalScale: 0.9 },
  "#6f8fb0": { id: "hessian_230", diffuse: false, color: "#6f8fb0", normalScale: 0.7 },
  "#f3efe7": { id: "hessian_230", diffuse: false, color: "#f3efe7", normalScale: 0.5 },
  "#8a7f72": { id: "hessian_230", diffuse: false, color: "#8a7f72", normalScale: 0.9 },
};
/** One texture repeat covers this many ft on furniture. */
export const FURNITURE_TEX_FT = 2.5;

export function photoFurniture(color: string): THREE.MeshStandardMaterial | null {
  const spec = FURNITURE_PHOTO[color.toLowerCase()];
  return spec ? photoMaterial(spec) : null;
}

// ---------------------------------------------------------------------------
// glTF furniture models
// ---------------------------------------------------------------------------

export interface ModelSpec {
  url: string;
  /** Extra rotation so the model's front faces +z and its long side runs along x. */
  rotY: number;
  /** Target height in ft (width/depth are fitted to the item's footprint). */
  height: number;
  /** Cast shadows (off for very dense models like plants – AO still grounds them). */
  shadow?: boolean;
}

const M = (id: string, rotY: number, height: number): ModelSpec => ({ url: `/assets/models/${id}/${id}.gltf`, rotY, height });

export const MODELS: Partial<Record<FurnitureKind, ModelSpec>> = {
  sofa3: M("sofa_03", 0, 3.1),
  armchair: M("modern_arm_chair_01", 0, 3.2),
  coffeeTable: M("modern_coffee_table_01", Math.PI / 2, 1.3),
  chair: M("dining_chair_02", 0, 3.2),
  sideTable: M("side_table_01", 0, 1.8),
  plant: { ...M("potted_plant_02", 0, 2.8), shadow: false },
  bookshelf: M("wooden_display_shelves_01", -Math.PI / 2, 5.2),
  cafeTable: M("round_wooden_table_01", 0, 2.4),
};

export const CEILING_FAN = M("ceiling_fan", 0, 1.6);
/** Fan sweep in ft (48" fan). */
export const CEILING_FAN_DIAMETER = 4;
