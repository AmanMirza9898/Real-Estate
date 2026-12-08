"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import type { Door, FloorPlan, Wall, WindowEl } from "@/types/plan";
import {
  openingsForWall,
  planBounds,
  wallPieces,
  wallSidesFacingRoom,
  wallYRotation,
  type Bounds,
  type PaintSide,
} from "@/lib/geometry";
import {
  COLORS,
  PLASTER_TEX_FT,
  floorMaterial,
  floorTexture,
  glassMaterial,
  mat,
  wallMaterial,
  worldUVBox,
  worldUVPlane,
} from "@/lib/materials";
import type { RoomLayout } from "@/lib/rooms";
import { photoFloor, photoWall } from "@/lib/photoAssets";
import { doorJiggle } from "@/lib/runtime";
import { isDoorOpen, paintAt, toggleDoor, toggleLock, useInteractStore } from "@/store/useInteractStore";
import { useProjectStore } from "@/store/useProjectStore";

// ---------------------------------------------------------------------------
// Pointer helpers
// ---------------------------------------------------------------------------

/** True when the click was a click (not the end of a drag to look / orbit). */
const isClick = (e: ThreeEvent<MouseEvent>) => e.delta < 6;

/** True when the nearest clickable surface under the pointer belongs to this handler's object. */
function isFrontHit(e: ThreeEvent<PointerEvent | MouseEvent>) {
  const first = e.intersections[0];
  if (!first) return false;
  for (let o: THREE.Object3D | null = first.object; o; o = o.parent) if (o === e.eventObject) return true;
  return false;
}

/** BoxGeometry material groups: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z. Wall-local -z is the wall's LEFT. */
function sideOfFace(e: ThreeEvent<PointerEvent | MouseEvent>): PaintSide | null {
  const mi = e.face?.materialIndex;
  return mi === 5 ? "left" : mi === 4 ? "right" : null;
}

function baseCursor() {
  const { paintMode } = useInteractStore.getState();
  return paintMode ? "crosshair" : useProjectStore.getState().view.mode === "walk" ? "grab" : "";
}

// ---------------------------------------------------------------------------
// Walls (paintable per face)
// ---------------------------------------------------------------------------

const SKIRT_H = 0.33; // 4" skirting
const SKIRT_T = 0.035;

