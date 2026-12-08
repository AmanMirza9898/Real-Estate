"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { DEFAULTS, type FloorPlan } from "@/types/plan";
import {
  collisionSegments,
  doorBlockSegment,
  doorCenter,
  planBounds,
  resolveCollisions,
  type Bounds,
  type CollisionSegment,
} from "@/lib/geometry";
import { buildNavGrid, findPath } from "@/lib/pathfind";
import { roomLayouts, roomViewpoint, type RoomLayout } from "@/lib/rooms";
import { furnDrag, moveInput, player, type MoveKey } from "@/lib/runtime";
import { useProjectStore } from "@/store/useProjectStore";
import { isDoorOpen, toggleDoor, toggleLock, useInteractStore } from "@/store/useInteractStore";

// ---------------------------------------------------------------------------
// Dollhouse
// ---------------------------------------------------------------------------

export function DollhouseControls({ bounds, hasWalls }: { bounds: Bounds; hasWalls: boolean }) {
  const camera = useThree((s) => s.camera);
  const planEpoch = useProjectStore((s) => s.planEpoch);
  const focusRequest = useInteractStore((s) => s.focusRequest);
  const controls = useRef<OrbitControlsImpl>(null);

  // Freeze the framing: recompute only when a new plan is loaded / "Reset view"
  // is pressed / the first wall appears, so the camera doesn't jump while drawing.
  const frame = useMemo(() => {
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cz = (bounds.minY + bounds.maxY) / 2;
    const size = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, 20);
    return { cx, cz, size };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planEpoch, hasWalls]);
  // Stable array so re-renders don't snap the orbit target back.
  const target = useMemo<[number, number, number]>(() => [frame.cx, 0, frame.cz], [frame]);

  useEffect(() => {
    const { cx, cz, size } = frame;
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = 45;
    cam.position.set(cx + size * 0.55, size * 1.05, cz + size * 1.0);
    cam.lookAt(cx, 0, cz);
    cam.updateProjectionMatrix();
    controls.current?.target.set(cx, 0, cz);
  }, [camera, frame]);

  // Smoothly fly to a requested room.
  const fly = useRef<{ from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t: number } | null>(null);
  useEffect(() => {
    if (!focusRequest || !controls.current) return;
    const { x, y, size } = focusRequest;
    const s = Math.max(size, 10);
    fly.current = {
      from: camera.position.clone(),
      to: new THREE.Vector3(x + s * 0.35, s * 1.25, y + s * 0.75),
      tFrom: controls.current.target.clone(),
      tTo: new THREE.Vector3(x, 0, y),
      t: 0,
    };
  }, [focusRequest, camera]);
  useFrame((_, dt) => {
    const f = fly.current;
    if (!f || !controls.current) return;
    f.t = Math.min(1, f.t + dt / 0.8);
    const k = f.t * f.t * (3 - 2 * f.t);
    camera.position.lerpVectors(f.from, f.to, k);
    controls.current.target.lerpVectors(f.tFrom, f.tTo, k);
    controls.current.update();
    if (f.t >= 1) fly.current = null;
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      target={target}
      enableDamping
      dampingFactor={0.08}
      minDistance={6}
      maxDistance={Math.max(frame.size * 4, 150)}
      maxPolarAngle={Math.PI / 2.05}
      screenSpacePanning={false}
    />
  );
}

// ---------------------------------------------------------------------------
// First-person walkthrough
// ---------------------------------------------------------------------------

const KEYMAP: Record<string, MoveKey> = {
  KeyW: "forward",
  ArrowUp: "forward",
  KeyS: "back",
  ArrowDown: "back",
  KeyA: "strafeLeft",
  KeyD: "strafeRight",
  ArrowLeft: "turnLeft",
  ArrowRight: "turnRight",
  KeyQ: "turnLeft",
  KeyE: "turnRight",
};

const WALK_SPEED = 6.5; // ft/s
const RUN_MULT = 1.8;
const TURN_SPEED = 1.9; // rad/s
const LOOK_SENS = 0.0042;
const RADIUS = 0.75; // player half-width, ft
const DOOR_REACH = 4.5; // ft – how close you must stand to operate a door

