"use client";

import { createContext, useContext, useMemo, useRef, type ReactNode } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import type { FloorPlan, FurnitureItem } from "@/types/plan";
import { COLORS, mat, worldUVBox } from "@/lib/materials";
import { FURNITURE_TEX_FT, MODELS, photoFurniture } from "@/lib/photoAssets";
import { FittedModel } from "./Models";
import type { RoomLayout } from "@/lib/rooms";
import { effectiveFurniture, footprint } from "@/lib/furniture";
import { furnDrag } from "@/lib/runtime";
import { dragFurniture, useInteractStore } from "@/store/useInteractStore";
import { useProjectStore } from "@/store/useProjectStore";

/**
 * Lightweight procedural furniture. Each piece is built facing +z with its
 * origin on the floor, then placed/rotated by its FurnitureItem.
 */

type V3 = [number, number, number];

/** True in "Realistic" quality: photo textures + real models. */
const PhotoContext = createContext(false);

/** Box whose position is given by its bottom-centre (easier to stack furniture). */
function B({ p, s, c, r = 0.7, m = 0, shadow = true }: { p: V3; s: V3; c: string; r?: number; m?: number; shadow?: boolean }) {
  const photo = useContext(PhotoContext);
  const photoMat = photo ? photoFurniture(c) : null;
  // World-scaled UVs so wood grain / weave keep their real size on any box.
  const geom = useMemo(() => (photoMat ? worldUVBox(s[0], s[1], s[2], FURNITURE_TEX_FT) : null), [photoMat, s[0], s[1], s[2]]); // eslint-disable-line react-hooks/exhaustive-deps
  if (photoMat && geom) {
    return <mesh castShadow={shadow} receiveShadow position={[p[0], p[1] + s[1] / 2, p[2]]} material={photoMat} geometry={geom} />;
  }
  return (
    <mesh castShadow={shadow} receiveShadow position={[p[0], p[1] + s[1] / 2, p[2]]} material={mat(c, r, m)}>
      <boxGeometry args={s} />
    </mesh>
  );
}

function Cyl({ p, rt, rb, h, c, r = 0.6, m = 0, seg = 20 }: { p: V3; rt: number; rb: number; h: number; c: string; r?: number; m?: number; seg?: number }) {
  return (
    <mesh castShadow receiveShadow position={[p[0], p[1] + h / 2, p[2]]} material={mat(c, r, m)}>
      <cylinderGeometry args={[rt, rb, h, seg]} />
    </mesh>
  );
}

function G({ p = [0, 0, 0], ry = 0, children }: { p?: V3; ry?: number; children: ReactNode }) {
  return (
    <group position={p} rotation={[0, ry, 0]}>
      {children}
    </group>
  );
}

// ---------------------------------------------------------------------------
// Pieces (each built facing +z, i.e. its "front" towards local +z)
// ---------------------------------------------------------------------------

function Bed({ w, l }: { w: number; l: number }) {
  return (
    <group>
      <B p={[0, 0, 0]} s={[w, 1.15, l]} c={COLORS.wood} r={0.6} />
      <B p={[0, 1.15, 0.1]} s={[w - 0.2, 0.65, l - 0.35]} c="#f3efe7" r={0.9} />
      <B p={[0, 1.78, 0.75]} s={[w - 0.1, 0.1, l * 0.55]} c="#6f8fb0" r={0.95} />
      <B p={[0, 0, -l / 2 - 0.12]} s={[w + 0.3, 3.6, 0.3]} c={COLORS.fabricWarm} r={0.95} />
      {[-1, 1].map((s) => (
        <B key={s} p={[(s * w) / 4.2, 1.8, -l / 2 + 0.85]} s={[w / 2.6, 0.38, 1.1]} c="#ffffff" r={0.95} />
      ))}
    </group>
  );
}

function SideTable() {
  return (
    <group>
      <B p={[0, 0, 0]} s={[1.5, 1.8, 1.3]} c={COLORS.woodDark} r={0.6} />
      <Cyl p={[0, 1.8, 0]} rt={0.12} rb={0.18} h={0.8} c="#d8d2c4" />
      <Cyl p={[0, 2.5, 0]} rt={0.3} rb={0.45} h={0.6} c="#f5ead4" r={0.95} />
    </group>
  );
}

