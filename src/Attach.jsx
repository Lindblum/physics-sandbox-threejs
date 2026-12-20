// Attach (the Object menu's; after Breath of the Wild's Fuse): the selected object (A) joined to another (B).
//
// Chosen, the menu closes and A is in attach mode: a wiggling yellow outline round it. The nearest other
// object within ATTACH.reach of it (not the platform) is B: a wiggling blue outline round it, and a wiggling
// line between the nearest points of the two. A (the gamepad's), Enter, or a click on B attaches them: A
// turned (by no more than ATTACH.turn) so a flat face of it lies flush with B's face there, moved along
// till they touch, and the two joined there by a fixed joint from then on (they move as one; they don't
// collide with each other). B, Esc, another tool or another selection: attach mode left, nothing joined.
//
// Each attachment is kept on both objects' defs, `attach: [{ key, anchor, frame }]` (the same `key` on
// both; `anchor` and `frame` the joint's, in that object's own frame), not by id: ids change (Undo makes
// every object afresh, a new material makes one again), and the pair is found again by its key. Copied,
// an object leaves its attachments behind; deleted, its partner's half is left alone, joined to nothing.

import { useEffect, useMemo, useReducer, useRef, useSyncExternalStore } from 'react';
import { createPortal, useFrame, useThree } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import { useRapier } from '@react-three/rapier';
import * as THREE from 'three';
import { edgesOf, shapeOf, transformedShape } from './shapes.js';

export const ATTACH = {
  reach: 0.05, // m: B is the nearest object at most this far from A
  turn: THREE.MathUtils.degToRad(10), // A turned at most this much to lie flush
  gap: 0.0005, // m: left between them when they're brought together (touching, not into each other)
  // the outlines (each object's outline and its near side's sharp edges, as every outline's: see wireAt): wavy
  // lines px wide, rippling ± px, px per ripple, the ripples travelling along at rad/s
  edges: { px: 3, amp: 1.5, wavePx: 12, speed: 8 },
};
const COLOR = { a: '#ffd400', b: '#5aa0ff', line: '#ffd400' }; // (b: the menus' focus blue, as the other outlines)

// attach mode: { id: A's, or null }; `target`: B and the nearest points, each frame
const mode = { id: null, target: null };
const listeners = new Set();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l) => (listeners.add(l), () => listeners.delete(l));
const getId = () => mode.id;
if (import.meta.env.DEV) window.__attach = { mode, attach: () => attach.now() }; // (for tests)

/** Attach mode for object `id`. */
export function startAttach(id) {
  mode.id = id;
  mode.target = null;
  changed();
}
/** Attach mode left (nothing joined). */
export function stopAttach() {
  if (mode.id == null) return;
  mode.id = null;
  mode.target = null;
  changed();
}
export const attachingId = () => mode.id;
/** B, if attach mode has one within reach: its id, else null. */
export const attachTarget = () => mode.target?.b ?? null;
export const useAttaching = () => useSyncExternalStore(subscribe, getId);

/** What attaches (Scene's AttachMode sets it): `attach.now()` joins A to B, returning whether it did. */
export const attach = { now: () => false };

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _centroid = new THREE.Vector3();
const _q = new THREE.Quaternion();

/** How far an object reaches from its middle (m), its resizing included. */
const reachOf = (def) => (def.transform ? transformedShape(def.shape, def.transform).radius : shapeOf(def.shape).radius);

/** The nearest points of bodies `a` and `b` within `prediction` m (Rapier's, over each pair of their colliders): a ShapeContact, or null. */
function nearest(a, b, prediction) {
  let best = null;
  for (let i = 0; i < a.numColliders(); i++)
    for (let j = 0; j < b.numColliders(); j++) {
      const c = a.collider(i).contactCollider(b.collider(j), prediction);
      if (c && (!best || c.distance < best.distance)) best = c;
    }
  return best;
}

