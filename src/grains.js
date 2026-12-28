import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { isShell } from './materials.js';
import { draggedOnLine, heldLine, onLine } from './grabLine.js';
import { begin, commit, drop } from './history.js';

// Things made of grains (liquids, gravel: Fluids.jsx; cloth: Cloth.jsx), and
// holding them. A hand (or the mouse) takes the grains round where it took
// hold: a handful of liquid or gravel, a patch of cloth. Held, they're
// kinematic and keep their places round the holder's point as it moves and
// turns; let go, they fly on at the holder's speed.

/** Every pour and cloth by its object's id: { def, material, radius (its grains'), bodies, meshes() (what's drawn, to point at) }. */
export const pours = new Map();
if (import.meta.env.DEV) window.__pours = pours; // (for tests)
/** Who holds grains now, by holder ('left', 'right', 'pointer'): { id, by, bodies, offsets, point, turn0, velocity, last }. */
export const grainHolds = new Map();

const DYNAMIC = 0; // Rapier's RigidBodyType
const KINEMATIC = 2;
const HANDFUL = 0.04; // m: liquid and gravel: the grains this near where it's taken (or a few grains' worth, if bigger)
const PATCH = 3; // cloth: the points within this many of its balls' radii
const MAX_TAKEN = 80;
const MAX_THROW = 10; // m/s

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();

/** Pour `id`'s grain nearest world point `p`, and how far its surface is from it: { body, distance }, or null. */
export function nearestGrain(id, p) {
  const pour = pours.get(id);
  if (!pour) return null;
  let best = null;
  for (const b of pour.bodies) {
    const d = _v.copy(b.translation()).distanceTo(p) - pour.radius;
    if (!best || d < best.distance) best = { body: b, distance: d };
  }
  return best;
}

/** The pour or cloth whose grains are nearest world point `p` (within `reach` of their surface): { id, distance }, or null. */
export function grainsNear(p, reach) {
  let best = null;
  for (const id of pours.keys()) {
    const g = nearestGrain(id, p);
    if (g && g.distance <= reach && (!best || g.distance < best.distance)) best = { id, distance: g.distance };
  }
  return best;
}

/** The meshes drawing the grains, to point at (each with userData.pourId). */
export const grainMeshes = () => [...pours.values()].flatMap((p) => p.meshes?.() ?? []).filter(Boolean);

/** `by` takes pour `id`'s grains round world point `point`, turned as `quaternion` (the holder's) is. Returns the hold, or null. */
export function takeGrains(id, by, point, quaternion = new THREE.Quaternion()) {
  const pour = pours.get(id);
  if (!pour) return null;
  releaseGrains(by);
  const reach = isShell(pour.material) ? pour.radius * PATCH : Math.max(HANDFUL, pour.radius * 4);
  let taken = pour.bodies
    .filter((b) => !b.isKinematic())
    .map((b) => ({ b, d: _v.copy(b.translation()).distanceTo(point) }))
    .filter((x) => x.d <= reach + pour.radius)
    .sort((a, b) => a.d - b.d)
    .slice(0, MAX_TAKEN)
    .map((x) => x.b);
  if (!taken.length) {
    const nearest = nearestGrain(id, point);
    if (!nearest || nearest.body.isKinematic()) return null;
    taken = [nearest.body];
  }
  for (const b of pour.bodies) b.wakeUp();
  const inverse = quaternion.clone().invert();
  const hold = {
    id,
    by,
    bodies: taken,
    offsets: taken.map((b) => new THREE.Vector3().copy(b.translation()).sub(point).applyQuaternion(inverse)),
    point: point.clone(),
    turn: quaternion.clone(),
    velocity: new THREE.Vector3(),
    last: null,
  };
  for (const b of taken) b.setBodyType(KINEMATIC, true);
  begin(); // (a drag: an action to undo if it moves them)
  hold.start = point.clone();
  hold.turn0 = quaternion.clone();
  grainHolds.set(by, hold);
  return hold;
}

/** `by` takes every grain (point) of pour `id`, about world point `point`: the whole thing moved and turned at once (the frame's Grab and Rotate). Returns the hold, or null. */
export function takeWholePour(id, by, point) {
  const pour = pours.get(id);
  if (!pour?.bodies.length || pour.bodies.some((b) => b.isKinematic())) return null; // (part of it held already)
  releaseGrains(by);
  for (const b of pour.bodies) b.wakeUp();
  const hold = {
    id,
    by,
    bodies: [...pour.bodies],
    offsets: pour.bodies.map((b) => new THREE.Vector3().copy(b.translation()).sub(point)),
    point: point.clone(),
    turn: new THREE.Quaternion(),
    turn0: new THREE.Quaternion(),
    velocity: new THREE.Vector3(),
    last: null,
    start: point.clone(),
  };
  for (const b of hold.bodies) b.setBodyType(KINEMATIC, true);
  begin();
  grainHolds.set(by, hold);
  return hold;
}

