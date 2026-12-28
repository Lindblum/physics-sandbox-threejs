import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  BallCollider,
  CoefficientCombineRule,
  ConvexHullCollider,
  TrimeshCollider,
  CuboidCollider,
  CylinderCollider,
  RigidBody,
  interactionGroups,
  useAfterPhysicsStep,
  useBeforePhysicsStep,
  useRapier,
} from '@react-three/rapier';
import * as THREE from 'three';
import { AIR_DENSITY, DISC_MATERIAL, STARTING_MATERIALS, isShell, materialById } from './materials.js';
import { CUBE_SIZE, CYLINDER, SHAPES, SPHERE_RADIUS, metreUVs, shapeOf, transformedShape, uniformScale } from './shapes.js';
import { pulseHand } from './grip.js';
import { heldLine, onLine } from './grabLine.js';
import { grainHolds, pourCentre, pourMass, pours } from './grains.js';
import { materialMaps } from './textures.js';
import { iconSvg, modelIcon } from './Icon.jsx';
import { ui } from './theme.js';
import { ParticleSystem } from './particles.js';
import { impact, pop, scrape, setListener, updateSounds } from './sound.js';
import { begin, commit, drop } from './history.js';

export { CUBE_SIZE, SPHERE_RADIUS };

// The sandbox: a solid disc for a floor, fixed in place (gravity doesn't move
// it and it can't be picked up), its top the real floor, and the objects on it,
// each a solid shape (see shapes.js) of one material (see materials.js), with
// its mass, friction and bounce, all real size. To start with, ten objects (built-in shapes at random), one
// of each of ten materials, dropped from 10 cm above the disc at random places
// on it. An object that falls off the disc (or floats away) goes: one of the
// first ten comes back above the disc, one made since is gone.
//
// Everything moves through air (the materials table's): it drags on them
// (more on light, broad things) and buoys them up, so a gas lighter than air
// rises. Gases and plasmas don't collide with anything. Where things strike or
// slide on each other they sound like what they're made of (see sound.js), and
// some throw up particles (see particles.js); some give them off all the time,
// some glow and light what's around them, some wobble when struck. A soap
// bubble is a film of points (Cloth.jsx) that surface tension pulls round
// whatever shape it's blown in, barely heavier than the air, so it drifts
// slowly down on a light breeze, and it bursts at the first touch of anything
// but wet things, wool and fabric (see Bubbles).
//
// An object held (by a grip, or dragged with the Select tool) is kinematic: it
// goes where the hand puts it, shoving others aside, and let go it carries on
// at the hand's last velocity and spin, so it can be thrown (see Holds).

// the floor: a square platform 2 m across, 10 cm thick (`half`: from its middle to each side); its top, to begin with, is
// the floor, y = 0. (Still called the disc in the code: it was one, 1 m in radius, till December 2026.) Since December 2026
// it's an object like the rest (`platform`: a concrete box, Movable: Off), so it can be recoloured, made of something else,
// resized, unlocked and moved, or deleted; `floor` follows it.
export const DISC = { half: 1, thickness: 0.1 }; // m
/**
 * Where the floor is now: the platform's box, as the world sees it (`on` false: there's none, deleted or fallen). Kept
 * by SandboxBodies each frame; what keeps things out of the floor (aboveFloor, CameraBounds) goes by it.
 */
export const floor = { on: true, minX: -DISC.half, maxX: DISC.half, minZ: -DISC.half, maxZ: DISC.half, top: 0 };
/** Whether world point (x, z) is over the floor. */
export const overFloor = (x, z) => floor.on && x >= floor.minX && x <= floor.maxX && z >= floor.minZ && z <= floor.maxZ;
const FLOOR_GRID = 0.1; // m between the lines drawn across its top
const SPAWN_DROP = 0.1; // m: the first cubes start this far above the disc
const SPAWN_REACH = DISC.half - 0.15; // m from the centre: where they may start
const SPAWN_CLEAR = 0.3; // ...and no nearer it than this: where you start
const SPAWN_APART = 0.17; // m between their centres at least
const FALLEN_Y = -10; // m: below this an object has fallen off for good
const FLOWN_Y = 30; // m: above this one has floated away for good
const MAX_MADE = 100; // objects made with the Tools at once (the oldest goes)
const MAX_THROW = 25; // m/s: the fastest a let-go object flies
const MAX_SPIN = 30; // rad/s
const VARIANTS = 6; // looks per material, a little apart by its colour_variance

const DYNAMIC = 0; // Rapier's RigidBodyType
const KINEMATIC = 2; // (KinematicPositionBased)
/**
 * Who bumps into whom: the disc, the objects (and grains), and things that
 * touch only the floor (heavy fog), which pass through the objects.
 */
export const GROUPS = { disc: interactionGroups([0]), object: interactionGroups([1]), fixed: interactionGroups([0, 1]), floorOnly: interactionGroups([2], [0]) };
const COMBINE = { average: CoefficientCombineRule.Average, max: CoefficientCombineRule.Max, min: CoefficientCombineRule.Min, multiply: CoefficientCombineRule.Multiply };

let nextId = 1;

/**
 * A new object: { id, shape (see shapes.js), material (id), position,
 * rotation (Euler XYZ), start (one of the first ten), linvel?, angvel?,
 * transform? (a 3×3 matrix, column-major, on the shape's own space: it's been
 * resized or stretched, see Grab.jsx) }.
 */
export function makeBody(shape, material, position, rotation = [0, Math.random() * Math.PI * 2, 0], start = false, motion = {}) {
  const m = materialById(material);
  // (a material made of grains, a soft body or cloth is always simulated so: see Fluids.jsx)
  const fluid = m.simulation ? { fluid: true } : {};
  return { id: nextId++, shape, material, position, rotation, start, ...fluid, ...motion };
}

/** The platform (see DISC): a concrete box 2 m across and 10 cm thick, its top at y = 0, Movable: Off. */
export function platformBody() {
  const k = (DISC.half * 2) / CUBE_SIZE;
  return makeBody('cube', DISC_MATERIAL.id, [0, -DISC.thickness / 2, 0], [0, 0, 0], false, {
    transform: [k, 0, 0, 0, DISC.thickness / CUBE_SIZE, 0, 0, 0, k],
    movable: false,
    platform: true,
  });
}

/** `def` as a new object (a new id, so it's made afresh where `def` says: Undo / Redo putting one back). */
export const withNewId = (def) => ({ ...def, id: nextId++ });

/** The platform, then the first ten: one of each starting material, each a built-in shape at random, at random places on the disc, apart from each other. */
export function startingBodies() {
  const placed = [];
  const platform = platformBody();
  const shapes = Object.values(SHAPES).filter((s) => !s.imported); // (each a built-in shape at random, never an imported model)
  return [platform, ...STARTING_MATERIALS.map((material) => {
    const shape = shapes[Math.floor(Math.random() * shapes.length)];
    let p;
    for (let tries = 0; tries < 200; tries++) {
      const r = Math.sqrt(THREE.MathUtils.lerp(SPAWN_CLEAR ** 2, SPAWN_REACH ** 2, Math.random())); // (evenly over the ring)
      const a = Math.random() * Math.PI * 2;
      p = [r * Math.cos(a), shape.radius + SPAWN_DROP, r * Math.sin(a)];
      if (placed.every((q) => Math.hypot(q[0] - p[0], q[2] - p[2]) >= SPAWN_APART)) break;
    }
    placed.push(p);
    return makeBody(shape.id, material.id, p, undefined, true);
  })];
}

/** Where a starting object that fell off comes back: somewhere on the disc, 10 cm up. */
function respawned(def) {
  const r = SPAWN_REACH * Math.sqrt(Math.random());
  const a = Math.random() * Math.PI * 2;
  return makeBody(def.shape, def.material, [r * Math.cos(a), shapeOf(def.shape).radius + SPAWN_DROP, r * Math.sin(a)], undefined, true);
}

/** Bodies after `made` is added: the oldest made ones go past MAX_MADE. */
export function withMade(bodies, made) {
  const next = [...bodies, made];
  const made_ = (b) => !b.start && !b.platform; // (the platform never goes)
  const madeCount = next.filter(made_).length;
  if (madeCount <= MAX_MADE) return next;
  const oldest = next.find(made_);
  return next.filter((b) => b !== oldest);
}

// a repeatable random number for (a, b)
const jitter = (a, b) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
};
const _hsl = { h: 0, s: 0, l: 0 };

/** Display's settings the looks follow: Refraction, Surface Detail (see setLookQuality). */
const lookQuality = { refraction: true, surfaceDetail: true };
const LOOKS = new Map();
const lookListeners = new Set();

/**
 * Display → Refraction and Surface Detail changed: every look is made again
 * (call while rendering, before the objects are; `onLooksChanged` hears it).
 */
export function setLookQuality({ refraction, surfaceDetail }) {
  if (refraction === lookQuality.refraction && surfaceDetail === lookQuality.surfaceDetail) return;
  Object.assign(lookQuality, { refraction, surfaceDetail });
  for (const look of LOOKS.values()) look.dispose();
  LOOKS.clear();
  for (const f of lookListeners) f();
}
export const onLooksChanged = (f) => lookListeners.add(f);

/** Opacity from which a see-through material blends rather than refracts, and shows through glass by a stand-in (StandIns.jsx). */
export const STAND_IN_OPACITY = 0.5;

/**
 * A material's look as a three.js material: its colour (look `variant` of
 * VARIANTS, apart by its colour_variance), surface pattern (its bumps and
 * shine with Surface Detail), shine and glow. `transmission`: see-through as
 * glass is, refracting by its ior (Display → Refraction; always in the exported
 * scene); without it the table's opacity stands in (far cheaper).
 */
