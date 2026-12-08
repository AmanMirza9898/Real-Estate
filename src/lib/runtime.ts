/**
 * Mutable, non-reactive runtime state shared between the 3D scene and DOM UI.
 * Written every frame, so it deliberately lives outside React/Zustand.
 */

/** On-screen touch buttons + keyboard both write here; the walk controller reads it. */
export const moveInput = {
  forward: false,
  back: false,
  strafeLeft: false,
  strafeRight: false,
  turnLeft: false,
  turnRight: false,
};

export type MoveKey = keyof typeof moveInput;

/** Current walkthrough player pose in plan coordinates (for the minimap). */
export const player = { x: 0, y: 0, yaw: 0, active: false, handledNonce: 0 };

/** Forget the last walk pose (e.g. after loading a different plan). */
export function resetPlayer() {
  player.active = false;
}

/** Door id → time (performance.now) it was last tried while locked, for the rattle animation. */
export const doorJiggle = new Map<string, number>();

/** True while a furniture piece is being dragged (so the walkthrough doesn't also turn the camera). */
export const furnDrag = { active: false };

/** Floor point at the centre of the 3D view (plan ft) – where newly added furniture appears. */
export const viewFocus = { x: 0, y: 0, valid: false };
