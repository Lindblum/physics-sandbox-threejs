import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { cameraPanelOpen } from './menuFocus.js';
import { playTick } from './sound.js';
import { flashLocked } from './Physics.jsx';
import { alongLine, grabAxis } from './grabLine.js';
import { moveGrains, pourAnchor, pourCentre, pours, releaseGrains, takeWholePour } from './grains.js';

// The selected object's frame (Select picks one; see Scene.jsx): its own three
// axes, as turned as it is, a line each from its middle out past its side, a
// red cube on the end of X, a green on Y's, a blue on Z's. Dragging a cube (the
// mouse's left button, a controller's ray and trigger, or its grip:
// the probe on the cube, or the ray at it) stretches the object along that
// axis: its far side stays put, its near side follows the cube (out longer,
// in shorter), and `onResize(id, transform)` keeps the new shape when it's let
// go: its colliders, volume and mass with it.
//
// It shows only in a mode (the keyboard, while an object's selected; the same key again, or another
// object selected: none, the frame hidden), each its own handles, the axes in all:
// S, Scale: the cubes, as above.
// R, Rotate: between each two axes' ends a quarter arc from one to the other, coloured as the axis it
// turns about (the one it doesn't reach: the arc from Y to Z is red, about X), an arrowhead at its
// end pointing on round. Dragging one along its arc turns the object about that axis, round its
// middle, as far round as the pointer (or the probe) goes about it.
// G, Grab: an arrowhead at each axis's end; dragged, the object moves along that axis.
//
// Limited to one axis (`axisLock`: the gamepad's R3, Tab or X / Y / Z on the keyboard, cycling all,
// X, Y, Z), only that axis's cube and cone work, the others grey: stretched along it, turned about it. In Grab the
// object itself, dragged or moved by any input, keeps to that axis too (grabLine.js).
//
// It's part of the scene, not drawn over it: the cubes and cones lit as
// anything is, hidden behind what's in front of them; the lines solid where
// they're seen, dashed where something's in front of them (the object itself, mostly).

const AXES = [
  { axis: new THREE.Vector3(1, 0, 0), color: '#ff4a4a' },
  { axis: new THREE.Vector3(0, 1, 0), color: '#4ade5a' },
  { axis: new THREE.Vector3(0, 0, 1), color: '#4a8cff' },
];
// the arcs: about each axis, from the next axis's cube to the one after's
const RINGS = AXES.map((_, about) => ({ about, from: (about + 1) % 3, to: (about + 2) % 3 }));
const ARC_STEPS = 32; // segments in an arc
const ROTATE = 3; // handle indices from here on are Rotate's arrowheads (ROTATE + the arc), below it the cubes...
const GRAB = 6; // ...and from here on Grab's arrowheads (GRAB + the axis)
const HANDLE_M = 0.02; // a cube's edge, life size (bigger further off, as the labels are)
const ARROW = { length: 1.6, radius: 0.55 }; // an arrowhead's (Rotate's, Grab's), tip to base and its base's, in cube edges
const BEYOND_M = 0.03; // how far past the object's side its cube sits
const STRETCH = { min: 0.2, max: 10 }; // how much shorter or longer one drag makes it

/**
 * A rigid object's stretch `f` along an axis kept within STRETCH, either way round: dragged past its far side
 * (f below 0), it's mirrored, turned inside out along that axis (still at least STRETCH.min of its length).
 */
const mirrorable = (f) => Math.sign(f || 1) * THREE.MathUtils.clamp(Math.abs(f), STRETCH.min, STRETCH.max);
const GIZMO = 'gizmo'; // who holds an object being stretched (see Holds)

const _v = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m3 = new THREE.Matrix3();
const _qi = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _m4 = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);
const GREY = '#7a7a7a'; // an axis the lock leaves out