/** A's nearest object within reach (not A, not the platform, not grains): { b, contact } or null. */
function findTarget(registry, id) {
  const a = registry.get(id);
  const body = a?.body.current;
  if (!body) return null;
  const at = body.translation();
  const reach = reachOf(a.def);
  let best = null;
  for (const [other, entry] of registry) {
    if (other === id || entry.def.platform || entry.def.fluid) continue;
    const ob = entry.body.current;
    if (!ob) continue;
    const t = ob.translation();
    // (too far apart for any of them to be within reach: not asked)
    if (Math.hypot(t.x - at.x, t.y - at.y, t.z - at.z) > reach + reachOf(entry.def) + ATTACH.reach) continue;
    const contact = nearest(body, ob, ATTACH.reach);
    if (contact && contact.distance <= ATTACH.reach && (!best || contact.distance < best.contact.distance)) best = { b: other, contact };
  }
  return best;
}

/**
 * Of mesh `mesh`'s faces (as the world sees them, outward from `centre`), the one whose normal is nearest
 * `toward` (a unit vector), and the angle between: { normal, angle }.
 */
function nearestFace(mesh, centre, toward) {
  const position = mesh.geometry.getAttribute('position');
  const index = mesh.geometry.index;
  const count = index ? index.count : position.count;
  const vertex = (k, v) => v.fromBufferAttribute(position, index ? index.getX(k) : k).applyMatrix4(mesh.matrixWorld);
  let best = null;
  let bestDot = -2;
  const normal = new THREE.Vector3();
  for (let k = 0; k + 2 < count; k += 3) {
    vertex(k, _a);
    vertex(k + 1, _b);
    vertex(k + 2, _c);
    _n.subVectors(_b, _a).cross(_c.sub(_a));
    const area = _n.length();
    if (area < 1e-12) continue;
    _n.divideScalar(area);
    _centroid.copy(_a).add(_b).add(_c.add(_a)).divideScalar(3); // (_c is c − a: put back)
    if (_n.dot(_centroid.sub(centre)) < 0) _n.negate(); // (outward, mirrored or not)
    const dot = _n.dot(toward);
    if (dot > bestDot) {
      bestDot = dot;
      normal.copy(_n);
      best = true;
    }
  }
  return best ? { normal, angle: Math.acos(THREE.MathUtils.clamp(bestDot, -1, 1)) } : null;
}

// The outlines as wavy lines: each edge (edgesOf's: sharp, and soft ones that show only on the outline) cut
// into short pieces, each piece a ribbon a few px wide across the screen, pushed sideways by a sine of how far
// along its edge it is, the ripples travelling along. Which show is wireAt's choice, made here per vertex from
// the eye (in the object's own frame): a sharp edge where either of its faces looks toward the eye (or a
// border), a soft one where one does and the other doesn't. What's hidden by a surface isn't drawn.
const edgeMaterial = (color) =>
  new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, perPx: { value: 0.001 }, mpp: { value: 0.001 }, eye: { value: new THREE.Vector3() }, color: { value: new THREE.Color(color) } },
    vertexShader: /* glsl */ `
      attribute vec3 start;
      attribute vec3 end;
      attribute vec3 n1;
      attribute vec3 n2;
      attribute float soft;
      attribute float t;
      attribute float side;
      attribute float along;
      uniform float time;
      uniform float perPx;
      uniform float mpp; // m per px at the object (so the ripples are the same size on the screen wherever it is)
      uniform vec3 eye; // in the object's own frame
      void main() {
        vec3 toEye = eye - start;
        float s1 = dot(n1, toEye);
        float s2 = dot(n2, toEye);
        bool shown = soft > 0.5 ? s1 * s2 < 0.0 : (dot(n1, n1) == 0.0 || s1 > 0.0 || s2 > 0.0);
        if (!shown) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0); // (past the far plane: not drawn)
          return;
        }
        vec3 a = (modelViewMatrix * vec4(start, 1.0)).xyz;
        vec3 b = (modelViewMatrix * vec4(end, 1.0)).xyz;
        vec3 p = mix(a, b, t);
        vec3 across = cross(b - a, p);
        across = dot(across, across) > 1e-14 ? normalize(across) : vec3(0.0, 1.0, 0.0);
        float px = perPx * max(-p.z, 0.01);
        float ripple = sin(along / mpp * ${((2 * Math.PI) / ATTACH.edges.wavePx).toFixed(4)} - time * ${ATTACH.edges.speed.toFixed(1)});
        p += across * (${ATTACH.edges.amp.toFixed(2)} * ripple + side * ${(ATTACH.edges.px / 2).toFixed(2)}) * px;
        p *= 0.997; // (a touch nearer, over the faces it lies on)
        gl_Position = projectionMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      void main() { gl_FragColor = vec4(color, 1.0); }`,
    side: THREE.DoubleSide, // (a ribbon's winding turns with the edge's direction on the screen)
    depthWrite: false,
    transparent: true, // (drawn after everything, glass included, so they're judged against it)
  });