export function lookMaterial(material, { variant = 0, transmission = lookQuality.refraction, detail = lookQuality.surfaceDetail } = {}) {
  if (material.shader === 'bubble') return bubbleLook(material);
  const l = material.look;
  const transparent = l.opacity < 1;
  const look = new THREE.MeshPhysicalMaterial({
    name: material.name,
    color: l.color,
    roughness: l.roughness,
    metalness: l.metalness,
    ior: Math.min(2.333, Math.max(1, l.ior)),
    sheen: l.sheen,
    clearcoat: l.clearcoat,
    // reflectance 0.5: a dielectric's usual mirroring at its ior; less is duller
    specularIntensity: Math.min(1, l.reflectance * 2),
  });
  if (variant && l.colorVariance) {
    const v = l.colorVariance;
    look.color.getHSL(_hsl);
    look.color.setHSL(
      (_hsl.h + jitter(variant, 1) * v * 0.08 + 1) % 1,
      THREE.MathUtils.clamp(_hsl.s * (1 + jitter(variant, 2) * v * 0.5), 0, 1),
      THREE.MathUtils.clamp(_hsl.l * (1 + jitter(variant, 3) * v * 0.5), 0, 1),
    );
  }
  if (l.sheen) look.sheenColor.copy(look.color);
  const maps = materialMaps(material);
  if (maps) {
    look.map = maps.map;
    look.color.multiplyScalar(1 / maps.mean); // (the pattern darkens on average: kept true to the table's colour)
    if (l.normalStrength && detail) {
      look.normalMap = maps.normalMap;
      look.normalScale.setScalar(l.normalStrength);
    }
    if (l.roughnessVariance && detail) look.roughnessMap = maps.roughnessMap;
  }
  if (l.emissive) {
    look.emissive.set(l.emissive);
    look.emissiveIntensity = l.emissiveIntensity;
    if (maps?.emissiveMap) look.emissiveMap = maps.emissiveMap;
  }
  if (transmission && l.transmission > 0 && l.opacity < STAND_IN_OPACITY) {
    // (thick enough to bend what's behind it, as a 10 cm object does; tinted through its depth, glass green, ice blue)
    Object.assign(look, { transmission: l.transmission, thickness: 0.08 });
    if (l.attenuationColor) Object.assign(look, { attenuationColor: new THREE.Color(l.attenuationColor), attenuationDistance: l.attenuationDistance });
  } else if (transparent && l.transmission > 0) {
    // a clear one without Refraction (and in XR): its opacity dims what's behind it, but not what it mirrors,
    // which stays full strength, as on real glass (mixed by opacity, it would fade too); of its own colour,
    // only what light passing through doesn't make up for (clear glass shows none: lit, it would look milky)
    // Translucent ones (Flubber, Honey, Water, …: STAND_IN_OPACITY or more) look so with Refraction too: three's refraction
    // shows only opaque things behind glass, so these get solid stand-ins drawn into it (StandIns.jsx), which they
    // mustn't refract themselves (they'd look solid)
    look.userData.colorScale = l.opacity * (1 - l.transmission);
    if (l.opacity >= STAND_IN_OPACITY) look.userData.standIn = true;
    look.color.multiplyScalar(look.userData.colorScale);
    Object.assign(look, {
      transparent,
      opacity: l.opacity,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
  } else if (transparent) Object.assign(look, { transparent, opacity: l.opacity, depthWrite: false });
  return look;
}

/** How long (s) the soap films have been flowing: their swirls move on with it (see SandboxBodies). */
const filmTime = { value: 0 };
const FILM_NM = [80, 950]; // the film's thinnest and thickest, nm (its colours come from this)

/**
 * A soap bubble's look: a film so thin it shows nothing of its own, only what
 * it mirrors, coloured by thin-film interference (three.js's iridescence), the
 * colours swirling as the film flows and banded by its thickness, thinner
 * toward the top where it drains (darker there: too thin to colour).
 * The film's reflection is added onto what's behind it, which shows through
 * almost untouched (opacity: how much it dims it); both its sides show.
 */
function bubbleLook(material) {
  const l = material.look;
  const look = new THREE.MeshPhysicalMaterial({
    name: material.name,
    color: '#000000', // (no colour of its own: what it reflects is all there is)
    roughness: l.roughness,
    metalness: 0,
    ior: l.ior,
    specularIntensity: Math.min(1, l.reflectance * 2),
    envMapIntensity: 3, // (a film mirrors only a few percent: brightened, so its colours read as they do to the eye)
    iridescence: 1,
    iridescenceIOR: l.ior,
    iridescenceThicknessRange: FILM_NM,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: l.opacity,
    depthWrite: false,
    // added onto the scene (not mixed by its opacity, which would fade the reflections too), dimming it by its opacity
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  look.onBeforeCompile = (shader) => {
    shader.uniforms.filmTime = filmTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFilmLocal;\nvarying vec3 vFilmWorld;')
      .replace(
        '#include <begin_vertex>',
        // (where on the bubble, in its own space, and which way that faces in the world)
        '#include <begin_vertex>\nvFilmLocal = transformed;\nvFilmWorld = mat3( modelMatrix ) * transformed;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float filmTime;\nvarying vec3 vFilmLocal;\nvarying vec3 vFilmWorld;')
      .replace(
        '#include <lights_physical_fragment>',
        /* glsl */ `#include <lights_physical_fragment>
        #ifdef USE_IRIDESCENCE
        {
          vec3 p = normalize( vFilmLocal );
          float t = filmTime;
          // the film flowing: bands that wind and swirl round the bubble, slowly
          float swirl = sin( p.x * 5.0 + t * 0.50 + 1.7 * sin( p.y * 4.0 - t * 0.37 ) )
                      + sin( p.y * 6.0 - t * 0.43 + 1.5 * sin( p.z * 5.0 + t * 0.29 ) )
                      + sin( p.z * 7.0 + t * 0.61 + 1.3 * sin( p.x * 6.0 - t * 0.33 ) );
          // drained toward the top (the world's), pooled thicker at the bottom
          float drain = mix( 1.35, 0.3, smoothstep( -1.0, 1.0, normalize( vFilmWorld ).y ) );
          material.iridescenceThickness = clamp( ( 430.0 + 130.0 * swirl ) * drain, ${FILM_NM[0].toFixed(1)}, ${FILM_NM[1].toFixed(1)} );
        }
        #endif`,
      );
  };
  look.customProgramCacheKey = () => 'soap-film';
  return look;
}

export function lookOf(material, variant = 0) {
  const key = `${material.id}:${variant}`;
  if (!LOOKS.has(key)) LOOKS.set(key, lookMaterial(material, { variant }));
  return LOOKS.get(key);
}

/**
 * `material`'s look (as lookOf's, its variant `variant`) painted `color` (#rrggbb, the Color tool's): its
 * colour that one (and its glow's, if it glows), its pattern (if it has one) and the rest kept. Made once each, kept with the looks.
 */
export function paintedLook(material, variant, color) {
  const key = `${material.id}:${variant}:${color}`;
  if (!LOOKS.has(key)) {
    const look = lookMaterial(material, { variant });
    if (look.color) {
      look.color.set(color);
      const maps = look.map && materialMaps(material);
      if (maps) look.color.multiplyScalar(1 / maps.mean); // (as the table's colour: the pattern darkens on average)
      if (look.userData.colorScale) look.color.multiplyScalar(look.userData.colorScale); // (a clear one's colour dimmed, as the table's is)
      if (look.sheen) look.sheenColor.copy(look.color);
      if (look.attenuationColor && look.transmission) look.attenuationColor.set(color);
      if (look.emissiveIntensity > 0 && look.emissive.getHex()) look.emissive.set(color); // (a glowing one glows that colour too)
    }
    LOOKS.set(key, look);
  }
  return LOOKS.get(key);
}

/**
 * Who holds which objects: a grip ('left' / 'right') or a dragging pointer.
 * Each frame the held ones are moved where they were last put (kinematically),
 * and their velocity and spin are followed, so letting go throws them.
 * `registry`: id -> { body (ref to the Rapier body), collider (ref: the first
 * collider), mesh (ref), def, material, shape, measure ({ size, radius, half,
 * volume }: as resized), base (Matrix4: the mesh's, its resizing), preview
 * (Matrix4 or null: resizing it now, see Grab.jsx), jiggle }.
 */
export class Holds {
  constructor(registry) {
    this.registry = registry;
    this.map = new Map(); // id -> { by, position, quaternion, last?, velocity, spin }
  }

  /** The hands holding `id` (both while it's being resized). */
  handsOf(id) {
    const h = this.map.get(id);
    if (!h) return [];
    return h.hands ?? (h.by === 'left' || h.by === 'right' ? [h.by] : []);
  }

  /** Whether `id` is held (by anyone, or by `by`). */
  isHeld(id, by) {
    const h = this.map.get(id);
    return Boolean(h && (by === undefined || h.by === by));
  }

  /** `by` takes object `id` (from whoever had it). Returns false if it's gone, or not Movable. */
  take(id, by) {
    const entry = this.registry.get(id);
    const body = entry?.body.current;
    if (!body || entry.def.movable === false) return false; // (Movable: Off: locked where it is)
    const t = body.translation();
    const r = body.rotation();
    body.setBodyType(KINEMATIC, true);
    if (!this.map.has(id)) begin(); // (a drag: an action to undo if it moves it)
    this.map.set(id, {
      by,
      start: this.map.get(id)?.start ?? new THREE.Vector3(t.x, t.y, t.z),
      position: new THREE.Vector3(t.x, t.y, t.z),
      quaternion: new THREE.Quaternion(r.x, r.y, r.z, r.w),
      last: null,
      velocity: new THREE.Vector3(),
      spin: new THREE.Vector3(),
    });
    return true;
  }

  /** The line held object `id` is kept to (Grab limited to one axis: grabLine.js), or null. */
  lineOf(id) {
    const h = this.map.get(id);
    return h ? heldLine(h, id, h.quaternion) : null;
  }

  /** Puts held object `id` at `position` (or as near as its axis lets it, see lineOf), turned to `quaternion` (by its holder only). */
  move(id, by, position, quaternion) {
    const h = this.map.get(id);
    if (!h || h.by !== by) return;
    const line = this.lineOf(id);
    if (line) onLine(line, position, h.position);
    else h.position.copy(position);
    if (quaternion) h.quaternion.copy(quaternion);
  }

  /** `by` lets go of `id`: it flies on at the velocity and spin it had (`still`: it stays put). */
  release(id, by, still = false) {
    const h = this.map.get(id);
    if (!h || h.by !== by) return;
    this.map.delete(id);
    if (h.position.distanceTo(h.start) > MOVED) commit();
    else drop();
    const body = this.registry.get(id)?.body.current;
    if (!body) return;
    body.setBodyType(DYNAMIC, true);
    body.setLinvel(still ? { x: 0, y: 0, z: 0 } : h.velocity.clampLength(0, MAX_THROW), true);
    body.setAngvel(still ? { x: 0, y: 0, z: 0 } : h.spin.clampLength(0, MAX_SPIN), true);
  }

  /** One frame: the held objects to where they were put, and how fast they moved there. */
  step(dt) {
    for (const [id, h] of this.map) {
      const body = this.registry.get(id)?.body.current;
      if (!body) {
        this.map.delete(id);
        continue;
      }
      // (held is kinematic, whatever else may have set its body since)
      if (body.bodyType() !== KINEMATIC) body.setBodyType(KINEMATIC, true);
      // (not into the floor: held, it would pass through, and let go there, stick in it)
      const entry = this.registry.get(id);
      const geometry = entry.mesh.current?.geometry;
      if (geometry) aboveFloor(h.position, h.quaternion, geometry, entry.preview ?? entry.base);
      body.setNextKinematicTranslation(h.position);
      body.setNextKinematicRotation(h.quaternion);
      if (h.last && dt > 0) {
        _v.subVectors(h.position, h.last.position).divideScalar(dt);
        h.velocity.lerp(_v, 0.5);
        // the turn since last frame, as an axis times its angle per second
        _dq.copy(h.quaternion).multiply(_qi.copy(h.last.quaternion).invert());
        if (_dq.w < 0) _dq.set(-_dq.x, -_dq.y, -_dq.z, -_dq.w);
        const angle = 2 * Math.acos(Math.min(1, _dq.w));
        const s = Math.sqrt(1 - _dq.w * _dq.w);
        if (s > 1e-6) _v.set(_dq.x / s, _dq.y / s, _dq.z / s).multiplyScalar(angle / dt);
        else _v.set(0, 0, 0);
        h.spin.lerp(_v, 0.5);
      }
      h.last = { position: h.position.clone(), quaternion: h.quaternion.clone() };
    }
  }
}

const MOVED = 0.01; // m: a drag that moved an object less than this (a press to select it) isn't an action to undo
const _v = new THREE.Vector3();
const _low = new THREE.Vector3();
const _lowMatrix = new THREE.Matrix4();

/**
 * Lifts `position` (in place) so that something of `geometry`, resized by
 * `matrix` and turned to `quaternion`, centred there, reaches no lower than
 * the floor, if it's over the disc. Returns `position`.
 */
export function aboveFloor(position, quaternion, geometry, matrix) {
  if (!overFloor(position.x, position.z)) return position;
  _lowMatrix.makeRotationFromQuaternion(quaternion).multiply(matrix);
  const points = geometry.attributes.position;
  let low = Infinity;
  for (let i = 0; i < points.count; i++) low = Math.min(low, _low.fromBufferAttribute(points, i).applyMatrix4(_lowMatrix).y);
  if (position.y + low < floor.top) position.y = floor.top - low;
  return position;
}
const _dq = new THREE.Quaternion();
const _qi = new THREE.Quaternion();

/**
 * The lines across the platform's top, every FLOOR_GRID, edge to edge, in the cube's own space (its mesh resizes them
 * with it): just above it, so they don't flicker into it.
 */
const PLATFORM_LINES = (() => {
  const points = [];
  const h = CUBE_SIZE / 2;
  const n = Math.round(DISC.half / FLOOR_GRID);
  const step = h / n;
  const y = h + 0.0008 / (DISC.thickness / CUBE_SIZE);
  for (let i = -n; i <= n; i++) {
    const a = i * step;
    points.push(-h, y, a, h, y, a, a, y, -h, a, y, h);
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
})();
const FLOOR_LINE_MATERIAL = new THREE.LineBasicMaterial({ color: '#000000', transparent: true, opacity: 0.22, depthWrite: false });

/** A shape's collider(s), resized by `transform` if it has one, with `surface`'s friction, bounce and density (`ref`: the first). */
function Colliders({ shape, transform, surface }) {
  const hulls = (pieces) => pieces.map((points, i) => <ConvexHullCollider key={i} args={[points]} {...surface} ref={i === 0 ? surface.ref : undefined} />);
  // (a ball only made bigger or smaller: still a true ball)
  const scale = shape.id === 'sphere' && transform ? uniformScale(transform) : null;
  if (scale) return <BallCollider args={[SPHERE_RADIUS * scale]} {...surface} />;
  if (shape.trimesh) {
    // (its triangles, its mass given: a trimesh has no volume of its own to weigh)
    const t = transform ? transformedShape(shape.id, transform) : shape;
    const { density, ...rest } = surface;
    const mass = density * t.volume;
    const [cx, cy, cz] = t.spread.centre;
    const [ix, iy, iz] = t.spread.inertia;
    return (
      <TrimeshCollider
        args={[t.trimesh.vertices, t.trimesh.indices]}
        {...rest}
        massProperties={{ mass, centerOfMass: { x: cx, y: cy, z: cz }, principalAngularInertia: { x: ix * mass, y: iy * mass, z: iz * mass }, angularInertiaLocalFrame: { x: 0, y: 0, z: 0, w: 1 } }}
      />
    );
  }
  if (transform) return hulls(transformedShape(shape.id, transform).pieces);
  if (shape.id === 'cube') return <CuboidCollider args={[CUBE_SIZE / 2, CUBE_SIZE / 2, CUBE_SIZE / 2]} {...surface} />;
  if (shape.id === 'sphere') return <BallCollider args={[SPHERE_RADIUS]} {...surface} />;
  if (shape.id === 'cylinder') return <CylinderCollider args={[CYLINDER.height / 2, CYLINDER.radius]} {...surface} />;
  return hulls(shape.pieces);
}

/** A shape's measures as resized by `transform` (or not): { size, radius, half, volume }. */
function measureOf(shape, transform) {
  if (!transform) return { size: shape.size, radius: shape.radius, half: shape.half, volume: shape.volume };
  const t = transformedShape(shape.id, transform);
  return { size: t.size, radius: t.radius, half: t.half, volume: t.volume };
}

/** A resizing's 3×3 as the mesh's matrix. */
export function transformMatrix(transform) {
  const m = new THREE.Matrix4();
  if (transform) m.setFromMatrix3(new THREE.Matrix3().fromArray(transform));
  return m;
}

/**
 * One object. `registry` gets its body and mesh by id; `handlers`: the
 * pointer handlers for its mesh (see Scene.jsx: dragging and the tools).
 */
function SandboxBody({ def, registry, handlers }) {
  const body = useRef(null);
  const collider = useRef(null);
  const mesh = useRef(null);
  const material = materialById(def.material);
  const shape = shapeOf(def.shape);
  const base = useMemo(() => transformMatrix(def.transform), [def.transform]);
  // resized flat-faced objects get their own UVs, so their texture doesn't stretch with them
  const geometry = useMemo(() => (def.transform ? metreUVs(shape, base) : null), [shape, base, def.transform]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => {
    registry.set(def.id, { body, collider, mesh, def, material, shape, measure: measureOf(shape, def.transform), base, preview: null, jiggle: null });
    return () => {
      registry.delete(def.id);
      particles.forget(def.id);
    };
  }, [registry, def, material, shape, base]);
  const surface = {
    ref: collider,
    friction: material.friction,
    restitution: material.restitution,
    frictionCombineRule: CoefficientCombineRule.Min,
    restitutionCombineRule: COMBINE[material.restitutionCombine] ?? CoefficientCombineRule.Average,
    density: material.density,
    sensor: material.collides === 'none', // (a gas or plasma passes through things)
    // (heavy fog: the floor only; one that isn't Movable, the platform or another, is floor to it too)
    collisionGroups: material.collides === 'floor' ? GROUPS.floorOnly : def.movable === false ? GROUPS.fixed : GROUPS.object,
  };
  return (
    <RigidBody
      ref={body}
      // (Movable: Off, `def.movable` false: fixed where it is, as the platform is)
      type={def.movable === false ? 'fixed' : 'dynamic'}
      colliders={false}
      position={def.position}
      rotation={def.rotation}
      // (a scene opened carries on moving; rapier wants these left out, not undefined)
      {...(def.linvel && { linearVelocity: def.linvel })}
      {...(def.angvel && { angularVelocity: def.angvel })}
      // buoyancy: the air it pushes aside holds it up (a gas lighter than air rises), unless it says otherwise;
      // its gravity turned off (Transform → Gravity: `def.gravity` false): none, it floats
      gravityScale={def.gravity === false ? 0 : (material.gravityScale ?? 1 - AIR_DENSITY / material.density)}
      linearDamping={material.damping}
      angularDamping={material.damping}
    >
      <Colliders shape={shape} transform={def.transform} surface={surface} />
      <mesh
        ref={mesh}
        matrixAutoUpdate={false}
        matrix={base}
        geometry={geometry ?? shape.geometry}
        material={def.color ? paintedLook(material, def.id % VARIANTS, def.color) : lookOf(material, def.id % VARIANTS)}
        castShadow={material.look.opacity > 0.3}
        receiveShadow
        userData={{ bodyId: def.id }}
        {...handlers(def.id)}
      >
        {def.platform && <lineSegments geometry={PLATFORM_LINES} material={FLOOR_LINE_MATERIAL} raycast={() => null} />}
      </mesh>
    </RigidBody>
  );
}

/** `floor` as the platform is now (the first, if pasted copies are too), as the world sees it: its box. */
function trackFloor(registry) {
  for (const entry of registry.values()) {
    const b = entry.body.current;
    if (!entry.def.platform || !b) continue;
    const g = entry.shape.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    _floorBox.copy(g.boundingBox).applyMatrix4(_floorM.compose(_floorP.copy(b.translation()), _floorQ.copy(b.rotation()), _floorS).multiply(entry.preview ?? entry.base));
    Object.assign(floor, { on: true, minX: _floorBox.min.x, maxX: _floorBox.max.x, minZ: _floorBox.min.z, maxZ: _floorBox.max.z, top: _floorBox.max.y });
    return;
  }
  floor.on = false;
}
const _floorBox = new THREE.Box3();
const _floorM = new THREE.Matrix4();
const _floorP = new THREE.Vector3();
const _floorQ = new THREE.Quaternion();
const _floorS = new THREE.Vector3(1, 1, 1);

// a struck object's wobble: squashed along its up and bulging round it, springing back
const JIGGLE_RATE = 28; // rad/s
const JIGGLE_FADE = 0.35; // s to fade by e
const _up = new THREE.Vector3();
const _jig = new THREE.Matrix4();

/** Starts `entry`'s wobble, as hard as a strike of `speed` m/s. */
function jiggle(entry, speed) {
  const amount = entry.material.jiggle * Math.min(0.3, speed * 0.1);
  if (amount > (entry.jiggle?.amount ?? 0) * 0.5) entry.jiggle = { amount, t: 0 };
}

/**
 * The objects, and each frame: the held ones moved (see Holds), wobbling ones
 * wobbled, and any that fell off the disc or floated away taken away or, the
 * first ten, put back above it. `setBodies` updates the list.
 */
export function SandboxBodies({ bodies, setBodies, registry, holds, handlers }) {
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    holds.step(dt);
    filmTime.value += dt; // (the soap films flow on)
    let fallen = null;
    for (const [id, entry] of registry) {
      const b = entry.body.current;
      const y = b?.translation().y;
      if (y < FALLEN_Y || y > FLOWN_Y) (fallen ??= new Set()).add(id);
      // the mesh: as resized (or being resized), and wobbling
      const m = entry.mesh.current;
      if (!m) continue;
      const j = entry.jiggle;
      _jig.identity();
      if (j) {
        j.t += dt;
        const a = j.amount * Math.exp(-j.t / JIGGLE_FADE) * Math.sin(j.t * JIGGLE_RATE);
        if (j.t > JIGGLE_FADE * 5) entry.jiggle = null;
        else {
          // squashed along the world's up, in the object's own axes: the nearest of them
          _up.set(0, 1, 0).applyQuaternion(b ? _dq.copy(b.rotation()).invert() : _dq.identity());
          const ax = Math.abs(_up.x);
          const ay = Math.abs(_up.y);
          const az = Math.abs(_up.z);
          const s = 1 - a;
          const w = 1 + a / 2;
          _jig.makeScale(ax >= ay && ax >= az ? s : w, ay > ax && ay >= az ? s : w, az > ax && az > ay ? s : w);
        }
      }
      m.matrix.multiplyMatrices(entry.preview ?? entry.base, _jig);
      m.matrixWorldNeedsUpdate = true;
    }
    trackFloor(registry);
    if (!fallen) return;
    for (const id of fallen) registry.delete(id); // (not again next frame, before React catches up)
    setBodies((list) => list.flatMap((b) => (!fallen.has(b.id) ? [b] : b.start && floor.on ? [respawned(b)] : []))); // (no platform: nothing to come back onto)
  });
  // (the grains of a liquid or gravel are Fluids.jsx's)
  return bodies.map((def) => !def.fluid && <SandboxBody key={def.id} def={def} registry={registry} handlers={handlers} />);
}

/** Before each step: the air drags on each moving object (½ ρ C A v², against its motion). */
export function AirDrag({ registry }) {
  useBeforePhysicsStep((world) => {
    const dt = world.timestep;
    for (const { body, shape, measure } of registry.values()) {
      const b = body.current;
      if (!b || !b.isDynamic() || b.isSleeping()) continue;
      const v = b.linvel();
      const speed = Math.hypot(v.x, v.y, v.z);
      if (speed < 0.05) continue;
      const area = shape.area * (measure.size / shape.size) ** 2;
      // (never more than stops it)
      const impulse = Math.min(0.5 * AIR_DENSITY * shape.drag * area * speed * speed * dt, b.mass() * speed * 0.9);
      const k = -impulse / speed;
      b.applyImpulse({ x: v.x * k, y: v.y * k, z: v.z * k }, false);
    }
  });
  return null;
}

// soap bubbles
const BREEZE = 0.12; // m/s²: the air's gentle stirring, which carries them about
// what one is next to as it's made (resting on it, or a hair above, settling onto it slowly at its
// slight weight) doesn't burst it, until it's moved clear of it
const BUBBLE_BORN_S = 0.1;
const BUBBLE_BOND_BREAK_M = 0.015; // two bubbles stuck together come apart where pulled this much further apart than they met
const BUBBLE_BOND_PULL = 0.3; // each step, a stretched bond's points pulled back together this much of the way
const BUBBLE_FILM = { pops: true, bubbleSafe: true }; // what a burst bubble's leftovers count as, for a moment
const _breeze = new THREE.Vector3();
const _gap = new THREE.Vector3();

/**
 * The soap bubbles (materials that `pops`: films of points, see Cloth.jsx):
 * before each step a light, slowly changing breeze nudges each one in the air
 * (its own, by its id), and after it, any one whose film touches something it
 * wasn't touching when made bursts, unless that's bubble_safe (wet things,
 * soft fibres, other bubbles: see materials.js). One made resting on something
 * sits there, till it's moved off. Burst, it's gone, its film flung out as a
 * spray of droplets, with a pop (and a buzz in a hand holding it). Two bubbles
 * that touch stick together where they meet, as foam does, and come apart only
 * pulled. `registry`: the objects (what a film touches); `setBodies` updates
 * the list.
 */
export function Bubbles({ registry, setBodies }) {
  const { world } = useRapier();
  const clock = useRef(0);
  const films = useMemo(() => new Map(), []); // a bubble's id -> { age, touched (collider handles), resting }
  const bonds = useMemo(() => new Map(), []); // "handle:handle" (two films' points) -> { b1, b2, rest }
  const burst = useMemo(() => new Map(), []); // a burst bubble's collider handle -> when (s): still a bubble, so what it was stuck to doesn't burst on what's left of it
  useBeforePhysicsStep((w) => {
    clock.current += w.timestep;
    const t = clock.current;
    const dt = w.timestep;
    for (const [id, pour] of pours) {
      const film = films.get(id);
      // (only in the air: not one sitting where it was made, or on something wet, which stays there till something moves it)
      if (!pour.material.pops || film?.touched.size || film?.resting) continue;
      const k = id * 1.618;
      _breeze.set(Math.sin(t * 0.7 + k) + 0.5 * Math.sin(t * 1.9 + k * 2.1), 0.6 * Math.sin(t * 0.5 + k * 0.7), Math.cos(t * 0.8 + k * 1.7) + 0.5 * Math.sin(t * 1.3 + k));
      _breeze.multiplyScalar(BREEZE * dt);
      for (const b of pour.bodies) if (!b.isKinematic()) b.applyImpulse(_v.copy(_breeze).multiplyScalar(b.mass()), false);
    }
    // bubbles stuck together: each pair of points that met held about as far apart as they were, till pulled too far (or one's gone)
    for (const [key, bond] of bonds) {
      if (!world.bodies.contains(bond.b1.handle) || !world.bodies.contains(bond.b2.handle)) {
        bonds.delete(key);
        continue;
      }
      _gap.copy(bond.b2.translation()).sub(bond.b1.translation());
      const d = _gap.length();
      const over = d - bond.rest;
      if (over > BUBBLE_BOND_BREAK_M) bonds.delete(key);
      if (over <= 0 || over > BUBBLE_BOND_BREAK_M) continue;
      _gap.multiplyScalar((0.5 * BUBBLE_BOND_PULL * over) / d / dt);
      for (const [b, sign] of [
        [bond.b1, 1],
        [bond.b2, -1],
      ]) {
        if (b.isKinematic()) continue;
        const v = b.linvel();
        b.setLinvel({ x: v.x + _gap.x * sign, y: v.y + _gap.y * sign, z: v.z + _gap.z * sign }, true);
      }
    }
  });
  useAfterPhysicsStep((w) => {
    // what each collider is: { id, material, body? } (objects, and the points and grains of everything made of them; the disc isn't here, and bursts them)
    const whose = new Map();
    for (const e of registry.values()) {
      const b = e.body.current;
      if (b) for (let i = 0; i < b.numColliders(); i++) whose.set(b.collider(i).handle, { id: e.def.id, material: e.material });
    }
    for (const [id, pour] of pours) for (const g of pour.bodies) for (let i = 0; i < g.numColliders(); i++) whose.set(g.collider(i).handle, { id, material: pour.material, body: g });
    for (const [h, when] of burst) {
      if (clock.current - when > 1) burst.delete(h);
      else if (!whose.has(h)) whose.set(h, { material: BUBBLE_FILM });
    }
    for (const id of films.keys()) if (!pours.has(id)) films.delete(id);
    let popped = null;
    for (const [id, pour] of pours) {
      if (!pour.material.pops) continue;
      // what it's next to (their bounds overlap), and of those what it touches (any part of anything: the disc, objects, grains)
      const near = new Set();
      const touching = new Set();
      let onSomething = false; // (touching something other than bubbles)
      for (const b of pour.bodies) {
        const c = b.collider(0);
        if (!c?.isEnabled()) continue;
        pairsWith(world, c, (other) => {
          const it = whose.get(other.handle);
          if (it?.id === id) return; // (its own film)
          near.add(other.handle);
          pairOf(world, c, other, (manifold) => {
            if (!manifold.numSolverContacts()) return;
            // another bubble: they stick together where they meet (each pair of points once)
            if (it?.material.pops && it.body && id < it.id) {
              const key = `${c.handle}:${other.handle}`;
              if (!bonds.has(key)) bonds.set(key, { b1: b, b2: it.body, rest: _gap.copy(b.translation()).distanceTo(it.body.translation()) });
            }
            // (wet things, soft fibres and bubbles don't burst it)
            if (!it?.material.bubbleSafe) touching.add(other.handle);
            if (!it?.material.pops) onSomething = true;
          });
        });
      }
      if (!films.has(id)) films.set(id, { age: 0, touched: new Set(), resting: false });
      const film = films.get(id);
      film.age += w.timestep;
      if (film.age <= BUBBLE_BORN_S) {
        for (const h of near) film.touched.add(h);
        continue;
      }
      // (what it was made next to no longer counts once it's moved clear of it)
      for (const h of film.touched) if (!near.has(h)) film.touched.delete(h);
      if ([...touching].some((h) => !film.touched.has(h))) (popped ??= new Set()).add(id);
      // (resting on something it doesn't burst on, wet ice say: it stays there, the breeze doesn't slide it off)
      film.resting = onSomething;
    }
    if (!popped) return;
    for (const id of popped) {
      const pour = pours.get(id);
      // (gone at once, for the physics too: till React takes its points away, a bubble stuck to it would touch what's left and burst)
      for (const b of pour.bodies)
        for (let i = 0; i < b.numColliders(); i++) {
          b.collider(i).setEnabled(false);
          burst.set(b.collider(i).handle, clock.current);
        }
      const gone = new Set(pour.bodies);
      for (const [key, bond] of bonds) if (gone.has(bond.b1) || gone.has(bond.b2)) bonds.delete(key);
      const at = pourCentre(id, _v);
      const radius = Math.cbrt((3 * pour.volume) / (4 * Math.PI));
      particles.pop(at, radius);
      pop(at, radius * 2);
      for (const [by, hold] of grainHolds) if (hold.id === id && (by === 'left' || by === 'right')) pulseHand(by, 0.25, 15);
      pours.delete(id); // (not again next step, before React catches up)
      films.delete(id);
    }
    setBodies((list) => list.filter((d) => !popped.has(d.id)));
  });
  return null;
}

// below this speed nothing bounces (it settles instead of hopping forever on
// something bouncy: a block put down on rubber), unless something faster is
// about to hit it
export const BOUNCE_MIN = 0.5; // m/s
const _o = new THREE.Vector3();

/** Before each step: each object's bounce (its colliders' restitution) its material's while it, or something about to hit it, moves fast enough; none while not. */
export function BounceThreshold({ registry }) {
  useBeforePhysicsStep(() => {
    const fast = [];
    for (const e of registry.values()) {
      const b = e.body.current;
      if (!b) continue;
      const v = b.linvel();
      e.speed = Math.hypot(v.x, v.y, v.z);
      if (e.speed >= BOUNCE_MIN) fast.push(e);
    }
    for (const e of registry.values()) {
      const b = e.body.current;
      if (!b || !e.material.restitution) continue;
      _o.copy(b.translation());
      const bouncy =
        e.speed >= BOUNCE_MIN ||
        fast.some((f) => f !== e && _o.distanceTo(f.body.current.translation()) < e.measure.radius + f.measure.radius + f.speed * 0.1);
      const restitution = bouncy ? e.material.restitution : 0;
      for (let i = 0; i < b.numColliders(); i++) {
        const c = b.collider(i);
        if (c.restitution() !== restitution) c.setRestitution(restitution);
      }
    }
  });
  return null;
}

/** The scene's particles (see particles.js). */
export const particles = new ParticleSystem();

/** The particles drawn, and each frame given off by the objects that give them off, and moved on. */
export function Particles({ registry }) {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    scene.add(...particles.objects);
    return () => scene.remove(...particles.objects);
  }, [scene]);
  const size = new THREE.Vector2();
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    for (const e of registry.values()) {
      const b = e.body.current;
      if (!e.material.particles || !b) continue;
      _v.copy(b.translation());
      particles.emit(e.def.id, e.material, _v, e.measure.radius * 0.6, dt, (e.measure.size / CUBE_SIZE) ** 2);
    }
    // the eye's viewport height, for the particles' size on screen
    const eye = gl.xr.isPresenting ? gl.xr.getCamera().cameras[0]?.viewport : null;
    const halfHeight = eye ? eye.w / 2 : gl.getDrawingBufferSize(size).y / 2;
    particles.step(dt, halfHeight);
  });
  return null;
}

