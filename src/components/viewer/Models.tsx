"use client";

import { Component, Suspense, useMemo, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { ModelSpec } from "@/lib/photoAssets";

/** Shows `fallback` if a child throws (e.g. a model file failed to load). */
export class AssetBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    console.warn("Naksha3D: asset failed to load, using the simple version", err);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

const boxCache = new Map<string, THREE.Box3>();

/**
 * A glTF model scaled to fit a footprint: width/depth fitted while keeping its
 * proportions ("contain"), height set separately, sitting on the floor and
 * centred on (cx, cz). Front faces +z after `spec.rotY`.
 */
function FittedModelInner({ spec, w, d, cx = 0, cz = 0, height, spin = 0 }: FittedProps) {
  const { scene } = useGLTF(spec.url, false);
  const obj = useMemo(() => {
    const c = scene.clone(true);
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = spec.shadow !== false;
        m.receiveShadow = true;
        // Tens of thousands of triangles: never raycast them on mouse move.
        m.raycast = () => {};
      }
    });
    return c;
  }, [scene, spec.shadow]);
  let box = boxCache.get(spec.url);
  if (!box) {
    box = new THREE.Box3().setFromObject(scene);
    boxCache.set(spec.url, box);
  }
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const swap = Math.abs(Math.sin(spec.rotY)) > 0.5;
  const sx = swap ? size.z : size.x;
  const sz = swap ? size.x : size.z;
  const s = Math.min(w / sx, d / sz);
  const sy = height / size.y;

  const spinRef = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (spin && spinRef.current) spinRef.current.rotation.y += spin * Math.min(dt, 0.05);
  });

  return (
    <group position={[cx, 0, cz]} scale={[s, sy, s]}>
      <group rotation={[0, spec.rotY, 0]}>
        <group ref={spinRef}>
          <primitive object={obj} position={[-centre.x, -box.min.y, -centre.z]} />
        </group>
      </group>
    </group>
  );
}

interface FittedProps {
  spec: ModelSpec;
  w: number;
  d: number;
  cx?: number;
  cz?: number;
  height: number;
  /** Spin about the vertical axis (rad/s), e.g. a ceiling fan. */
  spin?: number;
}

/** Fitted model with a simple stand-in while loading or if the file is missing. */
export function FittedModel(props: FittedProps & { fallback: ReactNode }) {
  const { fallback, ...rest } = props;
  return (
    <AssetBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <FittedModelInner {...rest} />
      </Suspense>
    </AssetBoundary>
  );
}
