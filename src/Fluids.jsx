import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useBeforePhysicsStep, useRapier } from '@react-three/rapier';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { freeze } from './snow.js';
import { settle } from './settle.js';
import { AIR_DENSITY, isShell, materialById } from './materials.js';
import { shapeOf } from './shapes.js';
import { GROUPS, lookMaterial, lookOf, onLooksChanged, paintedLook } from './Physics.jsx';
import { ClothSheet } from './Cloth.jsx';
import { pours, shownAt, useGrainPointer } from './grains.js';
import { LiquidSurface } from './liquidSurface.js';

// Things made of grains rather than one solid (a material's `simulation`
// column): the shape a tool makes is filled with grains, each its own Rapier
// body, so they pour, splash, pile up and push and are pushed by the objects
// around them.
//
//   granular (gravel)  round stones, drawn as faceted pebbles, that hardly roll
//                    (their spin damped: STONE_SPIN), so they heap as angular
//                    ones do, for half the work; a heap at rest sleeps (settle.js)
//   granular, bonded (snow)  round grains frozen together in lumps that break and
//                    pack again (snow.js), drawn as a liquid is, one surface round them
//   liquid           slippery round droplets that also cling together
//                    (cohesion: neighbours pulled toward each other, so a liquid
//                    beads and holds together, mercury most) and drag on each
//                    other (viscosity: neighbours' velocities evened out, honey
//                    most); drawn as one smooth surface round them all
//                    (liquidSurface.js), so they run together
//
// A pour is as many grains as its volume holds, at about the material's
// grain_count for a 10 cm cube's worth, and MAX_GRAINS in all (the oldest
// pours go). Its grains that fall off the disc go; a pour with none left goes.
// A hand or the mouse takes a handful of them (see grains.js), and pointed at
// or held, a pour shows its material and mass (see MaterialLabels).

export const MAX_GRAINS = 2400;
const MIN_PER_POUR = 20;
const MAX_PER_POUR = 900;
const FALLEN_Y = -10;
const DRAWN = { liquid: 1.7, granular: 1.15 }; // drawn this much bigger than they collide
const WET_FRICTION = 0.25; // liquids' droplets cling to what they're on (wetting it) at least this much, so a puddle stops spreading
const REACH = 2.4; // liquids: a grain feels neighbours within this many radii
const SOFT_CCD = 0.02; // m: how far ahead each grain's contacts are looked for (Rapier's soft CCD)
const STONE_SPIN = 200; // gravel: its stones' angular damping (3: marbles, that run flat)

/** A faceted pebble, an icosahedron (20 faces) knocked out of true, unit size. */
function pebble() {
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, 0).deleteAttribute('normal').deleteAttribute('uv'));
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) * (0.8 + Math.random() * 0.35), pos.getY(i) * (0.75 + Math.random() * 0.35), pos.getZ(i) * (0.8 + Math.random() * 0.35));
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}
/** A droplet: a plain icosahedron (20 faces), shaded round. */
function droplet() {
  const g = new THREE.IcosahedronGeometry(1, 0);
  g.setAttribute('normal', g.getAttribute('position').clone()); // (unit size: each corner's normal is where it is)
  return g;
}
const GEOMETRY = { liquid: droplet(), granular: pebble() };

// a liquid's surface's look: its own, less its textures (the surface has no UVs)
const surfaceLooks = new Map();
onLooksChanged(() => {
  for (const look of surfaceLooks.values()) look.dispose();
  surfaceLooks.clear();
});
function surfaceLook(material, color) {
  const key = `${material.id}:${color ?? ''}`;
  if (!surfaceLooks.has(key)) {
    const look = color ? paintedLook(material, 0, color).clone() : lookMaterial(material); // (painted with the Color tool: that colour)
    look.map = look.normalMap = look.roughnessMap = look.emissiveMap = null;
    if (color) look.color.set(color).multiplyScalar(look.userData.colorScale ?? 1); // (no pattern to darken it here; a clear one's dimmed)
    surfaceLooks.set(key, look);
  }
  return surfaceLooks.get(key);
}