const LIGHTS = 4; // glowing objects lighting the scene at once: those nearest the viewer
const _light = new THREE.Vector3();

/** Point lights on the glowing objects (light_cd), the nearest ones to the viewer; always there, dark when unused (so shaders don't change). */
export function GlowLights({ registry }) {
  const lights = useRef([]);
  useFrame(({ camera }) => {
    camera.getWorldPosition(_light);
    const glowing = [...registry.values()]
      .filter((e) => e.material.light > 0 && e.body.current)
      .map((e) => ({ e, d: _v.copy(e.body.current.translation()).distanceToSquared(_light) }))
      .sort((a, b) => a.d - b.d);
    lights.current.forEach((light, i) => {
      if (!light) return;
      const g = glowing[i]?.e;
      light.intensity = g ? g.material.light * (g.measure.size / CUBE_SIZE) ** 2 : 0;
      if (!g) return;
      light.position.copy(g.body.current.translation());
      light.color.set((g.material.look.emissive && g.def?.color) || g.material.look.emissive || g.material.look.color); // (painted: its light that colour)
    });
  });
  return Array.from({ length: LIGHTS }, (_, i) => <pointLight key={i} ref={(l) => (lights.current[i] = l)} intensity={0} distance={0} decay={2} />);
}

// what counts as a strike: the pair's contact impulse jumping by this much
// (as a change of speed, m/s) from the step before; a resting object's
// steady push against the floor doesn't
const IMPACT_DV = 0.12;
const IMPACT_DV_TOUCHING = 0.25; // ...or this much, for a pair touching already (jostling, settling: not a blow; one tipping over is)
const IMPACT_DV_SOFT = 0.5; // ...or this, if how fast they met isn't known either (a soft body's)
const TOUCHING_S = 0.1; // s: a pair seen touching this recently is touching still
const IMPACT_GAP = 0.12; // s: the soonest a pair strikes again (rattling: one knock, not a buzz)
// ...and only as hard as they met: their speed toward each other where they touch, the step before,
// at least this (m/s; more for a pair touching already). A nudge or a rock in place is silent
const IMPACT_SPEED = 0.15;
const IMPACT_SPEED_TOUCHING = 0.4;
// settling: an object slower than this, touching something, has its last bit of motion damped away
// (× e each 1 / SETTLE_RATE s), so it comes to rest (and sleeps) instead of rocking and rattling for ever
const SETTLE_SPEED = 0.08; // m/s
const SETTLE_SPIN = 0.8; // rad/s
const SETTLE_RATE = 6; // per second
const DISC_SIZE = Math.cbrt((DISC.half * 2) ** 2 * DISC.thickness);
const _a = new THREE.Vector3();
const _n = new THREE.Vector3();
const _rel = new THREE.Vector3();
const _va = new THREE.Vector3();
const _vb = new THREE.Vector3();
const _r = new THREE.Vector3();
const _w = new THREE.Vector3();