/** `by`'s held grains to world point `point` (or as near as their axis lets them, Grab limited to one: grabLine.js), turned as `quaternion`, over `dt` seconds (their velocity followed, for the throw). */
export function moveGrains(by, point, quaternion, dt) {
  const hold = grainHolds.get(by);
  if (!hold) return;
  if (!pours.has(hold.id)) {
    grainHolds.delete(by); // (its pour went)
    return;
  }
  const line = heldLine(hold, hold.id);
  if (line) point = onLine(line, point, new THREE.Vector3());
  if (quaternion) hold.turn.copy(quaternion);
  if (hold.last && dt > 0) hold.velocity.lerp(_v.subVectors(point, hold.last).divideScalar(dt), 0.5);
  hold.last = (hold.last ?? new THREE.Vector3()).copy(point);
  hold.point.copy(point);
  hold.bodies.forEach((b, i) => b.setNextKinematicTranslation(_v.copy(hold.offsets[i]).applyQuaternion(_q.copy(hold.turn)).add(point)));
}

/** `by` lets go: its grains fly on at the speed they were moving (`still`: stopped where they are). */
export function releaseGrains(by, still = false) {
  const hold = grainHolds.get(by);
  grainHolds.delete(by);
  if (hold) {
    if (hold.point.distanceTo(hold.start) > 0.01 || (hold.turn0 && hold.turn.angleTo(hold.turn0) > 0.01)) commit();
    else drop();
  }
  if (!hold || !pours.has(hold.id)) return;
  const v = still ? new THREE.Vector3() : hold.velocity.clampLength(0, MAX_THROW);
  for (const b of hold.bodies) {
    b.setBodyType(DYNAMIC, true);
    b.setLinvel(v, true);
  }
}

const NEAR_RADII = 3; // a click this many grains' radii from a grain is on its pour...
const NEAR_ANGLE = 0.03; // ...or this far off it as you see it (radians: about 1.7°)

/** The pour world `ray` passes through or close by (its nearest such grain's, along the ray): its id, or null. */
export function pourNear(ray) {
  let best = null;
  for (const [id, pour] of pours)
    for (const b of pour.bodies) {
      const along = _v.copy(b.translation()).sub(ray.origin).dot(ray.direction);
      if (along <= 0 || (best && along >= best.along)) continue;
      const off = Math.sqrt(Math.max(0, _v.lengthSq() - along * along));
      if (off <= Math.max(pour.radius * NEAR_RADII, along * NEAR_ANGLE)) best = { id, along };
    }
  return best?.id ?? null;
}

/** Pour `id`'s total mass, kg. */
export const pourMass = (id) => pours.get(id)?.bodies.reduce((m, b) => m + b.mass(), 0) ?? 0;

/** Where pour `id` is: the middle of its grains (into `out`). */
export function pourCentre(id, out) {
  const pour = pours.get(id);
  out.set(0, 0, 0);
  if (!pour?.bodies.length) return out;
  for (const b of pour.bodies) out.add(b.translation());
  return out.divideScalar(pour.bodies.length);
}

const POINTER = 'pointer'; // (the mouse's hold, as Holds calls it)
const TURN_PER_PX = 0.01; // radians a handful turns per pixel Select's right button drags it (as a rigid object)

/**
 * Where grain position `t` of `pour` is drawn (into `out`): where it is, or, while it's being
 * resized (`pour.preview`: { centre, k }), that far from the preview's centre, × k.
 */
export function shownAt(pour, t, out) {
  out.copy(t);
  const p = pour?.preview;
  return p ? out.sub(p.centre).multiplyScalar(p.k).add(p.centre) : out;
}

/**
 * Pour `def` resized × `k` about its middle, as it is now: its grains (or cloth's points) where they
 * are, spread × k, each grain k times as big, a cloth's threads k times as long (its detail ÷ k, so it's
 * made of as many). `rev` counts up, so it's made again. The same `def` when there's nothing to do.
 */
