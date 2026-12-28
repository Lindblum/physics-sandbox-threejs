// Undo / Redo: a snapshot of the scene taken as each action starts.
//
// Nothing runs between actions. An action (a tool's click, a resize, a drag)
// calls record() as it starts, or begin() and then commit() for a drag, which
// only counts if the object moved (a press that only selects isn't one).
// A snapshot is the list of objects, each where it is and how it's moving at
// that moment (a pour's grains each where they are), so undoing puts them
// back as they were and the physics carries on from there. App supplies how
// to take one (capture) and put one back (restore): setupHistory.

import * as THREE from 'three';
import { pours } from './grains.js';

const LIMIT = 30; // snapshots kept, each way
const undos = [];
const redos = [];
let pending = null; // begun, not yet committed (a drag)
let hooks = null; // { capture: () => snapshot, restore: (snapshot) => void }
let version = 0;
const listeners = new Set();
let state = { canUndo: false, canRedo: false };

function changed() {
  version++;
  state = { canUndo: undos.length > 0, canRedo: redos.length > 0 };
  for (const l of listeners) l();
}

/** How App takes a snapshot and puts one back. */
export function setupHistory(next) {
  hooks = next;
}

/** An action starts now: the scene as it is, to undo back to. */
export function record() {
  if (!hooks) return;
  pending = null;
  undos.push(hooks.capture());
  if (undos.length > LIMIT) undos.shift();
  redos.length = 0;
  changed();
}

/** A drag may start now: the scene as it is, kept until commit() (it moved) or dropped. */
export function begin() {
  if (hooks && !pending) pending = hooks.capture();
}

/** The drag begun moved something: it's an action, to undo. */
export function commit() {
  if (!pending) return;
  undos.push(pending);
  pending = null;
  if (undos.length > LIMIT) undos.shift();
  redos.length = 0;
  changed();
}

/** The drag begun moved nothing: forget it. */
export function drop() {
  pending = null;
}

/** The scene back as it was before the last action (the scene now kept, to redo). */
export function undo() {
  if (!hooks || !undos.length) return;
  pending = null;
  redos.push(hooks.capture());
  hooks.restore(undos.pop());
  changed();
}

/** The last action undone, done again. */
export function redo() {
  if (!hooks || !redos.length) return;
  pending = null;
  undos.push(hooks.capture());
  hooks.restore(redos.pop());
  changed();
}

/** For useSyncExternalStore: { canUndo, canRedo }. */
export const subscribeHistory = (l) => (listeners.add(l), () => listeners.delete(l));
export const getHistory = () => state;

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const triple = (v) => [v.x, v.y, v.z];

/**
 * The objects as they are now: `bodies` (see Physics.jsx), each with where
 * its Rapier body is (from `registry`) and how it's moving; a pour (liquid,
 * gravel, cloth, soft body) with each of its grains where it is.
 */
export function captureScene(bodies, registry) {
  return bodies.map((def) => {
    if (def.fluid) {
      const pour = pours.get(def.id);
      if (!pour?.bodies.length) return def;
      const grains = new Array(pour.bodies.length * 3);
      pour.bodies.forEach((b, i) => {
        const t = b.translation();
        grains[i * 3] = t.x;
        grains[i * 3 + 1] = t.y;
        grains[i * 3 + 2] = t.z;
      });
      return { ...def, linvel: undefined, grains, grainRadius: pour.radius };
    }
    const b = registry.get(def.id)?.body.current;
    if (!b) return def;
    const r = b.rotation();
    _e.setFromQuaternion(_q.set(r.x, r.y, r.z, r.w));
    // (held: kinematic, its velocity not its own; put back still)
    const held = b.isKinematic();
    return { ...def, position: triple(b.translation()), rotation: [_e.x, _e.y, _e.z], linvel: held ? undefined : triple(b.linvel()), angvel: held ? undefined : triple(b.angvel()) };
  });
}