// Auto tour
const TOUR_WALK = 4.2; // ft/s at 1×
const TOUR_TURN = 2.0; // rad/s at 1×
const TOUR_LOOK = 7; // seconds spent looking around each room at 1×

/** Shortest signed angle from a to b. */
function angleDiff(a: number, b: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

interface TourRun {
  rooms: RoomLayout[];
  leg: number;
  phase: "travel" | "look";
  path: { x: number; y: number }[];
  seg: number;
  t: number;
  baseYaw: number;
}

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
}

export function WalkControls({ plan, start }: { plan: FloorPlan; start: { x: number; y: number; yaw: number } }) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const doorOpen = useInteractStore((s) => s.doorOpen);
  // Walls block always; a door opening blocks only while that door is shut (or locked).
  const segments = useMemo(() => {
    const segs: CollisionSegment[] = collisionSegments(plan);
    for (const d of plan.doors) {
      if (isDoorOpen(d, doorOpen)) continue;
      const seg = doorBlockSegment(plan, d);
      if (seg) segs.push(seg);
    }
    return segs;
  }, [plan, doorOpen]);
  const doorPoints = useMemo(
    () => plan.doors.map((d) => ({ id: d.id, p: doorCenter(plan, d) })).filter((d) => d.p) as { id: string; p: { x: number; y: number } }[],
    [plan],
  );
  const focusTimer = useRef(0);

  // ---- Auto tour -----------------------------------------------------------
  const tourNonce = useInteractStore((s) => s.tour.nonce);
  const tourActive = useInteractStore((s) => s.tour.active);
  const tourRun = useRef<TourRun | null>(null);

  useEffect(() => {
    if (!tourActive) {
      tourRun.current = null;
      return;
    }
    const all = roomLayouts(plan);
    if (!all.length) {
      useInteractStore.getState().stopTour("No rooms to visit — label rooms in the 2D editor first");
      return;
    }
    // Visit order: always walk to the nearest room not seen yet.
    const rooms: RoomLayout[] = [];
    const left = [...all];
    let at = { x: pos.current.x, y: pos.current.y };
    while (left.length) {
      let bi = 0;
      let bd = Infinity;
      left.forEach((l, i) => {
        const d = Math.hypot(l.center.x - at.x, l.center.y - at.y);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      const [next] = left.splice(bi, 1);
      rooms.push(next);
      at = next.center;
    }
    tourRun.current = { rooms, leg: -1, phase: "look", path: [], seg: 0, t: Infinity, baseYaw: yaw.current };
    // Only re-plan when a new tour starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourNonce, tourActive]);

  // Navigation grid: walls + locked doors block; closed (unlocked) doors get opened on the way.
  const navGrid = useMemo(() => {
    if (!tourActive) return null;
    const segs = collisionSegments(plan);
    for (const d of plan.doors) {
      if (!d.locked) continue;
      const seg = doorBlockSegment(plan, d);
      if (seg) segs.push(seg);
    }
    const b = planBounds(plan.walls);
    // A comfortable grid, plus a tight one for narrow doorways (2 ft doors).
    return b ? { wide: buildNavGrid(b, segs, 0.6), tight: buildNavGrid(b, segs, 0.3) } : null;
  }, [plan, tourActive]);

  /** Advance the tour by dt. Returns true while the tour is steering the camera. */
  const stepTour = (dt: number): boolean => {
    const run = tourRun.current;
    const st = useInteractStore.getState();
    if (!run || !st.tour.active) return false;
    if (st.tour.paused) return false;
    const i = moveInput;
    if (i.forward || i.back || i.strafeLeft || i.strafeRight || i.turnLeft || i.turnRight) {
      st.stopTour("Tour stopped — you have the controls");
      return false;
    }
    const k = st.tour.speed;

    if (run.phase === "look") {
      run.t += dt * k;
      if (run.t < TOUR_LOOK) {
        // Sweep the view left and right around the room's main direction.
        const target = run.baseYaw + Math.sin((run.t / TOUR_LOOK) * Math.PI * 2) * 0.95;
        yaw.current += angleDiff(yaw.current, target) * Math.min(1, dt * 3 * k);
        pitch.current += (-0.08 - pitch.current) * Math.min(1, dt * 2);
        return true;
      }
      // Next room.
      run.leg += 1;
      if (run.leg >= run.rooms.length) {
        st.stopTour("🏠 Tour complete — every room visited");
        return false;
      }
      const room = run.rooms[run.leg];
      const vp = roomViewpoint(room);
      st.setTourProgress(run.leg + 1, run.rooms.length, room.room.name);
      const path = navGrid ? (findPath(navGrid.wide, pos.current, vp) ?? findPath(navGrid.tight, pos.current, vp)) : null;
      run.baseYaw = vp.yaw;
      if (!path) {
        // Unreachable (e.g. behind a locked door): hop straight there.
        pos.current = { x: vp.x, y: vp.y };
        yaw.current = vp.yaw;
        run.phase = "look";
        run.t = 0;
        st.flash(`Can't walk to ${room.room.name} (locked door?) — jumped there`);
        return true;
      }
      run.path = path;
      run.seg = 1;
      run.phase = "travel";
      return true;
    }

    // Travel along the path.
    const target = run.path[run.seg];
    if (!target) {
      run.phase = "look";
      run.t = 0;
      return true;
    }
    const dx = target.x - pos.current.x;
    const dy = target.y - pos.current.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.05) {
      run.seg += 1;
      return true;
    }
    // Face the direction of travel; slow down while turning sharply.
    const heading = Math.atan2(-dx, -dy);
    const diff = angleDiff(yaw.current, heading);
    const maxTurn = TOUR_TURN * k * dt;
    yaw.current += Math.max(-maxTurn, Math.min(maxTurn, diff));
    pitch.current += (-0.05 - pitch.current) * Math.min(1, dt * 2);
    const slow = Math.max(0.12, 1 - Math.abs(diff) / 1.4);
    const step = Math.min(dist, TOUR_WALK * k * slow * dt);
    pos.current = { x: pos.current.x + (dx / dist) * step, y: pos.current.y + (dy / dist) * step };

    // Open closed (unlocked) doors just ahead.
    for (const d of plan.doors) {
      if (d.locked || isDoorOpen(d, st.doorOpen)) continue;
      const c = doorPoints.find((p) => p.id === d.id)?.p;
      if (c && Math.hypot(c.x - pos.current.x, c.y - pos.current.y) < 4) st.setDoorOpen(d.id, true);
    }
    return true;
  };
  const cameraRequest = useProjectStore((s) => s.cameraRequest);

  const pos = useRef({ x: start.x, y: start.y });
  const yaw = useRef(start.yaw);
  const pitch = useRef(-0.05);
  const run = useRef(false);

  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = 70;
    cam.updateProjectionMatrix();
  }, [camera]);

  // Placement: a new teleport request wins, else resume the last walk pose,
  // else the default start. Idempotent, so StrictMode double-runs are safe.
  useEffect(() => {
    if (cameraRequest && cameraRequest.nonce !== player.handledNonce) {
      player.handledNonce = cameraRequest.nonce;
      pos.current = { x: cameraRequest.x, y: cameraRequest.y };
      yaw.current = cameraRequest.yaw;
      pitch.current = -0.05;
    } else if (player.active) {
      pos.current = { x: player.x, y: player.y };
      yaw.current = player.yaw;
    } else {
      pos.current = { x: start.x, y: start.y };
      yaw.current = start.yaw;
    }
    player.active = true;
    player.x = pos.current.x;
    player.y = pos.current.y;
    player.yaw = yaw.current;
    // `start` is only a fallback; re-running on its identity would undo walking.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraRequest]);

  // Keyboard.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.key === "Shift") run.current = true;
      const focus = useInteractStore.getState().focusDoor;
      if (focus && !e.repeat && (e.code === "KeyF" || e.code === "Space" || e.code === "Enter")) {
        toggleDoor(focus);
        e.preventDefault();
        return;
      }
      if (focus && !e.repeat && e.code === "KeyL") {
        toggleLock(focus);
        e.preventDefault();
        return;
      }
      const k = KEYMAP[e.code];
      if (k) {
        moveInput[k] = true;
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Shift") run.current = false;
      const k = KEYMAP[e.code];
      if (k) moveInput[k] = false;
    };
    const blur = () => {
      (Object.keys(moveInput) as MoveKey[]).forEach((k) => (moveInput[k] = false));
      run.current = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      blur();
      useInteractStore.getState().setFocusDoor(null);
    };
  }, []);

  // Drag to look (mouse + touch via pointer events).
  useEffect(() => {
    const el = gl.domElement;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let pointerId = -1;
    const onDown = (e: PointerEvent) => {
      if (dragging) return;
      dragging = true;
      pointerId = e.pointerId;
      lastX = e.clientX;
      lastY = e.clientY;
      el.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== pointerId) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      if (furnDrag.active) return; // dragging a furniture piece, not looking around
      const tour = useInteractStore.getState().tour;
      if (tour.active && !tour.paused) return; // the tour is steering the camera
      yaw.current += dx * LOOK_SENS;
      pitch.current = THREE.MathUtils.clamp(pitch.current + dy * LOOK_SENS, -1.2, 1.2);
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      dragging = false;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    el.style.touchAction = "none";
    el.style.cursor = "grab";
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.style.cursor = "";
    };
  }, [gl]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (stepTour(dt)) {
      camera.position.set(pos.current.x, DEFAULTS.eyeHeight, pos.current.y);
      camera.rotation.set(pitch.current, yaw.current, 0, "YXZ");
      player.x = pos.current.x;
      player.y = pos.current.y;
      player.yaw = yaw.current;
      return;
    }
    const i = moveInput;
    if (i.turnLeft) yaw.current += TURN_SPEED * dt;
    if (i.turnRight) yaw.current -= TURN_SPEED * dt;

    const f = (i.forward ? 1 : 0) - (i.back ? 1 : 0);
    const s = (i.strafeRight ? 1 : 0) - (i.strafeLeft ? 1 : 0);
    if (f || s) {
      const speed = WALK_SPEED * (run.current ? RUN_MULT : 1) * dt;
      const len = Math.hypot(f, s);
      // Camera looks along -Z at yaw 0. Forward in plan = (-sin, -cos); right = (cos, -sin).
      const sy = Math.sin(yaw.current);
      const cy = Math.cos(yaw.current);
      const dx = ((-sy * f + cy * s) / len) * speed;
      const dy = ((-cy * f - sy * s) / len) * speed;
      pos.current = resolveCollisions({ x: pos.current.x + dx, y: pos.current.y + dy }, RADIUS, segments);
    }

    camera.position.set(pos.current.x, DEFAULTS.eyeHeight, pos.current.y);
    camera.rotation.set(pitch.current, yaw.current, 0, "YXZ");
    player.x = pos.current.x;
    player.y = pos.current.y;
    player.yaw = yaw.current;

    // Which door (if any) is within reach and roughly in front of the player?
    focusTimer.current -= dt;
    if (focusTimer.current <= 0) {
      focusTimer.current = 0.12;
      const fx = -Math.sin(yaw.current);
      const fy = -Math.cos(yaw.current);
      let best: string | null = null;
      let bestScore = Infinity;
      for (const d of doorPoints) {
        const dx = d.p.x - pos.current.x;
        const dy = d.p.y - pos.current.y;
        const dist = Math.hypot(dx, dy);
        if (dist > DOOR_REACH) continue;
        const facing = dist < 1.2 ? 1 : (dx * fx + dy * fy) / dist; // standing in the doorway counts
        if (facing < 0.35) continue;
        const score = dist * (2 - facing);
        if (score < bestScore) {
          bestScore = score;
          best = d.id;
        }
      }
      useInteractStore.getState().setFocusDoor(best);
    }
  });

  return null;
}