/** Shape `shape`'s edges (edgesOf's) as ribbon pieces for edgeMaterial. */
function edgeRibbons(shape) {
  const { sharp, soft } = edgesOf(shape);
  const geometry = shapeOf(shape).geometry;
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  let total = 0;
  for (const e of [sharp, soft]) for (let i = 0; i < e.length; i += 12) total += Math.hypot(e[i + 3] - e[i], e[i + 4] - e[i + 1], e[i + 5] - e[i + 2]);
  const step = Math.max((geometry.boundingSphere?.radius ?? 0.1) / 200, total / 20000); // (pieces short enough to curve smoothly; not too many)
  const start = [], end = [], n1 = [], n2 = [], softs = [], t = [], side = [], along = [], index = [];
  for (const [e, isSoft] of [[sharp, 0], [soft, 1]]) {
    for (let i = 0; i < e.length; i += 12) {
      _a.set(e[i], e[i + 1], e[i + 2]);
      _b.set(e[i + 3], e[i + 4], e[i + 5]);
      const length = _a.distanceTo(_b);
      const pieces = Math.max(1, Math.ceil(length / step));
      for (let k = 0; k < pieces; k++) {
        _c.lerpVectors(_a, _b, k / pieces);
        _n.lerpVectors(_a, _b, (k + 1) / pieces);
        const base = start.length / 3;
        for (let v = 0; v < 4; v++) {
          start.push(_c.x, _c.y, _c.z);
          end.push(_n.x, _n.y, _n.z);
          n1.push(e[i + 6], e[i + 7], e[i + 8]);
          n2.push(e[i + 9], e[i + 10], e[i + 11]);
          softs.push(isSoft);
          t.push(v >> 1);
          side.push(v & 1 ? 1 : -1);
          along.push((length * (k + (v >> 1))) / pieces);
        }
        index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
      }
    }
  }
  const ribbons = new THREE.BufferGeometry();
  ribbons.setAttribute('position', new THREE.Float32BufferAttribute(start, 3)); // (for three's sake: each vertex at its piece's start)
  ribbons.setAttribute('start', new THREE.Float32BufferAttribute(start, 3));
  ribbons.setAttribute('end', new THREE.Float32BufferAttribute(end, 3));
  ribbons.setAttribute('n1', new THREE.Float32BufferAttribute(n1, 3));
  ribbons.setAttribute('n2', new THREE.Float32BufferAttribute(n2, 3));
  ribbons.setAttribute('soft', new THREE.Float32BufferAttribute(softs, 1));
  ribbons.setAttribute('t', new THREE.Float32BufferAttribute(t, 1));
  ribbons.setAttribute('side', new THREE.Float32BufferAttribute(side, 1));
  ribbons.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
  ribbons.setIndex(index);
  return ribbons;
}

/** Object `id`'s outline as wavy lines, in its mesh (so they move with it). */
function WiggleOutline({ registry, id, material, bodies }) {
  const mesh = registry.get(id)?.mesh.current;
  const shape = bodies.find((b) => b.id === id)?.shape;
  const ribbons = useMemo(() => (shape ? edgeRibbons(shape) : null), [shape]);
  useEffect(() => () => ribbons?.dispose(), [ribbons]);
  if (!mesh || !ribbons) return null;
  return createPortal(<mesh geometry={ribbons} material={material} frustumCulled={false} renderOrder={20} raycast={() => null} />, mesh);
}

