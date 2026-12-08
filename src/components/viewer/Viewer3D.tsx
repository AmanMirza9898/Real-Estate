"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";
import * as THREE from "three";
import { useProjectStore } from "@/store/useProjectStore";
import { planBounds, type Bounds } from "@/lib/geometry";
import { areaSqFt, roomLayouts, roomViewpoint, type RoomLayout } from "@/lib/rooms";
import { Architecture } from "./Architecture";
import { Furniture } from "./Furniture";
import { DollhouseControls, WalkControls } from "./Controls";
import { useInteractStore } from "@/store/useInteractStore";
import { viewFocus } from "@/lib/runtime";
import { DaySky, PhotoEnvironment, RealismEffects, RoomLights } from "./Realism";

/** Keeps runtime.viewFocus = floor point at the centre of the screen (where new furniture is dropped). */
function ViewFocusTracker() {
  const ray = useMemo(() => new THREE.Raycaster(), []);
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), []);
  const hit = useMemo(() => new THREE.Vector3(), []);
  const centre = useMemo(() => new THREE.Vector2(0, 0), []);
  const t = useRef(0);
  useFrame(({ camera }, dt) => {
    t.current -= dt;
    if (t.current > 0) return;
    t.current = 0.2;
    ray.setFromCamera(centre, camera);
    if (ray.ray.intersectPlane(plane, hit) && hit.distanceTo(camera.position) < 60) {
      viewFocus.x = hit.x;
      viewFocus.y = hit.z;
      viewFocus.valid = true;
    } else {
      // Looking level (walkthrough): drop it a few feet in front of the camera.
      const dir = new THREE.Vector3();
      camera.getWorldDirection(dir);
      dir.y = 0;
      if (dir.lengthSq() > 1e-6) dir.normalize();
      viewFocus.x = camera.position.x + dir.x * 4;
      viewFocus.y = camera.position.z + dir.z * 4;
      viewFocus.valid = true;
    }
  });
  return null;
}

/** Crosshair while painting; otherwise the mode's normal cursor. */
function CursorSync({ isWalk }: { isWalk: boolean }) {
  const gl = useThree((s) => s.gl);
  const paintMode = useInteractStore((s) => s.paintMode);
  useEffect(() => {
    gl.domElement.style.cursor = paintMode ? "crosshair" : isWalk ? "grab" : "";
  }, [gl, paintMode, isWalk]);
  return null;
}

function Lights({ bounds, realistic }: { bounds: Bounds; realistic: boolean }) {
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minY + bounds.maxY) / 2;
  const r = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * 0.75 + 4;
  const target = useMemo(() => new THREE.Object3D(), []);
  target.position.set(cx, 0, cz);
  return (
    <>
      {/* In realistic mode the environment map supplies most of the fill light. */}
      <hemisphereLight args={["#ffffff", "#c9bfae", realistic ? 0.45 : 1.1]} />
      <ambientLight intensity={realistic ? 0.08 : 0.35} />
      <primitive object={target} />
      <directionalLight
        castShadow
        target={target}
        position={[cx + r * 0.6, r * 1.6, cz + r * 0.35]}
        color={realistic ? "#fff1dc" : "#ffffff"}
        intensity={realistic ? 2.6 : 2.2}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-camera-left={-r}
        shadow-camera-right={r}
        shadow-camera-top={r}
        shadow-camera-bottom={-r}
        shadow-camera-near={1}
        shadow-camera-far={r * 4}
      />
    </>
  );
}

/**
 * Room labels are plain DOM buttons layered over the canvas. This in-scene
 * component only projects their anchor points to screen space every frame
 * (avoids drei <Html>, whose per-label React roots race on unmount).
 */
function LabelProjector({
  layouts,
  height,
  labels,
}: {
  layouts: RoomLayout[];
  height: number;
  labels: React.RefObject<Map<string, HTMLElement>>;
}) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    for (const l of layouts) {
      const el = labels.current?.get(l.room.id);
      if (!el) continue;
      v.set(l.center.x, height + 1.2, l.center.y).project(camera);
      if (v.z > 1) {
        el.style.visibility = "hidden";
        continue;
      }
      const x = (v.x * 0.5 + 0.5) * size.width;
      const y = (-v.y * 0.5 + 0.5) * size.height;
      el.style.visibility = "visible";
      el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  });
  return null;
}