/** A body's velocity at world point `p`, into `out` (none for the disc). */
function pointVelocity(b, p, out) {
  if (!b) return out.set(0, 0, 0);
  const v = b.linvel();
  const w = b.angvel();
  const c = b.translation();
  _r.set(p.x - c.x, p.y - c.y, p.z - c.z);
  return out.set(v.x, v.y, v.z).add(_w.set(w.x, w.y, w.z).cross(_r));
}

const SLIDE_BUZZ_EVERY = 0.06; // s between the buzzes of something held sliding on another
// clay: how much a strike squashes it, and how far out of shape it can go
const SQUASH_PER_MS = 0.12; // a strike at 1 m/s (beyond the first 0.3) squashes it this much along the blow
const SQUASH_MAX = 0.3; // at most this much a strike
const SQUASH_ASPECT = 5; // no longer than this many times its narrowest
const SQUASH_GAP = 0.15; // s between one object's squashes
const _m3a = new THREE.Matrix3();
const _m3b = new THREE.Matrix3();
const _nl = new THREE.Vector3();

/**
 * Something plastic (clay) struck at `speed` m/s along world `normal`: its
 * resizing squashed along the blow and spread round it (its volume kept).
 * Returns the new 3×3 (column-major), or null if it's squashed out of shape enough.
 */