function Wardrobe({ len }: { len: number }) {
  const doors = Math.max(2, Math.round(len / 2));
  return (
    <group>
      <B p={[0, 0, 0]} s={[len, 7, 2]} c="#d9cbb6" r={0.55} />
      {Array.from({ length: doors - 1 }, (_, i) => (
        <B key={i} p={[-len / 2 + ((i + 1) * len) / doors, 0.1, 1.0]} s={[0.04, 6.8, 0.03]} c="#9c8a70" shadow={false} />
      ))}
      {Array.from({ length: doors }, (_, i) => (
        <B key={`h${i}`} p={[-len / 2 + ((i + 0.5) * len) / doors + (i % 2 ? -0.35 : 0.35), 3, 1.02]} s={[0.05, 1, 0.06]} c={COLORS.steel} m={0.8} r={0.3} shadow={false} />
      ))}
    </group>
  );
}

function LSofa({ w, chaise }: { w: number; chaise: number }) {
  const d = 3;
  const c = COLORS.fabric;
  return (
    <group>
      {/* main run, back towards -z… rotated by caller to face the TV */}
      <B p={[0, 0, 0]} s={[w, 1.4, d]} c={c} r={0.95} />
      <B p={[0, 1.4, -d / 2 + 0.4]} s={[w, 1.4, 0.8]} c={c} r={0.95} />
      {/* chaise on +x end, extending forward */}
      <B p={[w / 2 - 1.4, 0, d / 2 + chaise / 2 - 0.01]} s={[2.8, 1.4, chaise]} c={c} r={0.95} />
      <B p={[-w / 2 + 0.3, 0, 0]} s={[0.6, 2.1, d]} c={c} r={0.95} />
      {[-1, 0, 1].map((i) => (
        <B key={i} p={[(i * w) / 3.4, 1.4, -d / 2 + 1.0]} s={[1.4, 1.2, 0.4]} c="#e8d9b5" r={0.95} />
      ))}
    </group>
  );
}

function TVUnit({ w }: { w: number }) {
  return (
    <group>
      {/* wall panel */}
      <B p={[0, 0, 0.05]} s={[w + 1.5, 8, 0.1]} c="#7a5236" r={0.6} />
      <B p={[0, 0.3, 0.55]} s={[w, 1.4, 1.1]} c="#efe9df" r={0.5} />
      <B p={[0, 3.6, 0.17]} s={[w * 0.72, w * 0.72 * 0.5625, 0.12]} c={COLORS.black} r={0.2} />
    </group>
  );
}

function CoffeeTable() {
  return (
    <group>
      <B p={[0, 1.25, 0]} s={[3.6, 0.15, 2]} c={COLORS.woodLight} r={0.4} />
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => <B key={`${sx}${sz}`} p={[sx * 1.6, 0, sz * 0.8]} s={[0.15, 1.25, 0.15]} c={COLORS.woodDark} />),
      )}
    </group>
  );
}

function Rug({ w, d }: { w: number; d: number }) {
  return <B p={[0, 0.015, 0]} s={[w, 0.03, d]} c="#b98e6a" r={1} shadow={false} />;
}

function Chair({ c = COLORS.wood }: { c?: string }) {
  const photo = useContext(PhotoContext);
  const simple = <SimpleChair c={c} />;
  if (photo && MODELS.chair) return <FittedModel spec={MODELS.chair} w={1.5} d={1.5} height={MODELS.chair.height} fallback={simple} />;
  return simple;
}

function SimpleChair({ c }: { c: string }) {
  return (
    <group>
      <B p={[0, 1.4, 0]} s={[1.5, 0.15, 1.5]} c={c} />
      <B p={[0, 1.55, -0.68]} s={[1.5, 1.6, 0.14]} c={c} />
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => <B key={`${sx}${sz}`} p={[sx * 0.62, 0, sz * 0.62]} s={[0.12, 1.4, 0.12]} c={c} />),
      )}
    </group>
  );
}

function DiningSet({ seats }: { seats: 4 | 6 }) {
  const len = seats === 6 ? 6 : 4.5;
  const per = seats / 2;
  return (
    <group>
      <B p={[0, 2.4, 0]} s={[3, 0.15, len]} c={COLORS.woodLight} r={0.35} />
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => <B key={`${sx}${sz}`} p={[sx * 1.3, 0, sz * (len / 2 - 0.3)]} s={[0.2, 2.4, 0.2]} c={COLORS.woodDark} />),
      )}
      {[-1, 1].map((side) =>
        Array.from({ length: per }, (_, i) => (
          <G key={`${side}${i}`} p={[side * 2.1, 0, -len / 2 + ((i + 0.5) * len) / per]} ry={side * -Math.PI / 2}>
            <Chair />
          </G>
        )),
      )}
    </group>
  );
}