/** The axis the frame (and the gamepad's resizing and turning) is limited to: 0 X, 1 Y, 2 Z, or null (all). */
export const axisLock = { axis: null };
/** All → X → Y → Z → all. */
export function cycleAxisLock() {
  axisLock.axis = axisLock.axis == null ? 0 : axisLock.axis === 2 ? null : axisLock.axis + 1;
}
/** Axis `i` alone; already, back to all. */
export function setAxisLock(i) {
  axisLock.axis = axisLock.axis === i ? null : i;
}
/** Whether axis `i` works under the lock. */
/** Transform Axes (Physics): Local, the axes turning with the object, or Global, the world's fixed ones. App.jsx sets it. */
export const axisSpace = { global: false };

/** Axis `i`'s direction in the world for an object turned `q` (`out`, else a new vector). */
export function axisDir(i, q, out = new THREE.Vector3()) {
  out.copy(AXES[i].axis);
  return axisSpace.global ? out : out.applyQuaternion(q);
}

/** Axis `i` as seen in the object's own frame, for an object turned `q`. */
function ownAxis(i, q) {
  const a = AXES[i].axis.clone();
  return axisSpace.global ? a.applyQuaternion(_qi.copy(q).invert()) : a;
}

/** Stretching by `f` along axis `i`, in the object's own frame (a Matrix3), for an object turned `q`. */
export function axisStretch(i, f, q) {
  const scale = new THREE.Matrix3();
  if (!axisSpace.global) {
    scale.elements[i * 4] = f;
    return scale;
  }
  // R⁻¹ S R: along the world's axis, whichever way the object's turned
  const r = new THREE.Matrix3().setFromMatrix4(_m4.makeRotationFromQuaternion(q));
  scale.elements[i * 4] = f;
  return r.clone().transpose().multiply(scale).multiply(r);
}

export const axisAllowed = (i) => axisLock.axis == null || axisLock.axis === i;
/** The axis cube or cone `index` works on. */
const axisOf = (index) => (index >= GRAB ? index - GRAB : index >= ROTATE ? RINGS[index - ROTATE].about : index);

// Grab limited to an axis: the object moves along that one only, however it's moved (grabLine.js; the arrowheads keep to theirs)
let framed = null; // the object selected, whose frame shows (AxisGizmo's, each frame)
grabAxis.of = (id, by) => (gizmoMode.mode === 'grab' && id === framed && by !== GIZMO ? axisLock.axis : null);
grabAxis.dir = axisDir;
grabAxis.global = () => axisSpace.global;

/** The frame's mode: 'scale', 'rotate', 'grab', or null (none: the frame hidden). */
export const gizmoMode = { mode: null };
/** The mode's name, as the top label shows it (and the axis the lock leaves: "Scale (X)"), or null with none. */
export function modeLabel() {
  const m = gizmoMode.mode;
  if (!m) return null;
  return `${m[0].toUpperCase()}${m.slice(1)}${axisLock.axis != null ? ` (${'XYZ'[axisLock.axis]})` : ''}`;
}

/** Mode `m`; already in it, none. */
export function setGizmoMode(m) {
  gizmoMode.mode = gizmoMode.mode === m ? null : m;
  if (gizmoMode.mode) axisLock.axis = null; // (a transform starts on all axes)
}

/**
 * How far round the line through `centre` along unit `n` `at` is (a ray: where
 * it crosses the plane through `centre` square to `n`, or comes nearest the
 * centre if it doesn't; a world point: as it is): an angle from `u` toward
 * n × u, or null right on the line.
 */
function angleAbout(at, centre, n, u) {
  if (at.isVector3) _a.subVectors(at, centre);
  else {
    const dn = at.direction.dot(n);
    const t = Math.abs(dn) > 1e-3 ? _b.subVectors(centre, at.origin).dot(n) / dn : -1;
    if (t > 0) at.at(t, _a).sub(centre);
    else at.closestPointToPoint(centre, _a).sub(centre);
  }
  _a.addScaledVector(n, -_a.dot(n));
  if (_a.lengthSq() < 1e-12) return null;
  _b.crossVectors(n, u);
  return Math.atan2(_a.dot(_b), _a.dot(u));
}

