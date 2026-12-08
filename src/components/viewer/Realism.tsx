"use client";

import { Suspense, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, Sky } from "@react-three/drei";
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import type { RoomLayout } from "@/lib/rooms";
import { mat } from "@/lib/materials";
import { CEILING_FAN, CEILING_FAN_DIAMETER, HDRI_URL } from "@/lib/photoAssets";
import { AssetBoundary, FittedModel } from "./Models";

/**
 * "Realistic" rendering add-ons:
 *  - a real indoor HDRI (Poly Haven, CC0) for reflections and soft fill light,
 *    with a procedural light-panel studio as the fallback
 *  - ceiling fans (glTF) in bedrooms and living rooms
 *  - ambient occlusion (contact shadows in corners, under furniture)
 *  - warm ceiling lights per room in the walkthrough, a real sky outside
 *  - filmic tone mapping, a touch of bloom on lamps and a soft vignette
 */

/**
 * Real indoor HDRI (photographed light of a room) for reflections and fill
 * light; the procedural studio is used while it loads or if it is missing.
 */
export function PhotoEnvironment() {
  return (
    <AssetBoundary fallback={<StudioEnvironment />}>
      <Suspense fallback={<StudioEnvironment />}>
        <Environment files={HDRI_URL} environmentIntensity={0.75} />
      </Suspense>
    </AssetBoundary>
  );
}

/** Procedural reflection / fill environment. Units are ft. */
export function StudioEnvironment() {
  return (
    <Environment resolution={256} frames={1} environmentIntensity={0.55}>
      <color attach="background" args={["#d9d4cc"]} />
      {/* big soft ceiling panel */}
      <Lightformer form="rect" intensity={2.2} color="#fff6ea" scale={[30, 30, 1]} position={[0, 12, 0]} rotation-x={Math.PI / 2} />
      {/* "windows": cool daylight from two sides */}
      <Lightformer form="rect" intensity={3} color="#e4f0ff" scale={[18, 6, 1]} position={[-16, 5, 0]} rotation-y={Math.PI / 2} />
      <Lightformer form="rect" intensity={1.6} color="#e4f0ff" scale={[18, 6, 1]} position={[16, 5, 0]} rotation-y={-Math.PI / 2} />
      {/* warm bounce from the floor */}
      <Lightformer form="rect" intensity={0.6} color="#d8b98f" scale={[30, 30, 1]} position={[0, -2, 0]} rotation-x={-Math.PI / 2} />
    </Environment>
  );
}

/** Post-processing stack. Tone mapping moves from the renderer into the composer. */
export function RealismEffects({ lowPower }: { lowPower: boolean }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const prev = gl.toneMapping;
    gl.toneMapping = THREE.NoToneMapping;
    return () => {
      gl.toneMapping = prev;
    };
  }, [gl]);
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <N8AO
        aoRadius={2.2}
        distanceFalloff={0.6}
        intensity={2.4}
        quality={lowPower ? "performance" : "low"}
        halfRes
        depthAwareUpsampling
        color="#1d160f"
      />
      <Bloom luminanceThreshold={0.92} luminanceSmoothing={0.15} intensity={0.35} mipmapBlur />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.32} darkness={0.42} />
      <SMAA />
    </EffectComposer>
  );
}

/** Warm ceiling light + fixture in every room (walkthrough / ceiling on). */
export function RoomLights({ layouts, height }: { layouts: RoomLayout[]; height: number }) {
  const fixture = mat("#fffaf0", 0.4, 0, { emissive: "#ffe9c4", emissiveIntensity: 2.2 });
  const rim = mat("#d9d4cc", 0.5, 0.2);
  // Two real lights that move to the rooms nearest the camera. A fixed light count
  // keeps shaders from recompiling, and 2 lights cost far less than one per room.
  const spots = useMemo(
    () =>
      layouts.map((l) => {
        const fan = l.room.type === "bedroom" || l.room.type === "living" || l.room.type === "dining";
        const area = (l.bounds.maxX - l.bounds.minX) * (l.bounds.maxY - l.bounds.minY);
        return { x: l.center.x + (fan ? 3 : 0), z: l.center.y, power: area > 120 ? 60 : 32 };
      }),
    [layouts],
  );
  const lights = [useRef<THREE.PointLight>(null), useRef<THREE.PointLight>(null)];
  useFrame(({ camera }) => {
    const order = spots
      .map((sp) => ({ sp, d: Math.hypot(sp.x - camera.position.x, sp.z - camera.position.z) }))
      .sort((a, b) => a.d - b.d);
    lights.forEach((ref, i) => {
      const l = ref.current;
      const o = order[i];
      if (!l) return;
      // Never toggle `visible` on lights: that changes the light count and recompiles shaders.
      if (o) {
        l.position.set(o.sp.x, height - 1.2, o.sp.z);
        l.intensity = o.sp.power;
      } else l.intensity = 0;
    });
  });

  return (
    <group>
      {lights.map((ref, i) => (
        <pointLight key={i} ref={ref} color="#ffe2b8" intensity={0} distance={0} decay={2} />
      ))}
      {layouts.map((l) => {
        const area = (l.bounds.maxX - l.bounds.minX) * (l.bounds.maxY - l.bounds.minY);
        const big = area > 120;
        // Bedrooms & living rooms get a (slowly turning) ceiling fan, like most Indian homes.
        const fan = l.room.type === "bedroom" || l.room.type === "living" || l.room.type === "dining";
        const fanH = CEILING_FAN.height;
        return (
          <group key={l.room.id} position={[l.center.x, 0, l.center.y]}>
            {fan && (
              <group position={[0, height - fanH, 0]}>
                <FittedModel
                  spec={CEILING_FAN}
                  w={CEILING_FAN_DIAMETER}
                  d={CEILING_FAN_DIAMETER}
                  height={fanH}
                  spin={2.2}
                  fallback={null}
                />
              </group>
            )}
            <mesh position={[fan ? 3 : 0, height - 0.06, 0]} material={rim}>
              <cylinderGeometry args={[big ? 0.75 : 0.55, big ? 0.75 : 0.55, 0.08, 28]} />
            </mesh>
            <mesh position={[fan ? 3 : 0, height - 0.11, 0]} material={fixture}>
              <cylinderGeometry args={[big ? 0.62 : 0.45, big ? 0.62 : 0.45, 0.04, 28]} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/** Daylight sky seen through the windows in the walkthrough. */
export function DaySky() {
  return <Sky distance={800} sunPosition={[60, 40, 30]} turbidity={6} rayleigh={1.2} mieCoefficient={0.004} mieDirectionalG={0.8} />;
}