function squashed(entry, normal, speed) {
  const amount = Math.min(SQUASH_MAX, entry.material.plasticity * Math.max(0, speed - 0.3) * SQUASH_PER_MS);
  if (amount < 0.01) return null;
  const s = 1 - amount;
  const w = 1 / Math.sqrt(s);
  // the blow in its own frame
  _nl.copy(normal).applyQuaternion(_qa.copy(entry.body.current.rotation()).invert()).normalize();
  const g = s - w;
  const n = _nl;
  _m3a.set(w + g * n.x * n.x, g * n.x * n.y, g * n.x * n.z, g * n.y * n.x, w + g * n.y * n.y, g * n.y * n.z, g * n.z * n.x, g * n.z * n.y, w + g * n.z * n.z);
  _m3b.identity();
  if (entry.def.transform) _m3b.fromArray(entry.def.transform);
  const t = _m3a.multiply(_m3b);
  // (how stretched: its longest axis over its shortest, roughly)
  const e = t.elements;
  const len = [0, 3, 6].map((c) => Math.hypot(e[c], e[c + 1], e[c + 2]));
  if (Math.max(...len) / Math.min(...len) > SQUASH_ASPECT) return null;
  return [...e];
}
// glue: a bond where something sticky touches, until it's pulled this far out of place (more, the stickier)
const BOND_BREAK_M = 0.01; // m, and this much more at stickiness 1...
const BOND_STICKY_M = 0.05;
const BOND_BREAK_RAD = 0.35; // ...and turned this far, and this much more
const BOND_STICKY_RAD = 0.6;
const REBOND_S = 0.6; // s before a pair pulled apart can stick again
const MAX_GRAIN_BONDS = 80; // grains (gravel, droplets, cloth and soft bodies' points) one sticky object holds at most