/** How far shape `entry`'s hull, resized by `matrix` (a Matrix3), reaches along local `axis`: { ahead, behind }. */
function reachAlong(entry, matrix, axis) {
  let ahead = 0;
  let behind = 0;
  for (const piece of entry.shape.hull)
    for (const p of piece) {
      const along = _v.copy(p).applyMatrix3(matrix).dot(axis);
      ahead = Math.max(ahead, along);
      behind = Math.max(behind, -along);
    }
  return { ahead, behind };
}

/** Pour `id`'s points' furthest from `centre` along unit `axis`, each way, their radius included: { ahead, behind }. */
function pourReach(id, centre, axis) {
  const pour = pours.get(id);
  let ahead = 0;
  let behind = 0;
  for (const b of pour?.bodies ?? []) {
    const along = _v.copy(b.translation()).sub(centre).dot(axis);
    ahead = Math.max(ahead, along);
    behind = Math.max(behind, -along);
  }
  const r = pour?.radius ?? 0;
  return { ahead: ahead + r, behind: behind + r };
}

/**
 * The stretching and turning itself, by whoever does it: the mouse or a
 * controller's ray (a pointer, by its id) or a grip (by its hand).
 * `selected`, `handles` (the cubes' meshes, then the cones') are AxisGizmo's,
 * each frame; `onResize` Scene's.
 */
export class Stretcher {
  constructor(registry, holds) {
    this.registry = registry;
    this.holds = holds;
    this.onResize = null;
    this.onResizePour = null; // (a soft body, cloth, grains or liquid: made again at its new size)
    this.selected = null; // the object whose frame shows, or null
    this.handles = [];
    this.drag = null; // { id, by, index, centre, dir, quaternion, transform, ahead, behind, from, now }, turning: { id, by, index, rotate, centre, dir (the axis), u, quaternion, from (an angle) }, moving: { …, grab, from }
  }

  /** Whether handle `i` can be taken: shown in this mode, and not greyed by the lock. */
  usable(i) {
    return Boolean(this.handles[i]?.visible) && axisAllowed(axisOf(i));
  }

  /** Whether the frame shows. */
  get shown() {
    return this.selected != null && Boolean(this.handles[0]?.parent?.parent?.visible);
  }

  /** The cube or cone nearest world point `point`, within `reach` of its side: its index, or null. */
  handleNear(point, reach) {
    if (!this.shown) return null;
    let best = null;
    this.handles.forEach((h, i) => {
      if (!this.usable(i)) return; // (hidden in this mode, or greyed by the lock)
      const d = h.getWorldPosition(_p).distanceTo(point) - h.scale.x / 2;
      if (d <= reach && (!best || d < best.d)) best = { i, d };
    });
    return best?.i ?? null;
  }

  /** The cube or cone `raycaster` hits first: { index, distance }, or null. */
  handlePointed(raycaster) {
    if (!this.shown) return null;
    const hit = raycaster.intersectObjects(this.handles.filter((_, i) => this.usable(i)), false)[0];
    return hit ? { index: this.handles.indexOf(hit.object), distance: hit.distance } : null;
  }

  /** Where along the line through `centre` in direction `dir` `at` (a ray, or a world point) is, or null. */
  along(at, centre, dir) {
    if (at.isVector3) return _v.subVectors(at, centre).dot(dir);
    return alongLine(at, centre, dir);
  }