function Plant({ s = 1 }: { s?: number }) {
  return (
    <group scale={s}>
      <Cyl p={[0, 0, 0]} rt={0.55} rb={0.4} h={1.2} c={COLORS.terracotta} r={0.9} />
      <mesh castShadow position={[0, 2, 0]} material={mat(COLORS.plant, 0.9)}>
        <icosahedronGeometry args={[0.95, 1]} />
      </mesh>
    </group>
  );
}

function Hob() {
  return (
    <group>
      <B p={[0, 0, 0]} s={[2.4, 0.06, 1.6]} c={COLORS.black} r={0.15} />
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => <Cyl key={`${sx}${sz}`} p={[sx * 0.6, 0.06, sz * 0.4]} rt={0.22} rb={0.22} h={0.05} c="#3a3b40" m={0.6} />),
      )}
    </group>
  );
}

function Sink() {
  return (
    <group>
      <B p={[0, -0.02, 0]} s={[2, 0.06, 1.5]} c={COLORS.steel} m={0.85} r={0.25} />
      <B p={[0, 0.0, 0]} s={[1.6, 0.05, 1.1]} c="#8d9298" m={0.85} r={0.3} shadow={false} />
      <Cyl p={[0, 0, -0.6]} rt={0.05} rb={0.07} h={1.1} c={COLORS.steel} m={0.9} r={0.2} />
    </group>
  );
}

function WC() {
  return (
    <group>
      <B p={[0, 0, -0.95]} s={[1.4, 2.6, 0.55]} c={COLORS.white} r={0.2} />
      <Cyl p={[0, 0, 0]} rt={0.62} rb={0.45} h={1.3} c={COLORS.white} r={0.2} />
      <B p={[0, 1.3, -0.15]} s={[1.25, 0.08, 1.45]} c="#fbfbfb" r={0.2} />
    </group>
  );
}

function Basin() {
  return (
    <group>
      <B p={[0, 0, 0]} s={[1.8, 2.6, 1.3]} c={COLORS.woodLight} r={0.5} />
      <B p={[0, 2.6, 0.05]} s={[1.6, 0.3, 1.1]} c={COLORS.white} r={0.15} />
      <Cyl p={[0, 2.9, -0.4]} rt={0.04} rb={0.06} h={0.55} c={COLORS.steel} m={0.9} r={0.2} />
      <B p={[0, 4.2, -0.62]} s={[1.6, 2.2, 0.05]} c="#cfe3ea" m={0.9} r={0.05} />
    </group>
  );
}

function Shower({ tray }: { tray: number }) {
  return (
    <group>
      <B p={[0, 0, 0]} s={[tray, 0.08, tray]} c="#dfe4e6" r={0.4} shadow={false} />
      <Cyl p={[0, 0, -tray / 2 + 0.1]} rt={0.05} rb={0.05} h={6.6} c={COLORS.steel} m={0.9} r={0.2} />
      <Cyl p={[0, 6.4, -tray / 2 + 0.5]} rt={0.35} rb={0.3} h={0.08} c={COLORS.steel} m={0.9} r={0.2} />
    </group>
  );
}