/** How far a bond with stickiness `sticky` (0 to 1) holds: { m, rad }. */
/**
 * `fn`, made safe to call from inside Rapier (contactPairsWith's and contactPair's callbacks): an error
 * thrown through Rapier leaves the world borrowed, and every later call on it fails ("recursive use of
 * an object detected"), freezing the sandbox. Caught here instead, and reported (once each kind).
 */
const reported = new Set();
const safely =
  (fn) =>
  (...args) => {
    try {
      return fn(...args);
    } catch (error) {
      if (reported.has(error?.message)) return;
      reported.add(error?.message);
      console.error('Error in a contact callback (caught, so the physics carries on):', error);
    }
  };
const pairsWith = (world, collider, fn) => world.contactPairsWith(collider, safely(fn));
const pairOf = (world, a, b, fn) => world.contactPair(a, b, safely(fn));

const bondReach = (sticky) => ({ m: BOND_BREAK_M + BOND_STICKY_M * sticky, rad: BOND_BREAK_RAD + BOND_STICKY_RAD * sticky });
const _p1 = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();

/** World point `p` in `body`'s own space. */
function localPoint(body, p) {
  _qa.copy(body.rotation()).invert();
  return _p1.copy(p).sub(body.translation()).applyQuaternion(_qa).clone();
}

/**
 * After each step: what things touching do (see sound.js, particles.js). Each
 * pair in contact: a sudden rise in the impulse between them is a strike,
 * ringing both, throwing up their impact particles and wobbling the wobbly,
 * and buzzing the controller holding either, as hard as it struck; while they
 * touch, sliding hisses (and buzzes softly, held) and a ball rolling rumbles.
 * Something sticky (glue) bonds to what it touches, the disc too, and the
 * grains of gravel and liquids and the points of cloth and soft bodies, with a
 * fixed joint, until pulled far enough out of place (by a hand, say: the
 * stickier, the further), when it lets go.
 * Something plastic (clay) is squashed where it strikes things, and stays so
 * (`onDeform(id, transform)`). Each frame the listener follows the viewer.
 * `disc`: ref to the disc's collider; `holds`: who holds what (see Holds).
 */