  /** `by` starts dragging cube or cone `index`, from `at` (a ray or a world point). Returns whether it did. */
  begin(index, by, at) {
    if (this.selected != null && pours.has(this.selected)) return this.beginPour(index, by, at);
    const id = this.selected;
    const entry = id != null ? this.registry.get(id) : null;
    if (this.drag || !entry || !this.usable(index)) return false;
    // Movable: Off: locked where it is (no hold to take: it doesn't move); Scale only, not Grab or Rotate
    const locked = entry.def.movable === false;
    if (locked && index >= ROTATE) {
      flashLocked(id); // (its outline a moment red)
      return false;
    }
    const body = entry.body.current;
    if (locked && !body) return false;
    // (taken from whoever held it: a hand gets it back when it's let go, see end)
    const h0 = locked ? null : this.holds.map.get(id);
    if (h0) this.holds.release(id, h0.by, true);
    const returnTo = (h0?.by === 'left' || h0?.by === 'right') && h0.by !== by ? h0.by : null;
    if (!locked && !this.holds.take(id, GIZMO)) return false;
    const h = locked ? { position: new THREE.Vector3().copy(body.translation()), quaternion: new THREE.Quaternion().copy(body.rotation()) } : this.holds.map.get(id);
    if (index >= GRAB) {
      // Grab's arrowhead: moving along its axis, from where `at` is along it
      const dir = axisDir(index - GRAB, h.quaternion);
      const centre = h.position.clone();
      this.drag = { id, by, index, grab: true, centre, dir, quaternion: h.quaternion.clone(), from: this.along(at, centre, dir) ?? 0, returnTo };
      return true;
    }
    if (index >= ROTATE) {
      // a cone: turning about its axis, from where `at` is round it
      const ring = RINGS[index - ROTATE];
      const dir = axisDir(ring.about, h.quaternion);
      const u = axisDir(ring.from, h.quaternion);
      const centre = h.position.clone();
      this.drag = { id, by, index, rotate: true, centre, dir, u, quaternion: h.quaternion.clone(), from: angleAbout(at, centre, dir, u) ?? 0, returnTo };
      return true;
    }
    const transform = entry.def.transform ? new THREE.Matrix3().fromArray(entry.def.transform) : new THREE.Matrix3();
    const dir = axisDir(index, h.quaternion);
    const { ahead, behind } = reachAlong(entry, transform, ownAxis(index, h.quaternion));
    const centre = h.position.clone();
    this.drag = { id, by, index, centre, dir, quaternion: h.quaternion.clone(), transform, ahead, behind, from: this.along(at, centre, dir) ?? 0, now: null, returnTo };
    return true;
  }

  /**
   * The same for a soft body, cloth, grains or a liquid (no turn of its own: the world's axes): Grab and
   * Rotate take every point of it at once and carry them round its middle; Scale grows or shrinks it
   * evenly, however a cube's dragged (shown on liquids and grains as it goes, made again at that size on release).
   */
  beginPour(index, by, at) {
    const id = this.selected;
    if (this.drag || !this.usable(index)) return false;
    const centre = pourCentre(id, new THREE.Vector3());
    if (index >= ROTATE) {
      if (!takeWholePour(id, GIZMO, centre)) return false;
      if (index >= GRAB) {
        const dir = AXES[index - GRAB].axis.clone();
        this.drag = { id, by, index, pour: true, grab: true, centre, dir, from: this.along(at, centre, dir) ?? 0 };
      } else {
        const ring = RINGS[index - ROTATE];
        const dir = AXES[ring.about].axis.clone();
        const u = AXES[ring.from].axis.clone();
        this.drag = { id, by, index, pour: true, rotate: true, centre, dir, u, from: angleAbout(at, centre, dir, u) ?? 0 };
      }
      return true;
    }
    const dir = AXES[index].axis.clone();
    const { ahead, behind } = pourReach(id, centre, dir);
    this.drag = { id, by, index, pour: true, centre, dir, ahead, behind, from: this.along(at, centre, dir) ?? 0, k: 1 };
    return true;
  }

