import * as THREE from 'three';

// Grab limited to one axis (the frame's lock: Tab, X / Y / Z, R3; see Gizmo.jsx): whatever moves the object (the
// mouse, the gamepad, a controller), it only slides along that axis, on the line through where it was as it was taken,
// or as the lock changed. On all axes it goes anywhere, as it does outside Grab.

/** Set by Gizmo.jsx. `of(id, by)`: the axis object `id`, held by `by`, is limited to (0 X, 1 Y, 2 Z), or null; `dir(axis, quaternion)`: its direction in the world. */
export const grabAxis = { of: () => null, dir: null, global: () => true };

/**
 * The line object `id`'s hold `hold` ({ by, position or point, line }) is kept to: { from, dir }, or null (free). The same one
 * as long as the lock is. `quaternion`: how it's turned (none for grains: the world's axes).
 */
export function heldLine(hold, id, quaternion) {
  const axis = hold.hands ? null : grabAxis.of(id, hold.by); // (in both hands: turned and resized, not moved)
  if (axis == null) return (hold.line = null);
  const key = `${axis}${!quaternion || grabAxis.global()}`;
  if (hold.line?.key !== key) hold.line = { key, from: (hold.position ?? hold.point).clone(), dir: grabAxis.dir(axis, quaternion ?? new THREE.Quaternion()) };
  return hold.line;
}

/** The point of `line` nearest `point`, into `out`. */
export function onLine(line, point, out) {
  const along = _v.subVectors(point, line.from).dot(line.dir);
  return out.copy(line.from).addScaledVector(line.dir, along);
}

/**
 * Where a pointer's `drag` ({ ray }) has pulled something along `line`, into `out`: as far as its ray has gone along
 * it since the drag began (or the lock changed), so it keeps under the mouse, toward you and away too.
 */
export function draggedOnLine(drag, line, now, out) {
  const along = alongLine(drag.ray, line.from, line.dir);
  if (drag.line !== line) {
    drag.line = line;
    drag.along0 = along;
  }
  if (along == null) return out.copy(now); // (looking straight along it: no telling how far)
  drag.along0 ??= along;
  return out.copy(line.from).addScaledVector(line.dir, along - drag.along0);
}

/** Where along the line through `origin` in (unit) direction `dir` the ray comes nearest it, or null if they're parallel. */
export function alongLine(ray, origin, dir) {
  const b = dir.dot(ray.direction);
  const denom = 1 - b * b;
  if (denom < 1e-4) return null;
  _v.subVectors(origin, ray.origin);
  return (b * ray.direction.dot(_v) - dir.dot(_v)) / denom;
}

const _v = new THREE.Vector3();