export function ContactSounds({ registry, disc, holds, onDeform }) {
  const { world, rapier } = useRapier();
  const pairs = useMemo(() => new Map(), []); // key -> { dv, struck, seen, unbonded }
  const bonds = useMemo(() => new Map(), []); // key -> { joint, b1, b2, a1, a2, turn (b1's rotation relative to b2's), reach, grainOf? }
  const grainBonds = useMemo(() => new Map(), []); // sticky object's id -> how many grains it holds

  /** A fixed joint between `b1` and `b2` where they touch (world `p`), as bond `key`, holding as far as `sticky` says. */
  const bond = (key, b1, b2, p, sticky, ids, grainOf) => {
    const a1 = localPoint(b1, p);
    const a2 = localPoint(b2, p);
    const turn = _qa.copy(b1.rotation()).premultiply(_qb.copy(b2.rotation()).invert()).clone();
    const joint = world.createImpulseJoint(rapier.JointData.fixed(a1, { x: 0, y: 0, z: 0, w: 1 }, a2, turn), b1, b2, true);
    bonds.set(key, { joint, b1, b2, a1, a2, turn, ids, reach: bondReach(sticky), grainOf });
  };
  /**
   * Pair `pair` of sides `a`, `b` (as byHandle's, or a soft body's) pushed
   * apart by `dv` m/s this step, with the force of `mass` behind it, at `_a`
   * along `blow`: a strike, if it's jumped enough since the step before (more
   * if they were touching already: a jostle, not a blow).
   */
  const strikes = (pair, a, b, dv, mass, touching, blow, now, approach) => {
    if (dv - pair.dv <= (!touching ? IMPACT_DV : approach === undefined ? IMPACT_DV_SOFT : IMPACT_DV_TOUCHING) || now - pair.struck <= IMPACT_GAP) return;
    const bounce = (a.material.restitution + b.material.restitution) / 2;
    // how hard: how fast they met (`approach`), or, not known (a soft body's), what the push says
    const speed = approach ?? dv / (1 + bounce);
    if (speed < (touching ? IMPACT_SPEED_TOUCHING : IMPACT_SPEED)) return;
    pair.struck = now;
    impact(a.material, a.size, speed, mass, _a);
    impact(b.material, b.size, speed, mass, _a);
    for (const side of [a, b]) {
      // clay: squashed along the blow
      if (side.entry?.material.plasticity && now - (side.entry.squashedAt ?? 0) > SQUASH_GAP) {
        const t = squashed(side.entry, blow, speed);
        if (t) {
          side.entry.squashedAt = now;
          onDeform?.(side.key, t);
        }
      }
      particles.burst(side.material, _a, speed);
      if (side.entry?.material.jiggle) jiggle(side.entry, speed);
      // held: the hand feels it, harder the harder it struck
      if (side.body) for (const hand of holds.handsOf(side.key)) pulseHand(hand, Math.min(1, 0.2 + speed * 0.3), Math.min(80, 25 + speed * 20));
    }
  };
  // before each step: each moving object's velocities (to tell how fast a pair met: see preVelocity),
  // and those slow and touching something settled (see SETTLE_SPEED)
  const before = useMemo(() => new Map(), []); // body handle -> { v, w, c }
  useBeforePhysicsStep((w) => {
    before.clear();
    const now = performance.now() / 1000;
    const k = Math.exp(-SETTLE_RATE * w.timestep);
    for (const e of registry.values()) {
      const b = e.body.current;
      if (!b || b.isFixed() || b.isSleeping()) continue;
      let v = b.linvel();
      let a = b.angvel();
      if (b.isDynamic() && now - (e.touchedAt ?? -Infinity) < TOUCHING_S && Math.hypot(v.x, v.y, v.z) < SETTLE_SPEED && Math.hypot(a.x, a.y, a.z) < SETTLE_SPIN) {
        v = { x: v.x * k, y: v.y * k, z: v.z * k };
        a = { x: a.x * k, y: a.y * k, z: a.z * k };
        b.setLinvel(v, false);
        b.setAngvel(a, false);
      }
      before.set(b.handle, { v: { x: v.x, y: v.y, z: v.z }, w: { x: a.x, y: a.y, z: a.z }, c: { ...b.translation() } });
    }
  });
  /** Body `b`'s velocity at world point `p` before this step (into `out`): nothing for one still (the disc, a sleeper). */
  const preVelocity = (b, p, out) => {
    const s = b && before.get(b.handle);
    if (!s) return out.set(0, 0, 0);
    _r.set(p.x - s.c.x, p.y - s.c.y, p.z - s.c.z);
    return out.set(s.v.x, s.v.y, s.v.z).add(_w.set(s.w.x, s.w.y, s.w.z).cross(_r));
  };
  const slideBuzz = useRef({}); // hand -> when it may buzz for sliding again
  const gl = useThree((s) => s.gl);
  useAfterPhysicsStep((world) => {
    const dt = world.timestep;
    const now = performance.now() / 1000;
    // bonds pulled out of place let go (and ones whose objects went)
    for (const [key, bond] of bonds) {
      const gone = !world.bodies.contains(bond.b1.handle) || !world.bodies.contains(bond.b2.handle) || !world.impulseJoints.contains(bond.joint.handle);
      if (!gone) {
        _p1.copy(bond.a1).applyQuaternion(_qa.copy(bond.b1.rotation())).add(bond.b1.translation());
        _p2.copy(bond.a2).applyQuaternion(_qb.copy(bond.b2.rotation())).add(bond.b2.translation());
        const twist = _qa.copy(bond.b1.rotation()).premultiply(_qb.copy(bond.b2.rotation()).invert()).angleTo(bond.turn);
        if (_p1.distanceTo(_p2) < bond.reach.m && twist < bond.reach.rad) continue;
        world.removeImpulseJoint(bond.joint, true);
        for (const id of bond.ids) for (const hand of holds.handsOf(id)) pulseHand(hand, 0.5, 40);
      }
      bonds.delete(key);
      if (bond.grainOf) grainBonds.set(bond.grainOf, (grainBonds.get(bond.grainOf) ?? 1) - 1);
      const pair = pairs.get(key);
      if (pair) pair.unbonded = now;
    }
    const byHandle = new Map();
    for (const e of registry.values()) {
      const b = e.body.current;
      if (!b || !e.material.solid) continue;
      // every collider of it (a stellated shape has several)
      const info = { key: e.def.id, entry: e, body: b, material: e.material, size: e.measure.size, shape: e.def.shape };
      for (let i = 0; i < b.numColliders(); i++) {
        const c = b.collider(i);
        byHandle.set(c.handle, { ...info, collider: c });
      }
    }
    // (the disc: every one of its wedges)
    const discBody = disc.current?.parent();
    if (discBody)
      for (let i = 0; i < discBody.numColliders(); i++) {
        const c = discBody.collider(i);
        byHandle.set(c.handle, { key: 0, collider: c, body: null, material: DISC_MATERIAL, size: DISC_SIZE });
      }
    // each pair touching, all its contacts together: a shape of several pieces (a helix, the disc's wedges) lands on
    // several at once, sharing the blow, any one of which may have too little of it to sound
    const met = new Map(); // pair key -> { a, b, impulse (all of it), hit: the contact struck hardest }
    // bonds to make, made once the contacts have been read: making a joint inside contactPairsWith's
    // callbacks changes the world while Rapier is reading it ("recursive use of an object")
    const toBond = [];
    for (const a of byHandle.values()) {
      if (!a.body) continue;
      pairsWith(world, a.collider, (otherCollider) => {
        const b = byHandle.get(otherCollider.handle);
        if (!b) {
          // a grain (gravel, a droplet, a point of cloth or a soft body): something sticky picks it up
          const grain = otherCollider.parent();
          const key = `${a.key}:g${otherCollider.handle}`;
          if (!a.material.sticky || !grain?.isDynamic() || bonds.has(key) || (grainBonds.get(a.key) ?? 0) >= MAX_GRAIN_BONDS) return;
          if (now - (pairs.get(key)?.unbonded ?? -Infinity) <= REBOND_S) return;
          pairOf(world, a.collider, otherCollider, (manifold) => {
            if (!manifold.numSolverContacts() || bonds.has(key)) return;
            const p = manifold.solverContactPoint(0);
            pairs.set(key, { dv: 0, struck: 0, seen: now });
            bonds.set(key, null); // (taken: not bonded twice this step; made below)
            toBond.push([key, a.body, grain, new THREE.Vector3(p.x, p.y, p.z), a.material.sticky, [a.key], a.key]);
            grainBonds.set(a.key, (grainBonds.get(a.key) ?? 0) + 1);
          });
          return;
        }
        if (b.key === a.key || (b.body && b.key < a.key)) return; // (each pair once)
        const key = `${a.key}:${b.key}`;
        pairOf(world, a.collider, b.collider, (manifold) => {
          let impulse = 0;
          for (let i = 0; i < manifold.numContacts(); i++) impulse += manifold.contactImpulse(i);
          const m = met.get(key) ?? { a, b, impulse: 0, hit: null };
          met.set(key, m);
          if (impulse <= 0) return; // (near, not pushing)
          m.impulse += impulse;
          // where they touch: the middle of the contact points
          const points = manifold.numSolverContacts();
          if (points) {
            _a.set(0, 0, 0);
            for (let i = 0; i < points; i++) {
              const p = manifold.solverContactPoint(i);
              _a.x += p.x / points;
              _a.y += p.y / points;
              _a.z += p.z / points;
            }
          } else _a.copy(a.body.translation());
          // how fast they met, along the contact's normal, the step before: the fastest of its points (one tipping
          // over lands on its far edge)
          const blow = manifold.normal();
          _n.set(blow.x, blow.y, blow.z);
          const meeting = (p) => Math.abs(_rel.subVectors(preVelocity(a.body, p, _va), preVelocity(b.body, p, _vb)).dot(_n));
          let approach = points ? 0 : meeting(_a);
          for (let i = 0; i < points; i++) approach = Math.max(approach, meeting(manifold.solverContactPoint(i)));
          const force = impulse * approach;
          if (!m.hit || force > m.hit.force) m.hit = { force, approach, blow, at: _a.clone() };
        });
      });
    }
    // (each caught on its own: one going wrong doesn't silence the others)
    const judge = safely((key, { a, b, impulse, hit }) => {
      const pair = pairs.get(key) ?? { dv: 0, struck: 0 };
      pairs.set(key, pair);
      if (!hit) {
        // (near, not pushing: Rapier reports a pair a step or so before they meet. Not touching yet,
        // or the blow when they do would be taken for a jostle, and too soft a one to sound)
        pair.dv = 0;
        return;
      }
      const touching = now - (pair.seen ?? -Infinity) < TOUCHING_S;
      pair.seen = now;
      const { approach, blow } = hit;
      _a.copy(hit.at);
      // a body held (kinematic) or the disc pushes as if it had no end of mass
      const ma = a.body.isDynamic() ? a.body.mass() : Infinity;
      const mb = b.body?.isDynamic() ? b.body.mass() : Infinity;
      if (ma === Infinity && mb === Infinity) return;
      const mass = 1 / (1 / ma + 1 / mb);
      const dv = impulse / mass;
      // (glued together, they don't strike each other)
      // touching: both settle when slow (see SETTLE_SPEED)
      a.entry.touchedAt = now;
      if (b.entry) b.entry.touchedAt = now;
      if (!(touching && bonds.has(key))) strikes(pair, a, b, dv, mass, touching, blow, now, approach);
      pair.dv = dv;
      // something sticky touching: they bond where they touch
      if ((a.material.sticky || b.material.sticky) && !bonds.has(key) && now - (pair.unbonded ?? -Infinity) > REBOND_S) {
        const b2 = b.body ?? disc.current.parent();
        if (b2) {
          bonds.set(key, null); // (taken: made below)
          toBond.push([key, a.body, b2, _a.clone(), Math.max(a.material.sticky, b.material.sticky), [a.key, b.key].filter(Boolean)]);
        }
      }
      // sliding: how fast the surfaces pass each other where they touch
      _n.set(blow.x, blow.y, blow.z);
      _rel.subVectors(pointVelocity(a.body, _a, _va), pointVelocity(b.body, _a, _vb));
      const slide = _rel.addScaledVector(_n, -_rel.dot(_n)).length();
      const spin = (body, shape) => (shape === 'sphere' && body ? _w.copy(body.angvel()).length() * SPHERE_RADIUS : 0);
      const roll = Math.max(spin(a.body, a.shape), spin(b.body, b.shape));
      scrape(key, a.material, b.material, slide, roll, impulse / dt, _a);
      // held and sliding on something: a soft buzz, stronger the faster
      if (slide > 0.05)
        for (const side of [a, b])
          if (side.body)
            for (const hand of holds.handsOf(side.key))
              if (now >= (slideBuzz.current[hand] ?? 0)) {
                pulseHand(hand, Math.min(0.35, 0.08 + slide * 0.15), 40);
                slideBuzz.current[hand] = now + SLIDE_BUZZ_EVERY;
              }
    });
    for (const [key, m] of met) judge(key, m);
    for (const args of toBond) {
      bonds.delete(args[0]);
      bond(...args);
    }
    // soft bodies and cloth: what their points touch (but each other), as one object, all its points' pushes together
    const points = new Map(); // a point's collider handle -> its object's side
    for (const [id, pour] of pours) {
      if (!isShell(pour.material) || pour.bodies.every((b) => b.isSleeping())) continue;
      const mass = pourMass(id);
      const side = { key: `s${id}`, material: pour.material, size: Math.cbrt(pour.volume ?? mass / pour.material.density), mass };
      for (const b of pour.bodies) points.set(b.collider(0).handle, side);
    }
    const touches = new Map(); // pair key -> { a, b, impulse, at, blow, n }
    for (const [handle, a] of points) {
      const collider = world.getCollider(handle);
      if (collider.parent().isSleeping()) continue;
      pairsWith(world, collider, (other) => {
        const b = byHandle.get(other.handle) ?? points.get(other.handle);
        if (!b || b === a || (b.mass && b.key < a.key)) return; // (two soft bodies: once)
        pairOf(world, collider, other, (manifold) => {
          let impulse = 0;
          for (let i = 0; i < manifold.numContacts(); i++) impulse += manifold.contactImpulse(i);
          if (impulse <= 0 || !manifold.numSolverContacts()) return;
          const key = `${a.key}:${b.key}`;
          const t = touches.get(key) ?? { a, b, impulse: 0, at: new THREE.Vector3(), n: 0, blow: manifold.normal() };
          touches.set(key, t);
          const p = manifold.solverContactPoint(0);
          t.impulse += impulse;
          t.at.x += p.x;
          t.at.y += p.y;
          t.at.z += p.z;
          t.n++;
        });
      });
    }
    for (const [key, { a, b, impulse, at, n, blow }] of touches) {
      const pair = pairs.get(key) ?? { dv: 0, struck: 0 };
      pairs.set(key, pair);
      const touching = now - (pair.seen ?? -Infinity) < TOUCHING_S;
      pair.seen = now;
      const mb = b.mass ?? (b.body?.isDynamic() ? b.body.mass() : Infinity);
      const mass = 1 / (1 / a.mass + 1 / mb);
      const dv = impulse / mass;
      _a.copy(at).divideScalar(n);
      strikes(pair, a, b, dv, mass, touching, blow, now);
      pair.dv = dv;
    }
    // forget pairs long apart
    if (pairs.size > 500) for (const [key, pair] of pairs) if (now - pair.seen > 1) pairs.delete(key);
  });
  useFrame(({ camera }) => {
    const viewer = gl.xr.isPresenting ? gl.xr.getCamera() : camera;
    viewer.updateMatrixWorld();
    setListener(viewer.matrixWorld);
    updateSounds();
  });
  return null;
}

// the labels over held and pointed-at objects: their material's name and their mass
const LABEL_H_M = 0.045; // m: the label's height in the world, at scene scale 1
const LABEL_GAP_M = 0.015; // m between the object's top and the tail's tip
const labelTextures = new Map();
const labelIcons = new Map(); // icon name -> Image (an SVG, drawn once it's loaded)