  /** `by`'s cube to `at` (a ray or a world point): out along the axis longer by as far as it's moved, back shorter; the far side stays put. */
  move(by, at) {
    const d = this.drag;
    if (d?.by !== by) return;
    if (d.pour) {
      if (d.grab) {
        const along = this.along(at, d.centre, d.dir);
        if (along != null) moveGrains(GIZMO, _p.copy(d.centre).addScaledVector(d.dir, along - d.from), null, 1 / 60);
      } else if (d.rotate) {
        const angle = angleAbout(at, d.centre, d.dir, d.u);
        if (angle != null) moveGrains(GIZMO, d.centre, _q.setFromAxisAngle(d.dir, angle - d.from), 1 / 60);
      } else {
        const along = this.along(at, d.centre, d.dir);
        if (along == null) return;
        const span = d.ahead + d.behind;
        d.k = THREE.MathUtils.clamp((span + along - d.from) / span, STRETCH.min, STRETCH.max);
        const pour = pours.get(d.id);
        if (pour) pour.preview = { centre: pourAnchor(d.id, pour.preview?.centre ?? new THREE.Vector3()), k: d.k };
      }
      return;
    }
    if (d.grab) {
      // an arrowhead's: moved along its axis as far as `at` has
      const along = this.along(at, d.centre, d.dir);
      if (along != null) this.holds.move(d.id, GIZMO, _p.copy(d.centre).addScaledVector(d.dir, along - d.from), _q.copy(d.quaternion));
      return;
    }
    if (d.rotate) {
      // a cone's: turned about its axis, round its middle, as far as `at` has gone round it
      const angle = angleAbout(at, d.centre, d.dir, d.u);
      if (angle == null) return;
      this.holds.move(d.id, GIZMO, d.centre, _q.setFromAxisAngle(d.dir, angle - d.from).multiply(d.quaternion));
      return;
    }
    const entry = this.registry.get(d.id);
    const along = this.along(at, d.centre, d.dir);
    if (!entry || along == null) return;
    const span = d.ahead + d.behind;
    const f = mirrorable((span + along - d.from) / span); // (past its far side: mirrored)
    // in its own frame: that axis scaled (or the world's, Global), after the resizing it had
    d.now = axisStretch(d.index, f, d.quaternion).multiply(d.transform);
    this.holds.move(d.id, GIZMO, _p.copy(d.centre).addScaledVector(d.dir, (f - 1) * d.behind), _q.copy(d.quaternion));
    entry.preview = (entry.preview ?? new THREE.Matrix4()).setFromMatrix3(d.now);
  }

  /**
   * `by` lets go (or whoever's dragging, with no `by`): it keeps its new shape
   * (or turn), and stays where it is, back in the hand that held it before, if
   * that hand still grips it (`returnTo`, cleared by Grab.jsx when it lets go meanwhile).
   */
  end(by) {
    const d = this.drag;
    if (!d || (by !== undefined && d.by !== by)) return;
    this.drag = null;
    if (d.pour) {
      if (d.grab || d.rotate) releaseGrains(GIZMO, true); // (left where it's put, not thrown)
      else {
        const pour = pours.get(d.id);
        if (pour) delete pour.preview;
        if (Math.abs(d.k - 1) > 1e-3) this.onResizePour?.(d.id, d.k);
      }
      return;
    }
    const t = d.now?.elements;
    if (t) this.onResize?.(d.id, t.every((x, i) => Math.abs(x - (i % 4 === 0 ? 1 : 0)) < 1e-4) ? undefined : [...t]);
    this.holds.release(d.id, GIZMO, true);
    if (d.returnTo) this.holds.take(d.id, d.returnTo);
  }
}

/**
 * The frame of object `selected` (an id, or null), its cubes dragged by the
 * mouse (left button) or a controller's ray and trigger; a grip's
 * are Grab.jsx's. `stretcher`: a Stretcher; `viewScale()`: the world's scale in XR.
 */