function RoomLabelOverlay({
  layouts,
  labels,
}: {
  layouts: RoomLayout[];
  labels: React.RefObject<Map<string, HTMLElement>>;
}) {
  const jumpTo = useProjectStore((s) => s.jumpTo);
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {layouts.map((l) => (
        <button
          key={l.room.id}
          ref={(el) => {
            if (el) labels.current?.set(l.room.id, el);
            else labels.current?.delete(l.room.id);
          }}
          onClick={() => {
            const vp = roomViewpoint(l);
            jumpTo(vp.x, vp.y, vp.yaw);
          }}
          style={{ visibility: "hidden" }}
          className="pointer-events-auto absolute left-0 top-0 whitespace-nowrap rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-medium text-slate-800 shadow-md ring-1 ring-black/5 backdrop-blur transition-colors hover:bg-orange-500 hover:text-white"
          title={`Walk into ${l.room.name}`}
        >
          {l.room.name}
          <span className="ml-1 text-[10px] opacity-60">{areaSqFt(l)} ft²</span>
        </button>
      ))}
    </div>
  );
}

function Ground({ bounds, realistic }: { bounds: Bounds; realistic: boolean }) {
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minY + bounds.maxY) / 2;
  return (
    <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[cx, -0.52, cz]}>
      <circleGeometry args={[400, 48]} />
      <meshStandardMaterial color={realistic ? "#c9cdc4" : "#dfe3e6"} roughness={1} />
    </mesh>
  );
}

export default function Viewer3D() {
  const plan = useProjectStore((s) => s.plan);
  const view = useProjectStore((s) => s.view);
  const cameraRequest = useProjectStore((s) => s.cameraRequest);

  // Rooms depend only on walls / openings / room labels – not on furniture or paint,
  // so dragging a sofa doesn't recompute every room.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layouts = useMemo(() => roomLayouts(plan), [plan.walls, plan.doors, plan.windows, plan.rooms]);
  const bounds = useMemo<Bounds>(
    () => planBounds(plan.walls) ?? { minX: -10, maxX: 10, minY: -10, maxY: 10 },
    [plan.walls],
  );
  const wallHeight = useMemo(
    () => Math.max(plan.settings.wallHeight, ...plan.walls.map((w) => w.height)),
    [plan.settings.wallHeight, plan.walls],
  );
  const [dpr, setDpr] = useState(1.5);

  const walkStart = useMemo(() => {
    if (cameraRequest) return cameraRequest;
    const living = layouts.find((l) => l.room.type === "living") ?? layouts[0];
    if (living) return roomViewpoint(living);
    return { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2, yaw: 0 };
  }, [cameraRequest, layouts, bounds]);

  const isWalk = view.mode === "walk";
  const arrangeMode = useInteractStore((s) => s.arrangeMode);
  const realistic = useInteractStore((s) => s.quality === "realistic");
  const lowPower = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;

  // Leaving the walkthrough ends an auto tour.
  useEffect(() => {
    if (!isWalk && useInteractStore.getState().tour.active) useInteractStore.getState().stopTour();
  }, [isWalk]);
  const selectFurniture = useInteractStore((s) => s.selectFurniture);
  const showLabels = !isWalk && !view.showCeiling;
  const labels = useRef(new Map<string, HTMLElement>());

  return (
    <div className="absolute inset-0">
    <Canvas
      shadows
      dpr={realistic ? dpr : [1, 2]}
      camera={{ fov: 45, near: 0.1, far: 1000, position: [40, 40, 40] }}
      gl={{ antialias: true, preserveDrawingBuffer: false }}
      onPointerMissed={() => arrangeMode && selectFurniture(null)}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
      }}
    >
      <color attach="background" args={[isWalk ? "#cfe3f2" : "#eef1f4"]} />
      {realistic && isWalk && <DaySky />}
      {realistic && <PhotoEnvironment />}
      <fog attach="fog" args={[isWalk ? "#cfe3f2" : "#eef1f4", 120, 420]} />
      <Lights bounds={bounds} realistic={realistic} />
      <Ground bounds={bounds} realistic={realistic} />
      <Architecture plan={plan} layouts={layouts} showCeiling={view.showCeiling} realistic={realistic} />
      {realistic && view.showCeiling && <RoomLights layouts={layouts} height={wallHeight} />}
      {realistic && <RealismEffects lowPower={lowPower} />}
      {(view.showFurniture || arrangeMode) && <Furniture plan={plan} layouts={layouts} />}
      {showLabels && <LabelProjector layouts={layouts} height={wallHeight} labels={labels} />}
      <CursorSync isWalk={isWalk} />
      {/* Drop the render resolution when the frame rate dips, raise it again when there's headroom. */}
      {realistic && (
        <PerformanceMonitor onDecline={() => setDpr(1)} onIncline={() => setDpr(1.5)} flipflops={3} onFallback={() => setDpr(1)} />
      )}
      <ViewFocusTracker />
      {isWalk ? <WalkControls plan={plan} start={walkStart} /> : <DollhouseControls bounds={bounds} hasWalls={plan.walls.length > 0} />}
    </Canvas>
    {showLabels && <RoomLabelOverlay layouts={layouts} labels={labels} />}
    </div>
  );
}