function WashingMachine() {
  return (
    <group>
      <B p={[0, 0, 0]} s={[2, 2.8, 2]} c={COLORS.white} r={0.3} />
      <mesh position={[0, 1.3, 1.01]} rotation={[Math.PI / 2, 0, 0]} material={mat("#40464d", 0.15, 0.4)}>
        <cylinderGeometry args={[0.6, 0.6, 0.04, 28]} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Extra pieces for the catalog
// ---------------------------------------------------------------------------

function Sofa3({ w }: { w: number }) {
  const c = "#8a7f72";
  return (
    <group>
      <B p={[0, 0, 0]} s={[w, 1.4, 3]} c={c} r={0.95} />
      <B p={[0, 1.4, -1.1]} s={[w, 1.5, 0.8]} c={c} r={0.95} />
      {[-1, 1].map((s) => (
        <B key={s} p={[s * (w / 2 - 0.3), 0, 0]} s={[0.6, 2.1, 3]} c={c} r={0.95} />
      ))}
      {[-1, 0, 1].map((i) => (
        <B key={i} p={[(i * (w - 1.2)) / 3, 1.4, 0.15]} s={[(w - 1.4) / 3, 0.35, 2]} c="#9a9083" r={0.95} />
      ))}
    </group>
  );
}

function Armchair() {
  const c = COLORS.fabricWarm;
  return (
    <group>
      <B p={[0, 0, 0]} s={[2.4, 1.4, 2.6]} c={c} r={0.95} />
      <B p={[0, 1.4, -1]} s={[2.4, 1.5, 0.6]} c={c} r={0.95} />
      {[-1, 1].map((s) => (
        <B key={s} p={[s * 1.15, 0, 0]} s={[0.4, 2.1, 2.6]} c={c} r={0.95} />
      ))}
    </group>
  );
}

function Counter({ w, children }: { w: number; children?: ReactNode }) {
  const H = 2.75;
  return (
    <group>
      <B p={[0, 0, 0]} s={[w, H - 0.15, 2]} c="#e9e3d8" r={0.5} />
      <B p={[0, H - 0.15, 0.05]} s={[w, 0.15, 2.1]} c={COLORS.granite} r={0.25} />
      {children}
    </group>
  );
}

function CounterHob({ w, v }: { w: number; v: number }) {
  const hx = v * w;
  const ux = (-v / 0.18) * 0.22 * w;
  return (
    <Counter w={w}>
      <G p={[hx, 2.75, 0]}>
        <Hob />
      </G>
      <B p={[hx, 6.2, -0.2]} s={[2.6, 0.6, 1.6]} c="#2f3136" r={0.3} m={0.5} />
      <B p={[hx, 6.8, -0.5]} s={[1, 2.5, 1]} c="#2f3136" r={0.3} m={0.5} />
      {Math.abs(ux) > 0.5 && <B p={[ux, 5.8, -0.4]} s={[w * 0.45, 2.4, 1.2]} c="#c8a985" r={0.5} />}
    </Counter>
  );
}

function Fridge() {
  return (
    <group>
      <B p={[0, 0, 0]} s={[2.3, 5.9, 2.2]} c="#c4c8cd" m={0.6} r={0.3} />
      <B p={[0, 3.9, 1.1]} s={[2.25, 0.03, 0.02]} c="#8d9298" shadow={false} />
      <B p={[0.85, 2.6, 1.13]} s={[0.07, 1.1, 0.07]} c={COLORS.steel} m={0.8} r={0.3} shadow={false} />
    </group>
  );
}

function ShowerHead() {
  return <Cyl p={[0, 6.2, 0]} rt={0.3} rb={0.25} h={0.08} c={COLORS.steel} m={0.9} r={0.2} />;
}

function UtilitySink() {
  return (
    <group>
      <B p={[0, 0, 0]} s={[2, 2.6, 1.8]} c="#d8d4cc" r={0.6} />
      <G p={[0, 2.62, 0]}>
        <Sink />
      </G>
    </group>
  );
}

function CafeTable() {
  return (
    <group>
      <Cyl p={[0, 0, 0]} rt={0.12} rb={0.25} h={2.3} c={COLORS.black} m={0.4} r={0.4} />
      <Cyl p={[0, 2.3, 0]} rt={1.1} rb={1.1} h={0.1} c={COLORS.woodLight} r={0.4} seg={28} />
    </group>
  );
}

function Bookshelf() {
  return (
    <group>
      <B p={[0, 0, 0]} s={[3, 6, 1.2]} c={COLORS.woodDark} r={0.6} />
      {[0.4, 1.8, 3.2, 4.6].map((y, i) => (
        <group key={y}>
          <B p={[0, y, 0.08]} s={[2.7, 1.2, 1.0]} c="#3b2617" r={0.8} shadow={false} />
          {Array.from({ length: 7 }, (_, k) => (
            <B
              key={k}
              p={[-1.15 + k * 0.36 + (i % 2) * 0.1, y, 0.15]}
              s={[0.22, 0.75 + ((k * 7 + i * 3) % 4) * 0.08, 0.75]}
              c={["#b5533c", "#3d6b8a", "#d9b44a", "#5c7f4f", "#e7e1d3"][(k + i) % 5]}
              r={0.8}
              shadow={false}
            />
          ))}
        </group>
      ))}
    </group>
  );
}

function Mandir() {
  const wood = "#9a6a3c";
  const gold = mat("#d4a537", 0.3, 0.8);
  return (
    <group>
      <B p={[0, 0, 0]} s={[2.4, 2.6, 1.6]} c={wood} r={0.55} />
      <B p={[0, 2.6, -0.1]} s={[2.2, 2.4, 1.3]} c="#f1e6d0" r={0.7} />
      {[-1, 1].map((s) => (
        <B key={s} p={[s * 1.05, 2.6, 0.4]} s={[0.15, 2.4, 0.15]} c={wood} r={0.55} />
      ))}
      <B p={[0, 5, 0]} s={[2.4, 0.25, 1.6]} c={wood} r={0.55} />
      <mesh castShadow position={[0, 5.75, 0]} material={mat(wood, 0.55)}>
        <coneGeometry args={[1.1, 1.3, 4]} />
      </mesh>
      <mesh position={[0, 6.55, 0]} material={gold}>
        <sphereGeometry args={[0.13, 12, 10]} />
      </mesh>
      <mesh position={[0, 3.1, 0.1]} material={gold}>
        <cylinderGeometry args={[0.18, 0.25, 0.9, 12]} />
      </mesh>
      <mesh position={[0.6, 2.75, 0.4]} material={mat("#ffcf6b", 0.5, 0, { emissive: "#ffb340", emissiveIntensity: 1 })}>
        <sphereGeometry args={[0.07, 8, 6]} />
      </mesh>
    </group>
  );
}

function ShoeRack() {
  return (
    <group>
      <B p={[0, 0, 0]} s={[3, 2.8, 1.2]} c="#e4dccd" r={0.5} />
      <B p={[0, 1.4, 0.6]} s={[2.95, 0.03, 0.02]} c="#9c8a70" shadow={false} />
      <B p={[0, 2.8, 0]} s={[3.05, 0.08, 1.25]} c={COLORS.woodDark} r={0.5} />
    </group>
  );
}

function FloorLamp() {
  return (
    <group>
      <Cyl p={[0, 0, 0]} rt={0.4} rb={0.45} h={0.08} c={COLORS.black} m={0.5} r={0.4} />
      <Cyl p={[0, 0, 0]} rt={0.04} rb={0.04} h={5} c={COLORS.black} m={0.5} r={0.4} />
      <mesh position={[0, 5.1, 0]} material={mat("#f5ead4", 0.9, 0, { emissive: "#ffdca0", emissiveIntensity: 0.35 })}>
        <cylinderGeometry args={[0.35, 0.55, 0.8, 20, 1, true]} />
      </mesh>
    </group>
  );
}

function DressingTable() {
  return (
    <group>
      <B p={[0, 0, 0]} s={[3, 2.5, 1.5]} c={COLORS.woodLight} r={0.5} />
      <B p={[0, 2.5, -0.6]} s={[2.2, 3, 0.15]} c={COLORS.woodLight} r={0.5} />
      <B p={[0, 2.75, -0.5]} s={[1.9, 2.5, 0.04]} c="#cfe3ea" m={0.9} r={0.05} />
      <G p={[0, 0, 1.4]}>
        <Cyl p={[0, 0, 0]} rt={0.5} rb={0.5} h={1.5} c={COLORS.fabricWarm} r={0.95} />
      </G>
    </group>
  );
}

function StudyDesk() {
  return (
    <group>
      <B p={[0, 2.4, 0]} s={[4, 0.12, 2]} c={COLORS.woodLight} r={0.45} />
      <B p={[-1.5, 0, 0]} s={[1, 2.4, 1.9]} c="#e9e3d8" r={0.5} />
      <B p={[1.9, 0, 0]} s={[0.12, 2.4, 1.9]} c={COLORS.woodLight} r={0.5} />
      <B p={[0.3, 2.52, -0.5]} s={[1.6, 1, 0.08]} c={COLORS.black} r={0.2} />
      <G p={[0.3, 0, 1.2]} ry={Math.PI}>
        <Chair c="#3d4450" />
      </G>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Item → mesh
// ---------------------------------------------------------------------------

/** Real glTF model for this item (Realistic mode), falling back to the simple piece. */
function Piece({ it }: { it: FurnitureItem }) {
  const photo = useContext(PhotoContext);
  const spec = photo ? MODELS[it.kind] : undefined;
  const simple = <SimplePiece it={it} />;
  if (!spec || it.kind === "chair") return simple; // chairs handle themselves (also inside dining sets)
  const fp = footprint(it);
  const scale = it.kind === "plant" ? (it.v ?? 1) : 1;
  return (
    <>
      <FittedModel spec={spec} w={fp.w} d={fp.d} cx={fp.cx} cz={fp.cz} height={spec.height * scale} fallback={simple} />
      {it.kind === "sideTable" && (
        <group position={[0, spec.height, 0]}>
          <Cyl p={[0, 0, 0]} rt={0.12} rb={0.18} h={0.8} c="#d8d2c4" />
          <mesh position={[0, 1.0, 0]} material={mat("#f5ead4", 0.9, 0, { emissive: "#ffdca0", emissiveIntensity: 0.4 })}>
            <cylinderGeometry args={[0.3, 0.45, 0.6, 20, 1, true]} />
          </mesh>
        </group>
      )}
    </>
  );
}

function SimplePiece({ it }: { it: FurnitureItem }) {
  const w = it.w;
  const d = it.d;
  switch (it.kind) {
    case "bed":
      return <Bed w={w ?? 6} l={d ?? 6.6} />;
    case "singleBed":
      return <Bed w={3} l={6.6} />;
    case "sideTable":
      return <SideTable />;
    case "wardrobe":
      return <Wardrobe len={w ?? 6} />;
    case "sofaL":
      return <LSofa w={w ?? 7.5} chaise={d ?? 2.2} />;
    case "sofa3":
      return <Sofa3 w={w ?? 7} />;
    case "armchair":
      return <Armchair />;
    case "tvUnit":
      return (
        <G p={[0, 0, -0.55]}>
          <TVUnit w={w ?? 5.5} />
        </G>
      );
    case "coffeeTable":
      return <CoffeeTable />;
    case "rug":
      return <Rug w={w ?? 6} d={d ?? 4.5} />;
    case "chair":
      return <Chair c={COLORS.woodDark} />;
    case "diningSet":
      return <DiningSet seats={it.v === 6 ? 6 : 4} />;
    case "diningSet6":
      return <DiningSet seats={6} />;
    case "counter":
      return <Counter w={w ?? 4} />;
    case "counterHob":
      return <CounterHob w={w ?? 6} v={it.v ?? -0.18} />;
    case "counterSink":
      return (
        <Counter w={w ?? 4}>
          <G p={[0, 2.75, 0]}>
            <Sink />
          </G>
        </Counter>
      );
    case "fridge":
      return <Fridge />;
    case "wc":
      return <WC />;
    case "basin":
      return <Basin />;
    case "shower":
      return <Shower tray={w ?? 3} />;
    case "showerHead":
      return <ShowerHead />;
    case "washingMachine":
      return <WashingMachine />;
    case "utilitySink":
      return <UtilitySink />;
    case "plant":
      return <Plant s={it.v ?? 1} />;
    case "bookshelf":
      return <Bookshelf />;
    case "mandir":
      return <Mandir />;
    case "shoeRack":
      return <ShoeRack />;
    case "floorLamp":
      return <FloorLamp />;
    case "cafeTable":
      return <CafeTable />;
    case "dressingTable":
      return <DressingTable />;
    case "studyDesk":
      return <StudyDesk />;
  }
}

const selMat = new THREE.MeshBasicMaterial({ color: "#f97316", transparent: true, opacity: 0.28, depthWrite: false });
const hoverMat = new THREE.MeshBasicMaterial({ color: "#f97316", transparent: true, opacity: 0.12, depthWrite: false });
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitMat = new THREE.MeshBasicMaterial({ visible: false });
const noRaycast = () => {};

/** Turns off raycasting for every mesh below it (they're picked via the hit box). */
function NoPick({ children }: { children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const tick = useRef(0);
  // Re-checked now and then, since models swap in when they finish loading.
  useFrame(() => {
    if (tick.current++ % 30 !== 0) return;
    ref.current?.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.raycast !== noRaycast) o.raycast = noRaycast;
    });
  });
  return <group ref={ref}>{children}</group>;
}

function FurnitureItemMesh({ it, arrange, selected }: { it: FurnitureItem; arrange: boolean; selected: boolean }) {
  const gl = useThree((s) => s.gl);
  const controls = useThree((s) => s.controls) as { enabled: boolean } | null;
  const fp = footprint(it);
  const drag = useRef<{ dx: number; dy: number; moved: boolean; pointerId: number } | null>(null);
  const hit = useMemo(() => new THREE.Vector3(), []);

  const floorAt = (e: ThreeEvent<PointerEvent>) => (e.ray.intersectPlane(floorPlane, hit) ? { x: hit.x, y: hit.z } : null);

  const end = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current || drag.current.pointerId !== e.pointerId) return;
    drag.current = null;
    furnDrag.active = false;
    if (controls) controls.enabled = true;
    (e.target as Element).releasePointerCapture?.(e.pointerId);
    gl.domElement.style.cursor = "move";
  };


  const handlers = arrange
    ? {
        onPointerDown: (e: ThreeEvent<PointerEvent>) => {
          if (e.button !== 0) return;
          // Only the nearest piece reacts (not ones hidden behind it).
          let mine = false;
          for (let o: THREE.Object3D | null = e.intersections[0]?.object ?? null; o; o = o.parent) if (o === e.eventObject) mine = true;
          if (!mine) return;
          e.stopPropagation();
          useInteractStore.getState().selectFurniture(it.id);
          const p = floorAt(e);
          if (!p) return;
          drag.current = { dx: it.x - p.x, dy: it.y - p.y, moved: false, pointerId: e.pointerId };
          furnDrag.active = true;
          if (controls) controls.enabled = false;
          (e.target as Element).setPointerCapture?.(e.pointerId);
          gl.domElement.style.cursor = "grabbing";
        },
        onPointerMove: (e: ThreeEvent<PointerEvent>) => {
          const dr = drag.current;
          if (!dr || dr.pointerId !== e.pointerId) return;
          e.stopPropagation();
          const p = floorAt(e);
          if (!p) return;
          const x = Math.round((p.x + dr.dx) * 10) / 10;
          const y = Math.round((p.y + dr.dy) * 10) / 10;
          dragFurniture(it.id, x, y, !dr.moved);
          dr.moved = true;
        },
        onPointerUp: end,
        onPointerCancel: end,
        onPointerOver: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          if (!drag.current) gl.domElement.style.cursor = "move";
        },
        onPointerOut: () => {
          if (!drag.current) gl.domElement.style.cursor = useProjectStore.getState().view.mode === "walk" ? "grab" : "";
        },
      }
    : {};

  return (
    <group position={[it.x, 0, it.y]} rotation={[0, it.rot, 0]} {...handlers}>
      {/* Pieces themselves are not pickable; one invisible box per item is (fast). */}
      <NoPick>
        <Piece it={it} />
      </NoPick>
      {arrange && (
        <mesh position={[fp.cx, 1.5, fp.cz]} material={hitMat}>
          <boxGeometry args={[fp.w, 3, fp.d]} />
        </mesh>
      )}
      {arrange && (
        <mesh position={[fp.cx, 0.04, fp.cz]} rotation={[-Math.PI / 2, 0, 0]} material={selected ? selMat : hoverMat} renderOrder={2}>
          <planeGeometry args={[fp.w + 0.2, fp.d + 0.2]} />
        </mesh>
      )}
      {selected && (
        <lineSegments position={[fp.cx, 0.06, fp.cz]} rotation={[-Math.PI / 2, 0, 0]}>
          <edgesGeometry args={[new THREE.PlaneGeometry(fp.w + 0.3, fp.d + 0.3)]} />
          <lineBasicMaterial color="#f97316" />
        </lineSegments>
      )}
    </group>
  );
}

export function Furniture({ plan, layouts }: { plan: FloorPlan; layouts: RoomLayout[] }) {
  const items = useMemo(() => effectiveFurniture(plan, layouts), [plan, layouts]);
  const arrange = useInteractStore((s) => s.arrangeMode);
  const selected = useInteractStore((s) => s.selectedFurniture);
  const photo = useInteractStore((s) => s.quality === "realistic");
  return (
    <PhotoContext.Provider value={photo}>
      <group>
        {items.map((it) => (
          <FurnitureItemMesh key={it.id} it={it} arrange={arrange} selected={selected === it.id} />
        ))}
      </group>
    </PhotoContext.Provider>
  );
}