/** Each pour's grains now, by its object's id: { material, radius, positions() } (for saving: see sceneFile.js). */
export const fluidGrains = new Map();

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();

/** Where a pour's grains start, and how big they are: from a saved scene, or filling its shape (`detail`: Scene → Grain Detail, a multiplier on how many). */
function grainPoints(def, material, detail = 1) {
  if (def.grains) {
    const points = [];
    for (let i = 0; i + 2 < def.grains.length; i += 3) points.push(new THREE.Vector3(def.grains[i], def.grains[i + 1], def.grains[i + 2]));
    return { radius: def.grainRadius ?? 0.006, points };
  }
  const shape = shapeOf(def.shape);
  const t = def.transform ? new THREE.Matrix3().fromArray(def.transform) : new THREE.Matrix3();
  const det = Math.abs(t.determinant());
  const volume = shape.volume * det;
  const most = MAX_PER_POUR * Math.max(1, detail);
  const count = THREE.MathUtils.clamp((material.grainCount * detail * volume) / 0.001, MIN_PER_POUR, most);
  let spacing = Math.cbrt(volume / count); // (in the world)
  let step = spacing / Math.cbrt(det); // (in the shape's own space)
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(...def.rotation));
  const at = new THREE.Vector3(...def.position);
  const r = shape.radius;
  let best = { radius: spacing / 2, points: [] };
  // (walls thinner than a grain, a hollow shape's, hold few or none: finer ones, till they fill at least half of it)
  for (let tries = 0; tries < 8; tries++, spacing *= 0.85, step *= 0.85) {
    const filled = [];
    for (let x = -r; x <= r; x += step)
      for (let y = -r; y <= r; y += step)
        for (let z = -r; z <= r; z += step) {
          // (a little out of line, as grains stacked exactly would balance on each other; never overlapping, or they'd burst apart)
          const j = () => (Math.random() - 0.5) * step * 0.1;
          _p.set(x + step / 2 + j(), y + step / 2 + j(), z + step / 2 + j());
          if (shape.distance(_p) > -step * 0.3) continue;
          filled.push(_p.clone().applyMatrix3(t).applyQuaternion(turn).add(at));
        }
    if (best.points.length && filled.length > most) break;
    best = { radius: spacing / 2, points: filled };
    if (filled.length * spacing ** 3 > volume / 2) break;
  }
  return best;
}

/**
 * One pour: its grains made in the world (and taken out after), drawn as one
 * instanced mesh (and a liquid's, with `smooth`, as one surface round them).
 */