export function resizedPour(def, k) {
  const pour = pours.get(def.id);
  if (!pour?.bodies.length) return def;
  k = THREE.MathUtils.clamp(k, RESIZED_RADIUS.min / pour.radius, RESIZED_RADIUS.max / pour.radius); // (grains or threads too small or big go wild, and can hang the physics)
  if (Math.abs(k - 1) < 1e-4) return def;
  const c = pourAnchor(def.id, new THREE.Vector3());
  const grains = pour.bodies.flatMap((b) => _v.copy(b.translation()).sub(c).multiplyScalar(k).add(c).toArray());
  const t = (def.transform ? new THREE.Matrix3().fromArray(def.transform) : new THREE.Matrix3()).multiplyScalar(k);
  return { ...def, linvel: undefined, grains, grainRadius: pour.radius * k, transform: [...t.elements], rev: (def.rev ?? 0) + 1 };
}
const RESIZED_RADIUS = { min: 0.002, max: 0.08 }; // m: a grain's (or a cloth's balls') least and most, resized

/**
 * What pour `id` is resized about (into `out`): its middle across, its bottom
 * up and down, so it stays standing where it is (grown, not sunk into the floor).
 */
export function pourAnchor(id, out) {
  pourCentre(id, out);
  const pour = pours.get(id);
  if (pour?.bodies.length) out.y = Math.min(...pour.bodies.map((b) => b.translation().y));
  return out;
}

/**
 * Pointer handlers for pour `id`'s drawn meshes: over it, it's in `pointed`
 * (pointer id -> its id, for its label); a press `grabs(e)` allows takes a
 * handful (a patch of cloth) and carries it along the pointer's ray, at the
 * distance it was taken from; let go, it's thrown.
 */
export function useGrainPointer(id, grabs, pointed, onTake) {
  const controls = useThree((s) => s.controls);
  const camera = useThree((s) => s.camera);
  const drag = useRef(null); // { pointerId, ray, distance }; the right button's: { pointerId, turn: true, x, y, point, quaternion }
  useFrame((_, delta) => {
    const d = drag.current;
    if (!d) return;
    const hold = grainHolds.get(POINTER);
    if (!hold) {
      drag.current = null;
      if (controls) controls.enabled = true;
      return;
    }
    if (d.turn) moveGrains(POINTER, d.point, d.quaternion, Math.min(delta, 0.1));
    else {
      const line = heldLine(hold, id);
      const to = line ? draggedOnLine(d, line, hold.point, new THREE.Vector3()) : d.ray.at(d.distance, new THREE.Vector3());
      moveGrains(POINTER, to, null, Math.min(delta, 0.1));
    }
  });
  const letGo = (e) => {
    if (drag.current?.pointerId !== e.pointerId) return;
    drag.current = null;
    releaseGrains(POINTER);
    if (controls) controls.enabled = true;
  };
  return {
    onPointerDown: (e) => {
      if (!grabs?.(e) || drag.current) return;
      e.stopPropagation();
      if (!takeGrains(id, POINTER, e.point)) return;
      onTake?.(id); // (Select: selected as it's taken, as a rigid one is on its press)
      // (the right button: the handful turned where it is, as a rigid object is)
      drag.current =
        e.button === 2
          ? { pointerId: e.pointerId, turn: true, x: e.nativeEvent?.clientX ?? 0, y: e.nativeEvent?.clientY ?? 0, point: e.point.clone(), quaternion: new THREE.Quaternion() }
          : { pointerId: e.pointerId, ray: e.ray.clone(), distance: e.distance };
      e.target?.setPointerCapture?.(e.pointerId);
      if (controls) controls.enabled = false;
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (d?.turn && d.pointerId === e.pointerId && e.nativeEvent) {
        // across, about the world's up; up and down, about the screen's across (as turnHeld turns a rigid one)
        const { clientX: x, clientY: y } = e.nativeEvent;
        d.quaternion.premultiply(_q.setFromAxisAngle(_v.set(0, 1, 0), (x - d.x) * TURN_PER_PX));
        d.quaternion.premultiply(_q.setFromAxisAngle(_v.set(1, 0, 0).applyQuaternion(camera.quaternion), (y - d.y) * TURN_PER_PX));
        d.x = x;
        d.y = y;
      } else if (d && d.pointerId === e.pointerId) d.ray.copy(e.ray); // (the camera moving re-runs hover with no pointerId)
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
    onPointerOver: (e) => {
      if (e.internalPointer && e.pointerType !== 'ray') return;
      e.stopPropagation(); // (what's in front is what's pointed at: not the object behind it too)
      pointed?.set(e.pointerId, id);
    },
    onPointerOut: (e) => {
      if (pointed?.get(e.pointerId) === id) pointed.delete(e.pointerId);
    },
  };
}