/** `material`'s view of `mesh`: m per px at it (in the mesh's own units, as `along` is), and the eye in its frame. */
function viewFor(material, mesh, camera, perPx) {
  if (!mesh) return;
  mesh.updateWorldMatrix(true, false);
  mesh.getWorldPosition(_centroid);
  camera.getWorldPosition(_n);
  const mpp = perPx * Math.max(_n.distanceTo(_centroid), 0.01);
  material.uniforms.mpp.value = mpp / mesh.matrixWorld.getMaxScaleOnAxis();
  material.uniforms.eye.value.copy(_n).applyMatrix4(_inverse.copy(mesh.matrixWorld).invert());
}
const _inverse = new THREE.Matrix4();

const LINE_POINTS = 24;

/**
 * Attach mode, drawn and done: A's outline, B's and the line between them each frame; `attach.now()` joining
 * them. `setBodies`: the list's setter (the joint kept on both defs); `record`: Undo's.
 */
export function AttachMode({ registry, bodies, setBodies, record }) {
  const id = useAttaching();
  const { world } = useRapier();
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const materials = useMemo(() => ({ a: edgeMaterial(COLOR.a), b: edgeMaterial(COLOR.b) }), []);
  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);
  const line = useRef(null);
  const target = useRef(null); // B's id, as drawn (React state only when it changes)
  const [, redraw] = useReducer((n) => n + 1, 0);
  const points = useMemo(() => new Float32Array(LINE_POINTS * 3), []);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const perPx = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov ?? 60) / 2)) / Math.max(1, size.height);
    for (const m of Object.values(materials)) {
      m.uniforms.time.value = t;
      m.uniforms.perPx.value = perPx;
    }
    viewFor(materials.a, registry.get(id)?.mesh.current, camera, perPx);
    if (target.current != null) viewFor(materials.b, registry.get(target.current)?.mesh.current, camera, perPx);
    const found = id != null ? findTarget(registry, id) : null;
    mode.target = found ? { b: found.b, contact: found.contact } : null;
    if ((found?.b ?? null) !== target.current) {
      target.current = found?.b ?? null;
      redraw();
    }
    if (!found || !line.current) return;
    // the line: from A's nearest point to B's, wiggling sideways along it
    const { point1, point2 } = found.contact;
    _a.copy(point1);
    _b.copy(point2);
    _c.subVectors(_b, _a);
    const length = _c.length();
    const side = _n.copy(_c).cross(camera.getWorldDirection(_centroid)).normalize();
    if (side.lengthSq() < 1e-8) side.set(0, 1, 0);
    for (let i = 0; i < LINE_POINTS; i++) {
      const f = i / (LINE_POINTS - 1);
      const sway = Math.sin(f * Math.PI) * Math.sin(t * 9 + f * 14) * Math.max(length * 0.15, 0.002);
      points[i * 3] = _a.x + _c.x * f + side.x * sway;
      points[i * 3 + 1] = _a.y + _c.y * f + side.y * sway;
      points[i * 3 + 2] = _a.z + _c.z * f + side.z * sway;
    }
    line.current.geometry.setPositions(points);
  });

  attach.now = () => {
    const found = mode.target;
    const a = registry.get(mode.id);
    const b = found && registry.get(found.b);
    const body = a?.body.current;
    const other = b?.body.current;
    if (!body || !other || a.def.movable === false) return false;
    record();
    const mesh = a.mesh.current;
    // turned (by ATTACH.turn at most) so a face of it faces B's face there squarely
    const facing = _n.copy(found.contact.normal2).normalize().negate(); // (into B: what A's face should point along)
    mesh.updateWorldMatrix(true, false);
    const centre = new THREE.Vector3().copy(body.translation());
    const face = nearestFace(mesh, centre, facing);
    if (face && face.angle > 1e-4 && face.angle <= ATTACH.turn) {
      _q.setFromUnitVectors(face.normal, facing).multiply(new THREE.Quaternion().copy(body.rotation()));
      body.setRotation(_q, true);
    }
    // then along, till they touch
    let contact = found.contact;
    for (let i = 0; i < 4; i++) {
      world.propagateModifiedBodyPositionsToColliders();
      contact = nearest(body, other, ATTACH.reach * 4) ?? contact;
      const move = contact.distance - ATTACH.gap;
      if (Math.abs(move) < 1e-5) break;
      const p = body.translation();
      const n = contact.normal1;
      body.setTranslation({ x: p.x + n.x * move, y: p.y + n.y * move, z: p.z + n.z * move }, true);
    }
    world.propagateModifiedBodyPositionsToColliders();
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    // joined where they touch: that point in each one's own frame, and each one's turn now
    const joint = new THREE.Vector3().addVectors(contact.point1, contact.point2).multiplyScalar(0.5);
    const half = (rb) => {
      const r = rb.rotation();
      const inverse = new THREE.Quaternion(r.x, r.y, r.z, r.w).invert();
      const anchor = joint.clone().sub(rb.translation()).applyQuaternion(inverse);
      return { anchor: anchor.toArray(), frame: inverse.toArray() };
    };
    const key = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const halfA = { key, ...half(body) };
    const halfB = { key, ...half(other) };
    const p = body.translation();
    const r = body.rotation();
    const euler = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w));
    const idA = mode.id;
    const idB = found.b;
    setBodies((list) =>
      list.map((d) =>
        d.id === idA
          ? { ...d, position: [p.x, p.y, p.z], rotation: [euler.x, euler.y, euler.z], attach: [...(d.attach ?? []), halfA] }
          : d.id === idB
            ? { ...d, attach: [...(d.attach ?? []), halfB] }
            : d,
      ),
    );
    stopAttach();
    return true;
  };

  if (id == null) return null;
  const b = target.current;
  return (
    <>
      <WiggleOutline registry={registry} id={id} material={materials.a} bodies={bodies} />
      {b != null && <WiggleOutline registry={registry} id={b} material={materials.b} bodies={bodies} />}
      {b != null && <Line ref={line} points={[[0, 0, 0], [0, 0, 0.001]]} color={COLOR.line} lineWidth={3} depthTest={false} renderOrder={10} />}
    </>
  );
}