function WallMesh({
  wall,
  plan,
  realistic,
  interior,
}: {
  wall: Wall;
  plan: FloorPlan;
  realistic: boolean;
  /** Which faces of this wall line a room (they get skirting). */
  interior: { left: boolean; right: boolean };
}) {
  // Key on the wall's actual openings, not the whole plan, so moving furniture
  // (which changes `plan`) doesn't rebuild every wall's geometry each frame.
  const openings = openingsForWall(plan, wall);
  const openingsKey = JSON.stringify(openings);
  const pieces = useMemo(() => wallPieces(wall, openings), [wall, openingsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const geoms = useMemo(
    () => pieces.map((p) => worldUVBox(p.x1 - p.x0, p.y1 - p.y0, wall.thickness, PLASTER_TEX_FT)),
    [pieces, wall.thickness],
  );
  useEffect(() => () => geoms.forEach((g) => g.dispose()), [geoms]);
  const paintMode = useInteractStore((s) => s.paintMode);
  const paintColor = useInteractStore((s) => s.paintColor);
  const [hover, setHover] = useState<PaintSide | null>(null);

  const materials = useMemo(() => {
    const plaster = realistic ? photoWall(COLORS.plaster) : wallMaterial(COLORS.plaster, false);
    const cap = mat(COLORS.wallCap, 0.8);
    const face = (side: PaintSide, stored?: string) => {
      const c = paintMode && hover === side ? (paintColor ?? COLORS.plaster) : (stored ?? COLORS.plaster);
      return realistic ? photoWall(c) : wallMaterial(c, false);
    };
    return [plaster, plaster, cap, cap, face("right", wall.paintRight), face("left", wall.paintLeft)];
  }, [wall.paintLeft, wall.paintRight, paintMode, paintColor, hover, realistic]);

  const skirtMat = mat("#efebe3", 0.35);
  // Skirting runs along every floor-level piece on room-facing sides (stops at door openings).
  const skirts = realistic
    ? pieces
        .filter((p) => p.y0 === 0)
        .flatMap((p) =>
          (["left", "right"] as const)
            .filter((side) => interior[side])
            .map((side) => ({ p, z: (side === "left" ? -1 : 1) * (wall.thickness / 2 + SKIRT_T / 2) })),
        )
    : [];

  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (!paintMode) return;
    const side = isFrontHit(e) ? sideOfFace(e) : null;
    if (side !== hover) setHover(side);
  };

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (!paintMode || !isClick(e) || !isFrontHit(e)) return;
    const side = sideOfFace(e);
    if (!side) return;
    e.stopPropagation();
    paintAt(wall.id, side, { x: e.point.x, y: e.point.z });
  };

  return (
    <group
      position={[wall.start.x, 0, wall.start.y]}
      rotation={[0, wallYRotation(wall), 0]}
      onClick={onClick}
      onPointerMove={paintMode ? onMove : undefined}
      onPointerOut={paintMode ? () => hover && setHover(null) : undefined}
    >
      {pieces.map((p, i) => (
        <mesh
          key={i}
          castShadow
          receiveShadow
          material={materials}
          geometry={geoms[i]}
          position={[(p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, 0]}
        />
      ))}
      {skirts.map(({ p, z }, i) => (
        <mesh key={`s${i}`} receiveShadow material={skirtMat} position={[(p.x0 + p.x1) / 2, SKIRT_H / 2, z]}>
          <boxGeometry args={[p.x1 - p.x0, SKIRT_H, SKIRT_T]} />
        </mesh>
      ))}
    </group>
  );
}

/** Group placed at a point along a wall, in the wall's local frame (+x along wall, local -z = wall's left side). */
function OnWall({ wall, offset, children }: { wall: Wall; offset: number; children: React.ReactNode }) {
  return (
    <group position={[wall.start.x, 0, wall.start.y]} rotation={[0, wallYRotation(wall), 0]}>
      <group position={[offset, 0, 0]}>{children}</group>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Doors
// ---------------------------------------------------------------------------

const OPEN_ANGLE = (85 * Math.PI) / 180;
const JIGGLE_MS = 450;

/** Lock status light + key cylinder, mounted on both faces of a leaf (local frame of the leaf). */
function LockBadge({ x, y, depth, locked }: { x: number; y: number; depth: number; locked: boolean }) {
  const light = mat(locked ? "#ef4444" : "#22c55e", 0.4, 0, { emissive: locked ? "#ef4444" : "#22c55e", emissiveIntensity: 0.9 });
  const plate = mat("#2a2b30", 0.4, 0.6);
  return (
    <group position={[x, y, 0]}>
      <mesh material={plate}>
        <boxGeometry args={[0.22, 0.42, depth + 0.04]} />
      </mesh>
      <mesh material={light} position={[0, 0.1, 0]}>
        <boxGeometry args={[0.1, 0.1, depth + 0.07]} />
      </mesh>
      <mesh material={mat("#c9a24a", 0.3, 0.8)} position={[0, -0.08, 0]}>
        <boxGeometry args={[0.08, 0.08, depth + 0.07]} />
      </mesh>
    </group>
  );
}

/** Shared click / hover behaviour for any door. Click = open/close, Shift-click = lock/unlock. */
function useDoorPointer(door: Door) {
  const gl = useThree((s) => s.gl);
  return {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      if (useInteractStore.getState().paintMode || !isClick(e) || !isFrontHit(e)) return;
      e.stopPropagation();
      if (e.shiftKey || e.altKey) toggleLock(door.id);
      else toggleDoor(door.id);
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      if (useInteractStore.getState().paintMode) return;
      e.stopPropagation();
      gl.domElement.style.cursor = "pointer";
    },
    onPointerOut: () => {
      gl.domElement.style.cursor = baseCursor();
    },
  };
}

/** Rattle offset for a locked door that was just tried. */
function jiggleOffset(id: string): number {
  const t0 = doorJiggle.get(id);
  if (t0 === undefined) return 0;
  const dt = performance.now() - t0;
  if (dt > JIGGLE_MS) return 0;
  return Math.sin(dt * 0.07) * (1 - dt / JIGGLE_MS);
}

function HingedDoor({ door, wall, open }: { door: Door; wall: Wall; open: boolean }) {
  const f = 0.22; // frame width
  const depth = wall.thickness + 0.06;
  const leafW = door.width - f * 2;
  const leafH = door.height - f;
  const leafT = door.type === "main" ? 0.18 : 0.12;
  const frameMat = mat(door.type === "main" ? COLORS.woodDark : COLORS.wood, 0.6);
  const leafMat = mat(door.type === "main" ? COLORS.wood : COLORS.woodLight, 0.55);
  const brass = mat("#c9a24a", 0.3, 0.8);
  const pointer = useDoorPointer(door);

  const hingeSign = door.hinge === "start" ? 1 : -1; // leaf extends +x from a start hinge
  const sideSign = door.swing === "left" ? -1 : 1; // local -z = left
  const pivotX = door.hinge === "start" ? -door.width / 2 + f : door.width / 2 - f;
  const openAngle = hingeSign * (door.swing === "left" ? 1 : -1) * OPEN_ANGLE;

  // Closed: the leaf sits centred in the frame. Open: it swings into the room on the swing side.
  const leaf = useRef<THREE.Group>(null);
  const cur = useRef(open ? 1 : 0);
  useFrame((_, dt) => {
    const g = leaf.current;
    if (!g) return;
    cur.current = THREE.MathUtils.damp(cur.current, open ? 1 : 0, 6, Math.min(dt, 0.05));
    if (Math.abs(cur.current - (open ? 1 : 0)) < 0.001) cur.current = open ? 1 : 0;
    g.rotation.y = openAngle * cur.current + jiggleOffset(door.id) * 0.035 * Math.sign(openAngle);
    g.position.z = sideSign * (wall.thickness / 2 - leafT / 2) * Math.min(1, cur.current * 4);
  });

  const handleX = hingeSign * (leafW / 2 - 0.3);
  return (
    <group {...pointer}>
      {/* frame */}
      <mesh castShadow material={frameMat} position={[-door.width / 2 + f / 2, door.height / 2, 0]}>
        <boxGeometry args={[f, door.height, depth]} />
      </mesh>
      <mesh castShadow material={frameMat} position={[door.width / 2 - f / 2, door.height / 2, 0]}>
        <boxGeometry args={[f, door.height, depth]} />
      </mesh>
      <mesh castShadow material={frameMat} position={[0, door.height - f / 2, 0]}>
        <boxGeometry args={[door.width, f, depth]} />
      </mesh>
      {/* leaf, pivoting on the hinge */}
      <group ref={leaf} position={[pivotX, 0, 0]}>
        <group position={[(hingeSign * leafW) / 2, 0, 0]}>
          <mesh castShadow receiveShadow material={leafMat} position={[0, leafH / 2 + 0.02, 0]}>
            <boxGeometry args={[leafW, leafH - 0.04, leafT]} />
          </mesh>
          {door.type === "main" &&
            [0.28, 0.62].map((h) => (
              <mesh key={h} material={frameMat} position={[0, leafH * h, 0]}>
                <boxGeometry args={[leafW * 0.75, 0.08, leafT + 0.03]} />
              </mesh>
            ))}
          {/* handle on the free edge, both faces */}
          <mesh material={brass} position={[handleX, 3.4, 0]}>
            <boxGeometry args={[0.45, 0.07, leafT + 0.2]} />
          </mesh>
          <LockBadge x={handleX} y={3.85} depth={leafT} locked={!!door.locked} />
        </group>
      </group>
    </group>
  );
}

function SlidingDoor({ door, wall, open }: { door: Door; wall: Wall; open: boolean }) {
  const f = 0.18;
  const depth = wall.thickness + 0.04;
  const alu = mat(COLORS.aluminium, 0.35, 0.7);
  const panelW = door.width / 2 + 0.1;
  const panelH = door.height - f;
  const pointer = useDoorPointer(door);

  // Panel A is fixed on the left; panel B slides from the right half (closed) over A (open).
  const closedX = door.width / 4;
  const openX = -door.width / 4 + 0.15;
  const moving = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    const g = moving.current;
    if (!g) return;
    const target = open ? openX : closedX;
    g.position.x = THREE.MathUtils.damp(g.position.x, target, 6, Math.min(dt, 0.05)) + jiggleOffset(door.id) * 0.03;
  });

  const Panel = ({ withLock }: { withLock?: boolean }) => (
    <>
      <mesh material={glassMaterial} position={[0, panelH / 2, 0]}>
        <boxGeometry args={[panelW - 0.2, panelH - 0.2, 0.03]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} castShadow material={alu} position={[(s * (panelW - 0.1)) / 2, panelH / 2, 0]}>
          <boxGeometry args={[0.1, panelH, 0.12]} />
        </mesh>
      ))}
      {[0.05, panelH - 0.05].map((y) => (
        <mesh key={y} material={alu} position={[0, y, 0]}>
          <boxGeometry args={[panelW, 0.1, 0.12]} />
        </mesh>
      ))}
      {withLock && <LockBadge x={panelW / 2 - 0.12} y={3.6} depth={0.12} locked={!!door.locked} />}
    </>
  );
  return (
    <group {...pointer}>
      <mesh material={alu} position={[0, door.height - f / 2, 0]}>
        <boxGeometry args={[door.width, f, depth]} />
      </mesh>
      <mesh material={alu} position={[0, 0.03, 0]}>
        <boxGeometry args={[door.width, 0.06, depth]} />
      </mesh>
      <group position={[-door.width / 4, 0, -0.08]}>
        <Panel />
      </group>
      <group ref={moving} position={[open ? openX : closedX, 0, 0.08]}>
        <Panel withLock />
      </group>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

function WindowMesh({ win, wall }: { win: WindowEl; wall: Wall }) {
  const f = 0.15;
  const depth = 0.3;
  const alu = mat(COLORS.aluminium, 0.35, 0.6);
  const marble = mat("#e9e4dc", 0.35);
  const top = Math.min(win.sillHeight + win.height, wall.height);
  const h = top - win.sillHeight;
  const cy = win.sillHeight + h / 2;
  return (
    <group onClick={() => undefined}>
      {/* frame */}
      {[-1, 1].map((s) => (
        <mesh key={`v${s}`} castShadow material={alu} position={[(s * (win.width - f)) / 2, cy, 0]}>
          <boxGeometry args={[f, h, depth]} />
        </mesh>
      ))}
      {[win.sillHeight + f / 2, top - f / 2].map((y) => (
        <mesh key={`h${y}`} castShadow material={alu} position={[0, y, 0]}>
          <boxGeometry args={[win.width, f, depth]} />
        </mesh>
      ))}
      {/* mullion */}
      {win.width > 2.5 && (
        <mesh material={alu} position={[0, cy, 0]}>
          <boxGeometry args={[0.1, h, depth * 0.8]} />
        </mesh>
      )}
      {/* glass */}
      <mesh material={glassMaterial} position={[0, cy, 0]}>
        <boxGeometry args={[win.width - f, h - f, 0.03]} />
      </mesh>
      {/* marble sill ledge */}
      <mesh receiveShadow castShadow material={marble} position={[0, win.sillHeight - 0.05, 0]}>
        <boxGeometry args={[win.width + 0.3, 0.1, wall.thickness + 0.25]} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Floors & ceiling
// ---------------------------------------------------------------------------

function FloorPatch({ b, kind, y, realistic }: { b: Bounds; kind: Parameters<typeof floorTexture>[0]; y: number; realistic: boolean }) {
  const w = b.maxX - b.minX;
  const d = b.maxY - b.minY;
  // Realistic: photo textures (marble, laminate, tiles); otherwise procedural canvas tiles.
  const size = realistic ? photoFloor(kind).size : floorTexture(kind).size;
  const geom = useMemo(() => worldUVPlane(w, d, size), [w, d, size]);
  const material = useMemo(() => (realistic ? photoFloor(kind).material : floorMaterial(kind, false)), [kind, realistic]);
  return <mesh receiveShadow geometry={geom} material={material} position={[(b.minX + b.maxX) / 2, y, (b.minY + b.maxY) / 2]} />;
}

function Floors({ plan, layouts, realistic }: { plan: FloorPlan; layouts: RoomLayout[]; realistic: boolean }) {
  const b = planBounds(plan.walls);
  if (!b) return null;
  const pad = 0.05;
  const slab: Bounds = { minX: b.minX - pad, maxX: b.maxX + pad, minY: b.minY - pad, maxY: b.maxY + pad };
  return (
    <group>
      {/* concrete slab edge */}
      <mesh receiveShadow material={mat("#bdb8ae", 0.95)} position={[(slab.minX + slab.maxX) / 2, -0.26, (slab.minY + slab.maxY) / 2]}>
        <boxGeometry args={[slab.maxX - slab.minX, 0.5, slab.maxY - slab.minY]} />
      </mesh>
      <FloorPatch b={b} kind="base" y={0} realistic={realistic} />
      {layouts
        .filter((l) => l.room.type !== "living")
        .map((l) => (
          <FloorPatch key={l.room.id} b={l.bounds} kind={l.room.type} y={0.01} realistic={realistic} />
        ))}
    </group>
  );
}

function Ceiling({ plan }: { plan: FloorPlan }) {
  // Only cover the part of the plan enclosed by full-height walls (skip balcony parapets).
  const b = planBounds(plan.walls, (w) => w.height >= 7);
  if (!b) return null;
  const H = Math.max(...plan.walls.map((w) => w.height));
  return (
    <mesh material={mat("#fbfaf7", 0.95)} position={[(b.minX + b.maxX) / 2, H + 0.15, (b.minY + b.maxY) / 2]}>
      <boxGeometry args={[b.maxX - b.minX, 0.3, b.maxY - b.minY]} />
    </mesh>
  );
}

// ---------------------------------------------------------------------------

export function Architecture({
  plan,
  layouts,
  showCeiling,
  realistic = false,
}: {
  plan: FloorPlan;
  layouts: RoomLayout[];
  showCeiling: boolean;
  realistic?: boolean;
}) {
  const wallById = useMemo(() => new Map(plan.walls.map((w) => [w.id, w])), [plan.walls]);
  const doorOpen = useInteractStore((s) => s.doorOpen);
  // Faces that line a room (for skirting).
  const interior = useMemo(() => {
    const set = new Set<string>();
    if (realistic) for (const l of layouts) for (const f of wallSidesFacingRoom(plan, l.bounds)) set.add(`${f.wallId}:${f.side}`);
    return set;
    // Only walls and rooms matter here (not furniture / paint).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.walls, layouts, realistic]);
  return (
    <group>
      {plan.walls.map((w) => (
        <WallMesh
          key={w.id}
          wall={w}
          plan={plan}
          realistic={realistic}
          interior={{ left: interior.has(`${w.id}:left`), right: interior.has(`${w.id}:right`) }}
        />
      ))}
      {plan.doors.map((d) => {
        const wall = wallById.get(d.wallId);
        if (!wall) return null;
        return (
          <OnWall key={d.id} wall={wall} offset={d.offset}>
            {d.type === "sliding" ? (
              <SlidingDoor door={d} wall={wall} open={isDoorOpen(d, doorOpen)} />
            ) : (
              <HingedDoor door={d} wall={wall} open={isDoorOpen(d, doorOpen)} />
            )}
          </OnWall>
        );
      })}
      {plan.windows.map((win) => {
        const wall = wallById.get(win.wallId);
        if (!wall) return null;
        return (
          <OnWall key={win.id} wall={wall} offset={win.offset}>
            <WindowMesh win={win} wall={wall} />
          </OnWall>
        );
      })}
      <Floors plan={plan} layouts={layouts} realistic={realistic} />
      {showCeiling && <Ceiling plan={plan} />}
    </group>
  );
}