/** Icon `name` as an image for a canvas (null till it's loaded: the label's drawn again then, see the cache keys). */
function labelIcon(name) {
  if (!name) return null;
  const key = `${ui.text} ${name}`; // (one for each theme's colour)
  if (!labelIcons.has(key)) {
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(iconSvg(name, ui.text))}`;
    labelIcons.set(key, img);
  }
  const img = labelIcons.get(key);
  return img.complete && img.naturalWidth ? img : null;
}

/**
 * A label's canvas: its icons at the left (`icon`: a name, or a list: the model's, then Movable: Off's and
 * Gravity: Off's where they're so), then `text`, in a rounded box `body` px tall
 * with a speech bubble's tail under its middle, `tail` px long, pointing down at the object.
 * `font`: px; `u`: the menus' px (their pad, icon, radius) as canvas px. Returns { texture, aspect, total (canvas px tall) }.
 */
function drawLabel({ text, icon, body, tail, font, weight, u, border, line }) {
  const names = [icon].flat().filter(Boolean);
  const imgs = names.map(labelIcon);
  const key = `${ui.id}|${text}|${names.join(',')}|${imgs.filter(Boolean).length}|${body}|${font}|${u}`;
  if (labelTextures.has(key)) return labelTextures.get(key);
  if (labelTextures.size > 200) {
    for (const t of labelTextures.values()) t.texture.dispose();
    labelTextures.clear();
  }
  const fontCss = `${weight} ${font}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = fontCss;
  const pad = 8 * u; // (--ui-pad-x)
  const iconPx = 20 * u; // (--ui-icon)
  const iconGap = 4 * u; // between one icon and the next
  const icons = names.length ? names.length * iconPx + (names.length - 1) * iconGap + pad : 0;
  const w = Math.ceil(ctx.measureText(text).width + 2 * pad + icons + 2 * line);
  const h = Math.round(body + tail);
  ctx.canvas.width = w;
  ctx.canvas.height = h;
  // the box and its tail, one outline
  const b = line / 2;
  const x0 = b;
  const y0 = b;
  const x1 = w - b;
  const y1 = body - b;
  const r = Math.min(8 * u, (y1 - y0) / 2); // (--ui-radius)
  const tw = tail * 0.9; // the tail's half width where it leaves the box
  const mid = w / 2;
  ctx.beginPath();
  ctx.moveTo(x0 + r, y0);
  ctx.lineTo(x1 - r, y0);
  ctx.arcTo(x1, y0, x1, y0 + r, r);
  ctx.lineTo(x1, y1 - r);
  ctx.arcTo(x1, y1, x1 - r, y1, r);
  ctx.lineTo(mid + tw, y1);
  ctx.lineTo(mid, h - b);
  ctx.lineTo(mid - tw, y1);
  ctx.lineTo(x0 + r, y1);
  ctx.arcTo(x0, y1, x0, y1 - r, r);
  ctx.lineTo(x0, y0 + r);
  ctx.arcTo(x0, y0, x0 + r, y0, r);
  ctx.closePath();
  ctx.fillStyle = ui.label; // (a little firmer than the panels, over the scene)
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = line;
  ctx.lineJoin = 'round';
  ctx.stroke();
  let x = line + pad;
  imgs.forEach((img, i) => img && ctx.drawImage(img, x + i * (iconPx + iconGap), (body - iconPx) / 2, iconPx, iconPx));
  x += icons;
  ctx.font = fontCss;
  ctx.fillStyle = ui.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, body / 2 + font * 0.05);
  const texture = new THREE.CanvasTexture(ctx.canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  const entry = { texture, aspect: w / h, total: h, body };
  labelTextures.set(key, entry);
  return entry;
}

/** A label for XR, drawn big (its height in the world: LABEL_H_M for the box, more for the tail). */
function labelTexture(text, icon) {
  return drawLabel({ text, icon, body: 96, tail: 22, font: 56, weight: 600, u: 3.2, border: ui.ink(0.35), line: 3 });
}

/** A mass as people say it: grams, kilograms or tonnes, to three figures. */
/** A volume (m³) for a label: cm³, litres or m³, three figures. */
export function volumeText(m3) {
  const three = (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
  if (m3 < 0.001) return `${three(m3 * 1e6)} cm³`;
  if (m3 < 1) return `${three(m3 * 1000)} L`;
  return `${three(m3)} m³`;
}

export function massText(kg) {
  const three = (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
  if (kg < 1) return `${three(kg * 1000)} g`;
  if (kg < 1000) return `${three(kg)} kg`;
  return `${three(kg / 1000)} t`;
}

/** Objects that refused a move (Movable: Off): id -> when (performance.now()). Their outline flashes red a moment (Scene.jsx). */
export const lockedFlash = new Map();
export const LOCKED_FLASH_MS = 400;
/** Object `id` (Movable: Off) tried to move: its outline red for LOCKED_FLASH_MS. */
export function flashLocked(id) {
  lockedFlash.set(id, performance.now());
}
/** Whether object `id`'s outline is flashing red now. */
export function isFlashing(id) {
  const at = lockedFlash.get(id);
  if (at == null) return false;
  if (performance.now() - at < LOCKED_FLASH_MS) return true;
  lockedFlash.delete(id);
  return false;
}

/** An object's label, hovered, held or selected alike: its material's name, its mass and its volume (those known). */
export function objectLabelText(name, mass, volume) {
  return [name, mass ? massText(mass) : null, volume ? volumeText(volume) : null].filter(Boolean).join(' · ');
}

const LABELS = 6; // as many as can show at once: held by two grips and a pointer, pointed at by two rays and the mouse
const _at = new THREE.Vector3();

/**
 * Over each object held or pointed at (`pointed`: pointer id -> object id),
 * facing the viewer: its material's name and its mass. A pour or cloth (see
 * grains.js): over where it's held, or its middle, its whole mass. `viewScale()`: how much bigger
 * than life the viewer is (the scene scale's inverse), so labels look the same size.
 */
/**
 * A label drawn as the menus' fields are (14 px text × Text Size `ts`, a field's height, at the screen's
 * pixel ratio: crisp at its size on screen), for the windowed view: { texture, aspect, height (CSS px) }.
 */
function menuLabelTexture(text, ts, icon) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const e = drawLabel({ text, icon, body: Math.round(30 * ts * dpr), tail: Math.round(7 * ts * dpr), font: 14 * ts * dpr, weight: 400, u: ts * dpr, border: ui.border, line: dpr });
  return { ...e, height: e.total / dpr }; // (CSS px, the tail's included)
}

/** A label's icons for object `def`: its model's, then Movable: Off's and Gravity: Off's (the Object menu's) where they're so. */
const iconsOf = (def) => [modelIcon(def?.shape), def?.movable === false ? 'fixed' : null, def?.gravity === false ? 'gravityOff' : null].filter(Boolean);

const LABEL_GAP_PX = 3; // windowed: px between the object's top and its label's tail

export function MaterialLabels({ registry, holds, pointed, viewScale, selected = null, textSize = 1 }) {
  const sprites = useRef([]);
  const materials = useMemo(
    () => Array.from({ length: LABELS }, () => new THREE.SpriteMaterial({ depthTest: false, depthWrite: false, transparent: true, toneMapped: false })),
    [],
  );
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  useFrame(() => {
    // (the viewer: the headset's camera in XR, which the scene's camera doesn't follow)
    const xr = gl.xr.isPresenting;
    const viewer = xr ? gl.xr.getCamera() : camera;
    const ids = [...new Set([...holds.map.keys(), ...[...grainHolds.values()].map((h) => h.id), ...pointed.values(), ...(selected != null ? [selected] : [])])];
    // each: { text, at (where it is), reach (how far its top is above that) }
    const shown = ids.flatMap((id) => {
      const entry = registry.get(id);
      if (entry?.def.platform && id !== selected) return []; // (the platform, under the mouse much of the time: labelled only selected)
      if (entry?.mesh.current) {
        // (being stretched: as it will be, by how much its volume's grown)
        const grown = entry.preview ? Math.abs(_m3a.setFromMatrix4(entry.preview).determinant() / _m3a.setFromMatrix4(entry.base).determinant()) : 1;
        const mass = (entry.body.current?.mass() ?? 0) * grown;
        const volume = entry.measure.volume * grown;
        entry.mesh.current.getWorldPosition(_at);
        const text = objectLabelText(entry.material.name, mass, volume);
        return [{ text, icon: iconsOf(entry.def), at: _at.clone(), reach: entry.measure.radius * Math.cbrt(grown) }];
      }
      const pour = pours.get(id);
      if (!pour?.bodies.length) return [];
      const hold = [...grainHolds.values()].find((h) => h.id === id);
      const mass = pourMass(id);
      // (a cloth's or soft body's: what it was blown with; grains' and liquids': their mass's worth of the material)
      const volume = pour.volume ?? (pour.material.density ? mass / pour.material.density : null);
      return [{ text: objectLabelText(pour.material.name, mass, volume), icon: iconsOf(pour.def), at: hold ? hold.point.clone() : pourCentre(id, new THREE.Vector3()), reach: pour.radius * 4 }];
    });
    const k = viewScale();
    sprites.current.forEach((sprite, i) => {
      if (!sprite) return;
      const label = shown[i];
      sprite.visible = Boolean(label);
      if (!label) return;
      // windowed: the menus' size on screen, a few px above the object's top, however far or big it is;
      // in XR: the world's, the same size on screen however far but never smaller than life size up close
      const { texture, aspect, height, total, body } = xr ? labelTexture(label.text, label.icon) : menuLabelTexture(label.text, textSize, label.icon);
      if (sprite.material.map !== texture || sprite.material.sizeAttenuation !== xr) {
        sprite.material.map = texture;
        sprite.material.sizeAttenuation = xr;
        sprite.material.needsUpdate = true;
      }
      // its foot at the object's top whichever way it's turned (its bounding sphere's), lifted by the gap
      sprite.position.set(label.at.x, label.at.y + label.reach, label.at.z);
      if (xr) {
        const h = ((LABEL_H_M * total) / body) * k * Math.max(1, viewer.getWorldPosition(_v).distanceTo(sprite.position) / (1.2 * k)); // (the box LABEL_H_M tall, the tail below it)
        sprite.center.set(0.5, -LABEL_GAP_M / ((LABEL_H_M * total) / body));
        sprite.scale.set(h * aspect, h, 1);
      } else {
        // (unattenuated, a sprite's scale s is s × P[1][1] × half the view's height in px tall)
        const h = (2 * height) / (camera.projectionMatrix.elements[5] * size.height);
        sprite.center.set(0.5, -LABEL_GAP_PX / height);
        sprite.scale.set(h * aspect, h, 1);
      }
    });
  });
  return materials.map((material, i) => (
    <sprite key={i} ref={(s) => (sprites.current[i] = s)} material={material} visible={false} renderOrder={1000} raycast={() => null} />
  ));
}