function Pour({ def, setBodies, onClick, onTake, smooth, detail, resolution, grabs, pointed }) {
  const { world, rapier } = useRapier();
  const mesh = useRef(null);
  const material = materialById(def.material);
  const skinned = material.simulation === 'liquid' || material.bond > 0;
  const grains = useMemo(() => grainPoints(def, material, detail), [def.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const drawn = grains.radius * (DRAWN[material.simulation] ?? 1);
  // a liquid's one surface round its droplets (snow's, its grains)
  const surface = useMemo(() => {
    if (!skinned || !smooth) return null;
    return new LiquidSurface(surfaceLook(material, def.color));
  }, [skinned, smooth, material]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => surface?.geometry.dispose(), [surface]);
  const surfaceRef = useRef(null);
  surfaceRef.current = surface;
  if (surface) surface.material = surfaceLook(material, def.color); // (made again when Display's looks change, or it's painted)

  useEffect(() => {
    const granular = material.simulation === 'granular';
    const frozen = material.bond > 0;
    const bodies = grains.points.map((p) => {
      const desc = rapier.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setLinearDamping(granular ? 0.05 : 0.4)
        .setAngularDamping(granular ? STONE_SPIN : 2)
        .setGravityScale(1 - AIR_DENSITY / material.density)
        .setCanSleep(true)
        .setSoftCcdPrediction(SOFT_CCD); // (fast grains caught before they pass through thin walls: a bowl's)
      if (frozen) desc.lockRotations(); // (its lump turns, not each grain: they'd roll like ball bearings)
      else if (granular) desc.setRotation(new THREE.Quaternion().random()); // (each grain its own way round)
      if (def.linvel) desc.setLinvel(...def.linvel);
      const body = world.createRigidBody(desc);
      const ball = grains.radius * (frozen ? 0.98 : granular ? 0.95 : 0.9); // (snow's touch, so a lump's held up through them)
      // each grain weighs its share of the pour (the space it stands for, not just its collider's)
      const share = (2 * grains.radius) ** 3;
      const held = (4 / 3) * Math.PI * ball ** 3;
      const collider = rapier.ColliderDesc
        .ball(ball)
        .setDensity((material.density * share) / held)
        .setFriction(granular ? material.friction : Math.max(material.friction, WET_FRICTION))
        .setRestitution(material.restitution)
        .setFrictionCombineRule(rapier.CoefficientCombineRule.Min)
        .setCollisionGroups(GROUPS.object);
      world.createCollider(collider, body);
      return body;
    });
    const pour = { def, material, radius: grains.radius, bodies, meshes: () => [surfaceRef.current, mesh.current] };
    pours.set(def.id, pour);
    fluidGrains.set(def.id, {
      material,
      radius: grains.radius,
      positions: () => pour.bodies.flatMap((b) => Object.values(b.translation())),
    });
    return () => {
      pours.delete(def.id);
      fluidGrains.delete(def.id);
      for (const b of pour.bodies) if (world.bodies.contains(b.handle)) world.removeRigidBody(b);
    };
  }, [world, rapier]); // eslint-disable-line react-hooks/exhaustive-deps
  // its own gravity turned off or on (Transform → Gravity: `def.gravity` false: none, it floats)
  useEffect(() => {
    const scale = def.gravity === false ? 0 : 1 - AIR_DENSITY / material.density;
    for (const b of pours.get(def.id)?.bodies ?? []) b.setGravityScale(scale, true);
  }, [def.gravity]); // eslint-disable-line react-hooks/exhaustive-deps

  // each frame: the grains drawn where they are (a liquid's surface round them), and those fallen off taken away
  useFrame(() => {
    const pour = pours.get(def.id);
    const m = mesh.current;
    if (!pour || (!m && !surface)) return;
    let gone = false;
    pour.bodies = pour.bodies.filter((b) => {
      if (b.translation().y >= FALLEN_Y || b.isKinematic()) return true; // (held ones stay)
      world.removeRigidBody(b);
      gone = true;
      return false;
    });
    if (gone && !pour.bodies.length) setBodies((list) => list.filter((b) => b.id !== def.id));
    // a liquid: one surface round them, but for lone ones, drawn as drops; gravel, or a liquid's Droplets: each grain
    // (being resized: drawn at the size it'll be; see shownAt)
    let singly = pour.bodies;
    if (surface) {
      const at = new Float32Array(pour.bodies.length * 3);
      pour.bodies.forEach((b, i) => shownAt(pour, b.translation(), _p).toArray(at, i * 3));
      surface.update(at, grains.radius * (pour.preview?.k ?? 1), resolution);
      singly = surface.lone.map((i) => pour.bodies[i]);
    }
    if (m) {
      _s.setScalar((surface ? grains.radius * 1.25 : drawn) * (pour.preview?.k ?? 1));
      singly.forEach((b, i) => {
        m.setMatrixAt(i, _m.compose(shownAt(pour, b.translation(), _p), _q.copy(b.rotation()), _s));
      });
      m.count = singly.length;
      m.instanceMatrix.needsUpdate = true;
      m.boundingSphere = null; // (where they are now, for pointing at them: worked out again when next needed)
    }
  });

  const handlers = { ...useGrainPointer(def.id, grabs, pointed, onTake), onClick: (e) => onClick(e, def.id) };
  if (surface) surface.userData.pourId = def.id;
  return (
    <>
      {surface && <primitive object={surface} {...handlers} />}
      <instancedMesh
        ref={mesh}
        args={[GEOMETRY[material.simulation] ?? GEOMETRY.liquid, lookOf(material), grains.points.length]}
        material={def.color ? paintedLook(material, 0, def.color) : lookOf(material)}
        frustumCulled={false}
        castShadow
        receiveShadow
        userData={{ pourId: def.id }}
        {...handlers}
      />
    </>
  );
}

/**
 * Liquids' grains cling together and drag on each other: before each step,
 * each pair of neighbours (within REACH radii) is pulled together by the
 * material's cohesion and has its velocities evened out by its viscosity.
 */
function liquidForces(pours, dt) {
  const byMaterial = new Map();
  for (const pour of pours.values()) {
    if (pour.material.simulation !== 'liquid' || !pour.bodies.length) continue;
    const group = byMaterial.get(pour.material.id) ?? { material: pour.material, bodies: [], radius: 0 };
    group.bodies.push(...pour.bodies);
    group.radius = Math.max(group.radius, pour.radius);
    byMaterial.set(pour.material.id, group);
  }
  for (const { material, bodies, radius } of byMaterial.values()) {
    const n = bodies.length;
    const h = radius * REACH;
    const pos = new Float32Array(n * 3);
    const vel = new Float32Array(n * 3);
    const dv = new Float32Array(n * 3);
    const weight = new Float32Array(n);
    const cells = new Map();
    const cellOf = (x, y, z) => `${Math.floor(x / h)},${Math.floor(y / h)},${Math.floor(z / h)}`;
    bodies.forEach((b, i) => {
      const t = b.translation();
      const v = b.linvel();
      pos.set([t.x, t.y, t.z], i * 3);
      vel.set([v.x, v.y, v.z], i * 3);
      const key = cellOf(t.x, t.y, t.z);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(i);
    });
    const pull = material.cohesion * dt;
    // (thick ones: which blob each is in, those joined by neighbours; union-find)
    const thick = material.thickness > 0;
    const blob = thick ? Int32Array.from({ length: n }, (_, i) => i) : null;
    const root = (i) => {
      while (blob[i] !== i) i = blob[i] = blob[blob[i]];
      return i;
    };
    for (let i = 0; i < n; i++) {
      const cx = Math.floor(pos[i * 3] / h);
      const cy = Math.floor(pos[i * 3 + 1] / h);
      const cz = Math.floor(pos[i * 3 + 2] / h);
      for (let x = cx - 1; x <= cx + 1; x++)
        for (let y = cy - 1; y <= cy + 1; y++)
          for (let z = cz - 1; z <= cz + 1; z++) {
            const cell = cells.get(`${x},${y},${z}`);
            if (!cell) continue;
            for (const j of cell) {
              if (j <= i) continue;
              const dx = pos[j * 3] - pos[i * 3];
              const dy = pos[j * 3 + 1] - pos[i * 3 + 1];
              const dz = pos[j * 3 + 2] - pos[i * 3 + 2];
              const d = Math.hypot(dx, dy, dz);
              if (d >= h || d < 1e-6) continue;
              const w = 1 - d / h;
              // cohesion: toward each other
              const c = (pull * w) / d;
              dv[i * 3] += dx * c;
              dv[i * 3 + 1] += dy * c;
              dv[i * 3 + 2] += dz * c;
              dv[j * 3] -= dx * c;
              dv[j * 3 + 1] -= dy * c;
              dv[j * 3 + 2] -= dz * c;
              // viscosity: their velocities toward each other's (weighed, below, by how many neighbours each has)
              for (let a = 0; a < 3; a++) {
                const rel = (vel[j * 3 + a] - vel[i * 3 + a]) * material.simViscosity * w * 0.5;
                dv[i * 3 + a] += rel;
                dv[j * 3 + a] -= rel;
              }
              weight[i] += w;
              weight[j] += w;
              if (thick) blob[root(j)] = root(i);
            }
          }
    }
    for (let i = 0; i < n; i++) {
      const k = 1 / Math.max(1, weight[i]);
      for (let a = 0; a < 3; a++) vel[i * 3 + a] += dv[i * 3 + a] * k;
    }
    if (thick) slowShearing(vel, n, root, Math.exp(-material.thickness * dt));
    bodies.forEach((b, i) => {
      if (b.isSleeping()) return;
      b.setLinvel({ x: vel[i * 3], y: vel[i * 3 + 1], z: vel[i * 3 + 2] }, false);
    });
  }
}

/**
 * A thick liquid (`thickness`, honey) resists changing shape: each droplet's velocity relative to its whole
 * blob's (`root(i)`: which one it's in) kept only × `keep`, so a heap creeps out flat, while the blob falls,
 * flies and is carried as freely as any.
 */
function slowShearing(vel, n, root, keep) {
  const blobs = new Map(); // root -> [how many, their velocities' sum]
  for (let i = 0; i < n; i++) {
    const r = root(i);
    let b = blobs.get(r);
    if (!b) blobs.set(r, (b = [0, 0, 0, 0]));
    b[0]++;
    for (let a = 0; a < 3; a++) b[a + 1] += vel[i * 3 + a];
  }
  for (let i = 0; i < n; i++) {
    const b = blobs.get(root(i));
    for (let a = 0; a < 3; a++) {
      const mean = b[a + 1] / b[0];
      vel[i * 3 + a] = mean + (vel[i * 3 + a] - mean) * keep;
    }
  }
}

/**
 * Every pour among `bodies` (those with `fluid`), and their liquids' forces;
 * `smooth`: Display → Liquid Surfaces (metaballs), `resolution`: Liquid Surface
 * Detail (how fine they are); `grainDetail`, `clothDetail`: Scene → Grain
 * Detail and Cloth Detail (for what's made from now on); `grabs(e)`: whether
 * a press picks some up, `pointed`: pointer id -> object id (for labels).
 * `setBodies` takes a pour away when it's gone, or the oldest when there are
 * more than MAX_GRAINS grains; `onClick(e, id)`: a click on the grains (the
 * tools: see Scene.jsx); cloth (see Cloth.jsx): `grabs(e)`, whether a press picks it up.
 */
export function Fluids({ bodies, setBodies, onClick, onTake, smooth, grabs, pointed, resolution, grainDetail, clothDetail }) {
  useBeforePhysicsStep((world) => {
    liquidForces(pours, world.timestep);
    const snow = [...pours.values()].filter((p) => p.material.bond > 0);
    freeze(
      snow.flatMap((p) => p.bodies),
      Math.max(0, ...snow.map((p) => p.radius)),
      snow[0]?.material.bond,
      world.timestep,
    );
    settle(
      [...pours.values()].filter((p) => p.material.simulation === 'granular'),
      world.timestep,
    );
  });
  // too many grains: the oldest pour goes
  useFrame(() => {
    let total = 0;
    for (const p of pours.values()) total += p.bodies.length;
    if (total <= MAX_GRAINS * Math.max(1, grainDetail) || pours.size < 2) return;
    const oldest = Math.min(...pours.keys());
    setBodies((list) => list.filter((b) => b.id !== oldest));
  });
  return bodies.map((def) => {
    if (!def.fluid) return null;
    const material = materialById(def.material);
    if (isShell(material))
      return (
        <ClothSheet key={`${def.id}:${def.rev ?? 0}`} def={def} material={material} fluidGrains={fluidGrains} setBodies={setBodies} onClick={onClick} onTake={onTake} grabs={grabs} pointed={pointed} detail={clothDetail} />
      );
    return <Pour key={`${def.id}:${def.rev ?? 0}`} def={def} setBodies={setBodies} onClick={onClick} onTake={onTake} smooth={smooth} detail={grainDetail} resolution={resolution} grabs={grabs} pointed={pointed} />;
  });
}