/**
 * The attachments as fixed joints: each pair of defs sharing a key (`def.attach`) joined, made again when
 * either body is (resized, Undo), taken away when either goes. Checked each frame; nothing drawn.
 */
export function Attachments({ registry }) {
  const { world, rapier } = useRapier();
  const joints = useRef(new Map()); // key -> { joint, a, b } (the bodies' handles)
  useFrame(() => {
    const halves = new Map(); // key -> [{ body, half }…]
    for (const entry of registry.values()) {
      const body = entry.body.current;
      if (!body || !entry.def.attach) continue;
      for (const half of entry.def.attach) {
        const list = halves.get(half.key) ?? [];
        list.push({ body, half });
        halves.set(half.key, list);
      }
    }
    const alive = (handle) => handle != null && world.impulseJoints.contains(handle);
    for (const [key, j] of joints.current) {
      const pair = halves.get(key);
      const same = pair?.length === 2 && pair[0].body.handle === j.a && pair[1].body.handle === j.b && world.bodies.contains(j.a) && world.bodies.contains(j.b);
      if (same && alive(j.joint.handle)) continue;
      if (alive(j.joint.handle)) world.removeImpulseJoint(j.joint, true); // (a body gone takes its joints with it: only one still there)
      joints.current.delete(key);
    }
    for (const [key, pair] of halves) {
      if (pair.length !== 2 || joints.current.has(key)) continue;
      const [one, two] = pair;
      const v = (a) => ({ x: a[0], y: a[1], z: a[2] });
      const q = (a) => ({ x: a[0], y: a[1], z: a[2], w: a[3] });
      const data = rapier.JointData.fixed(v(one.half.anchor), q(one.half.frame), v(two.half.anchor), q(two.half.frame));
      const joint = world.createImpulseJoint(data, one.body, two.body, true);
      joint.setContactsEnabled(false); // (joined: not knocking into each other where they touch)
      joints.current.set(key, { joint, a: one.body.handle, b: two.body.handle });
    }
  });
  useEffect(
    () => () => {
      for (const j of joints.current.values()) if (world.impulseJoints.contains(j.joint.handle)) world.removeImpulseJoint(j.joint, true);
      joints.current.clear();
    },
    [world],
  );
  return null;
}