export function AxisGizmo({ selected, stretcher, viewScale }) {
  const group = useRef(null);
  const lines = useRef([]);
  const handles = useRef([]);
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const controls = useThree((s) => s.controls);
  // the lines: solid where seen, dashed where hidden (drawn only where something nearer is); the handles lit
  const lineMaterials = useMemo(() => AXES.map(({ color }) => new THREE.LineBasicMaterial({ color, depthWrite: false, transparent: true })), []);
  const hiddenMaterials = useMemo(
    () => AXES.map(({ color }) => new THREE.LineDashedMaterial({ color, dashSize: 0.008, gapSize: 0.006, depthFunc: THREE.GreaterDepth, depthWrite: false, transparent: true, opacity: 0.85 })),
    [],
  );
  const handleMaterials = useMemo(() => AXES.map(({ color }) => new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.1, emissive: color, emissiveIntensity: 0.12 })), []);
  // each axis's line, its two ends set each frame (so its dashes are in metres, not stretched)
  const lineGeometries = useMemo(() => AXES.map(() => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3))), []);
  const handleGeometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const arrowGeometry = useMemo(() => new THREE.ConeGeometry(ARROW.radius, ARROW.length, 24), []); // (pointing up y)
  const coloured = useRef(undefined); // the lock the colours were last set for
  const space = useRef(axisSpace.global); // Transform Axes as last drawn
  // the arcs, their points set each frame (they reach the cubes, wherever they are)
  const arcs = useMemo(
    () =>
      RINGS.map(({ about }) => {
        const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((ARC_STEPS + 1) * 3), 3));
        const arc = new THREE.Line(geometry, lineMaterials[about]);
        const hidden = new THREE.Line(geometry, hiddenMaterials[about]);
        for (const l of [arc, hidden]) {
          l.frustumCulled = false;
          l.raycast = () => null;
        }
        arc.add(hidden);
        return arc;
      }),
    [lineMaterials, hiddenMaterials],
  );
  useEffect(
    () => () => {
      [...lineMaterials, ...hiddenMaterials, ...handleMaterials].forEach((m) => m.dispose());
      lineGeometries.forEach((g) => g.dispose());
      handleGeometry.dispose();
      arrowGeometry.dispose();
      arcs.forEach((a) => a.geometry.dispose());
    },
    [lineMaterials, hiddenMaterials, handleMaterials, lineGeometries, handleGeometry, arrowGeometry, arcs],
  );

  useFrame(() => {
    const g = group.current;
    stretcher.selected = selected;
    framed = selected;
    stretcher.handles = handles.current;
    const entry = selected != null ? stretcher.registry.get(selected) : null;
    const body = entry?.body.current;
    const pour = selected != null && !entry ? pours.get(selected) : null; // (a soft body, cloth, grains or liquid)
    if (!g || !(pour?.bodies.length || (body && entry.mesh.current)) || gizmoMode.mode == null) {
      if (g) g.visible = false;
      stretcher.end();
      return;
    }
    g.visible = true;
    // the lock's axis in its colour, the others grey
    if (coloured.current !== axisLock.axis) {
      coloured.current = axisLock.axis;
      AXES.forEach(({ color }, i) => {
        const c = axisAllowed(i) ? color : GREY;
        lineMaterials[i].color.set(c);
        hiddenMaterials[i].color.set(c);
        handleMaterials[i].color.set(c);
        handleMaterials[i].emissive.set(c);
      });
    }
    if (pour) pourCentre(selected, g.position); // (its middle, carried as it moves)
    else g.position.copy(body.translation());
    const turned = pour ? _qb.identity() : _qb.copy(body.rotation()); // (no turn of its own: the world's axes)
    g.quaternion.copy(axisSpace.global ? _qi.identity() : turned); // (Global: the world's axes)
    if (space.current !== axisSpace.global) {
      space.current = axisSpace.global;
      stretcher.end(); // (switched mid-drag: let go)
    }
    // the cubes the same size on screen however far, but never smaller than life size up close
    const viewer = gl.xr.isPresenting ? gl.xr.getCamera() : camera;
    const k = viewScale();
    const size = HANDLE_M * k * Math.max(1, viewer.getWorldPosition(_p).distanceTo(g.position) / (1.2 * k));
    const grown = pour?.preview?.k ?? 1; // (Scale dragging it: as big as it'll be)
    const matrix = pour ? null : _m3.setFromMatrix4(entry.preview ?? entry.base);
    const lengths = AXES.map((_, i) => (pour ? pourReach(selected, g.position, AXES[i].axis).ahead * grown : reachAlong(entry, matrix, ownAxis(i, turned)).ahead) + BEYOND_M * k + size / 2); // to each cube's middle
    const dragged = stretcher.drag?.index;
    // what this mode shows (the axes always)
    const mode = gizmoMode.mode;
    const showCubes = mode === 'scale';
    const showArcs = mode === 'rotate';
    const shownIn = (i) => (i >= GRAB ? mode === 'grab' : i >= ROTATE ? showArcs : showCubes);
    if (dragged != null && !shownIn(dragged)) stretcher.end(); // (the mode changed mid-drag: let go)
    // (the dashes as big on screen as the handles)
    for (const m of hiddenMaterials) {
      m.dashSize = size * 0.4;
      m.gapSize = size * 0.3;
    }
    AXES.forEach(({ axis }, i) => {
      const handle = handles.current[i];
      const line = lines.current[i];
      if (!handle || !line) return;
      const geometry = lineGeometries[i];
      geometry.attributes.position.setXYZ(1, axis.x * lengths[i], axis.y * lengths[i], axis.z * lengths[i]);
      geometry.attributes.position.needsUpdate = true;
      line.computeLineDistances(); // (into the geometry its dashed copy shares)
      handle.position.copy(axis).multiplyScalar(lengths[i]);
      handle.scale.setScalar(dragged === i ? size * 1.3 : size);
      handle.visible = showCubes;
      // Grab's arrowhead, at the axis's end, pointing out along it
      const arrow = handles.current[GRAB + i];
      if (!arrow) return;
      arrow.visible = mode === 'grab';
      arrow.position.copy(axis).multiplyScalar(lengths[i]);
      arrow.quaternion.setFromUnitVectors(_yAxis, axis);
      arrow.scale.setScalar(dragged === GRAB + i ? size * 1.3 : size);
    });
    // the arcs, a quarter round from one cube to the next (an ellipse's, when they're unequally far out), a cone at each one's middle
    RINGS.forEach(({ from, to }, r) => {
      const a = AXES[from].axis;
      const b = AXES[to].axis;
      const la = lengths[from];
      const lb = lengths[to];
      const position = arcs[r].geometry.attributes.position;
      for (let s = 0; s <= ARC_STEPS; s++) {
        const t = (s / ARC_STEPS) * (Math.PI / 2);
        _p.copy(a).multiplyScalar(la * Math.cos(t)).addScaledVector(b, lb * Math.sin(t));
        position.setXYZ(s, _p.x, _p.y, _p.z);
      }
      position.needsUpdate = true;
      arcs[r].computeLineDistances();
      arcs[r].visible = showArcs;
      const cone = handles.current[ROTATE + r];
      if (!cone) return;
      cone.visible = showArcs;
      const scale = dragged === ROTATE + r ? size * 1.3 : size;
      cone.scale.setScalar(scale);
      // an arrowhead at the arc's end, its tip there, pointing on round (the arc's way there: back along a)
      cone.position.copy(b).multiplyScalar(lb).addScaledVector(a, (ARROW.length * scale) / 2);
      cone.quaternion.setFromUnitVectors(_yAxis, _p.copy(a).negate());
    });
  });

  // (only while showing, and not greyed by the lock: not pointed at otherwise, so the pointer reaches what's behind)
  const raycastShown = function (raycaster, hits) {
    if (group.current?.visible && this.visible && axisAllowed(axisOf(handles.current.indexOf(this)))) THREE.Mesh.prototype.raycast.call(this, raycaster, hits);
  };
  // another object selected (or none): no mode, the frame hidden till one's chosen
  useEffect(() => {
    gizmoMode.mode = null;
  }, [selected]);
  // the keyboard, while an object's selected: Tab cycles the lock (all, X, Y, Z), X / Y / Z pick one (again: all);
  // S, R, G the mode (again: none).
  useEffect(() => {
    if (selected == null) return;
    const modes = { KeyS: 'scale', KeyR: 'rotate', KeyG: 'grab' };
    const onKey = (e) => {
      if (cameraPanelOpen() || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.closest?.('input, select, textarea')) return;
      if (e.code === 'Tab' && !e.shiftKey && !e.target.closest?.('.hud-stack')) cycleAxisLock();
      else if (['KeyX', 'KeyY', 'KeyZ'].includes(e.code)) setAxisLock(e.code.charCodeAt(3) - 88);
      else if (modes[e.code] && !e.shiftKey) setGizmoMode(modes[e.code]); // (Shift+G: gravity, App.jsx)
      else return;
      e.preventDefault();
      e.stopPropagation();
      playTick();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selected]);
  const pointer = (e) => `pointer:${e.pointerId}`;
  const handlers = (index) => ({
    onPointerDown: (e) => {
      if ((e.button ?? 0) !== 0 || !e.ray) return;
      e.stopPropagation();
      if (!stretcher.begin(index, pointer(e), e.ray)) return;
      e.target?.setPointerCapture?.(e.pointerId);
      if (controls) controls.enabled = false;
    },
    onPointerMove: (e) => {
      if (stretcher.drag?.by !== pointer(e)) return;
      e.stopPropagation();
      stretcher.move(pointer(e), e.ray);
    },
    onPointerUp: (e) => {
      if (stretcher.drag?.by !== pointer(e)) return;
      e.stopPropagation();
      e.target?.releasePointerCapture?.(e.pointerId);
      stretcher.end(pointer(e));
      if (controls) controls.enabled = true;
    },
    onPointerCancel: (e) => {
      stretcher.end(pointer(e));
      if (controls) controls.enabled = true;
    },
    onClick: (e) => e.stopPropagation(), // (not on to the disc behind: that would select nothing)
    onPointerOver: (e) => {
      e.stopPropagation();
      if (!e.internalPointer) document.body.style.cursor = 'move';
    },
    onPointerOut: (e) => {
      if (!e.internalPointer && !stretcher.drag) document.body.style.cursor = '';
    },
  });

  return (
    <group ref={group} visible={false}>
      {AXES.map((_, i) => (
        <group key={i}>
          <lineSegments ref={(l) => (lines.current[i] = l)} geometry={lineGeometries[i]} material={lineMaterials[i]} frustumCulled={false} raycast={() => null} />
          <lineSegments geometry={lineGeometries[i]} material={hiddenMaterials[i]} frustumCulled={false} raycast={() => null} />
          <mesh
            ref={(m) => (handles.current[i] = m)}
            geometry={handleGeometry}
            material={handleMaterials[i]}
            castShadow
            userData={{ gizmo: true }}
            raycast={raycastShown}
            {...handlers(i)}
          />
        </group>
      ))}
      {AXES.map((_, i) => (
        <mesh
          key={`grab${i}`}
          ref={(m) => (handles.current[GRAB + i] = m)}
          geometry={arrowGeometry}
          material={handleMaterials[i]}
          visible={false}
          castShadow
          userData={{ gizmo: true }}
          raycast={raycastShown}
          {...handlers(GRAB + i)}
        />
      ))}
      {RINGS.map(({ about }, r) => (
        <group key={`ring${r}`}>
          <primitive object={arcs[r]} />
          <mesh
            ref={(m) => (handles.current[ROTATE + r] = m)}
            geometry={arrowGeometry}
            material={handleMaterials[about]}
            castShadow
            userData={{ gizmo: true }}
            raycast={raycastShown}
            {...handlers(ROTATE + r)}
          />
        </group>
      ))}
    </group>
  );
}
