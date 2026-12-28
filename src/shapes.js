import * as THREE from 'three';
import { silhouetteIcon } from './silhouette.js';
import { SMOOTH_DEGREES, smoothNormals } from './smooth.js';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The shapes the Tools make, real size: a 10 cm cube (and a box, the cube hollow and open at the top, its wall 6 mm), a 10 cm ball, a
// cylinder 10 cm across and tall (and a hollow one, a tube with a 6 mm wall), a ring 14 cm across, a helix (a coil of three turns) 9.6 cm across
// and 12 cm tall, a bowl (a hollow
// hemisphere) 14 cm across, and polyhedra 15 cm
// across their points. Each:
//   geometry   flat-shaded (the ball smooth), its UVs in metres (each face
//              mapped from its own plane), so textures keep their real size
//   pieces     convex point sets, its collider (the stellated ones are a core
//              with a pyramid on each face, which is what they are; the ring a
//              loop of short tubes); null where a primitive collider fits better
//   hull       convex pieces (Vector3 arrays) that stand for it once it's been
//              stretched or resized (see transformedPieces)
//   distance   how far a point is outside it
//   half       how high its centre stands when it rests on a surface
//   volume, radius (circumradius, m), size (the cube root of its volume:
//   its sound's size), area and drag (facing the air)
//   icon       an SVG of its visible edges, for the Tools dropdown

export const CUBE_SIZE = 0.1; // m along an edge
export const SPHERE_RADIUS = 0.05; // m
export const CYLINDER = { radius: 0.05, height: 0.1 }; // m
export const TORUS = { radius: 0.05, tube: 0.02 }; // m: the ring's, and its tube's (lying flat)
export const HELIX = { radius: 0.04, tube: 0.008, pitch: 0.035, turns: 3, pieces: 12 }; // m: a coil's radius (to its tube's middle), tube, rise a turn; its turns, and its collider's pieces a turn
export const TUBE = { radius: 0.05, height: 0.1, wall: 0.006, around: 16 }; // m: a hollow cylinder's outside radius, height and wall; its collider's sides round it
export const BOWL = { radius: 0.07, wall: 0.006, bands: 6, around: 12 }; // m: a hollow hemisphere's outside radius and wall; its collider's pieces, bands down from the rim × round it
const POLY_RADIUS = 0.075; // m from the centre to the farthest point
const RING_PIECES = 16; // short tubes round the ring, each convex

const PHI = (1 + Math.sqrt(5)) / 2;
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

/** Every signed permutation of (a, b, c) (with `cyclic`, only the cyclic ones), each point once. */
function permutations([a, b, c], cyclic = false) {
  const orders = cyclic ? [[a, b, c], [c, a, b], [b, c, a]] : [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]];
  const out = new Map();
  for (const o of orders)
    for (const sx of [1, -1])
      for (const sy of [1, -1])
        for (const sz of [1, -1]) {
          const p = v3(o[0] * sx, o[1] * sy, o[2] * sz);
          out.set(p.toArray().map((x) => x.toFixed(6)).join(), p);
        }
  return [...out.values()];
}

const pointsOf = (geometry) => {
  const pos = geometry.getAttribute('position');
  const out = new Map();
  for (let i = 0; i < pos.count; i++) {
    const p = v3(pos.getX(i), pos.getY(i), pos.getZ(i));
    out.set(p.toArray().map((x) => x.toFixed(5)).join(), p);
  }
  return [...out.values()];
};

/** A convex hull's faces: each { n, d, points (the polygon, in order round it) }, coplanar triangles merged. */
function hullFaces(points) {
  const g = new ConvexGeometry(points);
  const pos = g.getAttribute('position');
  const faces = [];
  for (let i = 0; i < pos.count; i += 3) {
    const a = v3(pos.getX(i), pos.getY(i), pos.getZ(i));
    const b = v3(pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1));
    const c = v3(pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    let face = faces.find((f) => f.n.dot(n) > 0.9999);
    if (!face) faces.push((face = { n, d: n.dot(a), points: [] }));
    for (const p of [a, b, c]) if (!face.points.some((q) => q.distanceToSquared(p) < 1e-12)) face.points.push(p);
  }
  g.dispose();
  for (const f of faces) {
    // round the polygon in order, counter-clockwise seen from outside
    const centre = f.points.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(f.points.length);
    const u = new THREE.Vector3().subVectors(f.points[0], centre).normalize();
    const w = new THREE.Vector3().crossVectors(f.n, u);
    f.centre = centre;
    f.points.sort((p, q) => {
      const ap = Math.atan2(p.clone().sub(centre).dot(w), p.clone().sub(centre).dot(u));
      const aq = Math.atan2(q.clone().sub(centre).dot(w), q.clone().sub(centre).dot(u));
      return ap - aq;
    });
  }
  return faces;
}

/**
 * The first stellation of a convex solid: over each face, the planes of the
 * faces around it, carried on past its edges, meet in a point. Returns the
 * pieces: the core, and a pyramid on each face up to that point.
 */
function stellate(points) {
  const faces = hullFaces(points);
  const shares = (f, g) => f.points.filter((p) => g.points.some((q) => q.distanceToSquared(p) < 1e-12)).length >= 2;
  const spikes = faces.map((f) => {
    const g = faces.find((h) => h !== f && shares(f, h));
    const s = (g.d - g.n.dot(f.centre)) / g.n.dot(f.n);
    return [...f.points, f.centre.clone().addScaledVector(f.n, s)];
  });
  return { core: points, spikes };
}

const scaled = (pieces, radius) => {
  const far = Math.max(...pieces.flat().map((p) => p.length()));
  return pieces.map((piece) => piece.map((p) => p.clone().multiplyScalar(radius / far)));
};

/** Box-projected UVs in metres: each triangle mapped from the plane its normal points most along. */
function planarUVs(geometry) {
  const pos = geometry.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(b, a).cross(c.clone().sub(a));
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const p = [a, b, c][k];
      const [s, t] = ax >= ay && ax >= az ? [p.z, p.y] : ay >= az ? [p.x, p.z] : [p.x, p.y];
      uv[(i + k) * 2] = s;
      uv[(i + k) * 2 + 1] = t;
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

/** A closed, outward-facing triangle soup's volume. */
function volumeOf(geometry) {
  const pos = geometry.getAttribute('position');
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let v = 0;
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    v += a.dot(b.clone().cross(c)) / 6;
  }
  return Math.abs(v);
}

/** The stellated solid's surface: each pyramid's sides (their bases are inside it). */
function spikedGeometry(spikes) {
  const tris = [];
  for (const spike of spikes) {
    const apex = spike.at(-1);
    const base = spike.slice(0, -1);
    const centre = base.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(base.length);
    for (let i = 0; i < base.length; i++) {
      const p = base[i];
      const q = base[(i + 1) % base.length];
      // outward: the triangle's normal away from the base's centre
      const n = new THREE.Vector3().subVectors(q, p).cross(new THREE.Vector3().subVectors(apex, p));
      const mid = p.clone().add(q).add(apex).divideScalar(3);
      if (n.dot(mid.sub(centre)) >= 0) tris.push(p, q, apex);
      else tris.push(q, p, apex);
    }
  }
  const g = new THREE.BufferGeometry().setFromPoints(tris);
  g.computeVertexNormals();
  return g;
}

/** The SVG of a shape's visible edges, seen from a little above and to the side, in the icons' style (24 px, 1.5 px strokes). */
function iconOf(geometry) {
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, -0.6, 0, 'XYZ'));
  const pos = geometry.getAttribute('position');
  const edges = new Map(); // key -> { a, b, normals }
  const key = (p) => p.toArray().map((x) => x.toFixed(4)).join();
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < pos.count; i += 3) {
    for (let k = 0; k < 3; k++) p[k].fromBufferAttribute(pos, i + k).applyQuaternion(turn);
    const n = new THREE.Vector3().subVectors(p[1], p[0]).cross(new THREE.Vector3().subVectors(p[2], p[0])).normalize();
    for (let k = 0; k < 3; k++) {
      const a = p[k].clone();
      const b = p[(k + 1) % 3].clone();
      const [ka, kb] = [key(a), key(b)];
      const id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      if (!edges.has(id)) edges.set(id, { a, b, normals: [] });
      edges.get(id).normals.push(n);
    }
  }
  const far = Math.max(...[...edges.values()].flatMap((e) => [Math.hypot(e.a.x, e.a.y), Math.hypot(e.b.x, e.b.y)]));
  const xy = (q) => `${(12 + (q.x / far) * 10).toFixed(2)} ${(12 - (q.y / far) * 10).toFixed(2)}`;
  const lines = [];
  for (const { a, b, normals } of edges.values()) {
    const crease = normals.length < 2 || normals[0].dot(normals[1]) < 0.999; // (not a diagonal across a flat face)
    const seen = normals.some((n) => n.z > 1e-3);
    if (crease && seen) lines.push(`M${xy(a)}L${xy(b)}`);
  }
  return `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="${lines.join('')}" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

function planesOf(points) {
  return hullFaces(points).map(({ n, d }) => ({ n, d }));
}

/** How far `p` is outside convex pieces `planes` (each a list of { n, d }). */
function planesDistance(planes, p) {
  let best = Infinity;
  for (const piece of planes) {
    let d = -Infinity;
    for (const { n, d: k } of piece) d = Math.max(d, n.dot(p) - k);
    best = Math.min(best, d);
  }
  return best;
}

/** A shape from convex `pieces` (the first piece's hull is the whole, unless `geometry` is given). */
function polyhedron(id, label, pieces, geometry = new ConvexGeometry(pieces[0])) {
  planarUVs(geometry);
  const volume = pieces.length > 1 ? pieces.reduce((v, piece) => v + volumeOf(new ConvexGeometry(piece)), 0) : volumeOf(geometry);
  const radius = Math.max(...pieces.flat().map((p) => p.length()));
  const size = Math.cbrt(volume);
  const planes = pieces.map(planesOf);
  return {
    id,
    label,
    geometry,
    planar: true, // flat faces, UVs projected per face (so a resized copy can be re-projected: metreUVs)
    pieces: pieces.map((piece) => new Float32Array(piece.flatMap((p) => p.toArray()))),
    hull: pieces,
    distance: (p) => planesDistance(planes, p),
    half: -Math.min(...pieces.flat().map((p) => p.y)),
    volume,
    radius,
    size,
    area: Math.PI * ((3 * volume) / (4 * Math.PI)) ** (2 / 3),
    drag: 0.8,
    icon: iconOf(geometry),
  };
}

function stellated(id, label, points) {
  const { core, spikes } = stellate(points);
  const [coreScaled, ...spikesScaled] = scaled([core, ...spikes], POLY_RADIUS);
  return polyhedron(id, label, [coreScaled, ...spikesScaled], spikedGeometry(spikesScaled));
}

const convex = (id, label, points) => polyhedron(id, label, scaled([points], POLY_RADIUS));

function sphere() {
  const geometry = new THREE.SphereGeometry(SPHERE_RADIUS, 48, 24);
  // its UVs in metres: once round the equator, pole to pole
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * Math.PI * SPHERE_RADIUS, uv.getY(i) * Math.PI * SPHERE_RADIUS);
  const volume = (4 / 3) * Math.PI * SPHERE_RADIUS ** 3;
  return {
    id: 'sphere',
    label: 'Sphere',
    geometry,
    pieces: null,
    hull: [pointsOf(new THREE.IcosahedronGeometry(SPHERE_RADIUS, 3))],
    distance: (p) => p.length() - SPHERE_RADIUS,
    half: SPHERE_RADIUS,
    volume,
    radius: SPHERE_RADIUS,
    size: Math.cbrt(volume),
    area: Math.PI * SPHERE_RADIUS ** 2,
    drag: 0.47,
  };
}

function cube() {
  const h = CUBE_SIZE / 2;
  const shape = polyhedron('cube', 'Cube', [permutations([h, h, h])]);
  return { ...shape, pieces: null, area: CUBE_SIZE ** 2, drag: 1.05, icon: undefined };
}

/** A right prism on a regular `sides`-gon, standing on it, every edge PRISM_EDGE long (round the ends and up the sides). */
function prism(id, label, sides) {
  const r = PRISM_EDGE / (2 * Math.sin(Math.PI / sides)); // (the end's corners this far from its middle)
  const end = (y) => Array.from({ length: sides }, (_, i) => v3(r * Math.cos((i / sides) * Math.PI * 2 + Math.PI / 2), y, r * Math.sin((i / sides) * Math.PI * 2 + Math.PI / 2)));
  return polyhedron(id, label, [[...end(-PRISM_EDGE / 2), ...end(PRISM_EDGE / 2)]]);
}
const PRISM_EDGE = 0.1; // m

// drawn to match the icons (24 px, 1.5 px strokes), as smooth shapes have no edges to draw
const svg = (d) =>
  `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="${d}" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function cylinder() {
  const { radius: r, height: h } = CYLINDER;
  const geometry = new THREE.CylinderGeometry(r, r, h, 48);
  // UVs in metres: round the side and up it; across the ends
  const uv = geometry.getAttribute('uv');
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(normal.getY(i)) < 0.5) uv.setXY(i, uv.getX(i) * 2 * Math.PI * r, uv.getY(i) * h);
    else uv.setXY(i, (uv.getX(i) - 0.5) * 2 * r, (uv.getY(i) - 0.5) * 2 * r);
  }
  const ring = (y) => Array.from({ length: 24 }, (_, i) => v3(r * Math.cos((i / 24) * Math.PI * 2), y, r * Math.sin((i / 24) * Math.PI * 2)));
  const volume = Math.PI * r * r * h;
  return {
    id: 'cylinder',
    label: 'Cylinder',
    geometry,
    pieces: null,
    hull: [[...ring(-h / 2), ...ring(h / 2)]],
    distance: (p) => {
      const dr = Math.hypot(p.x, p.z) - r;
      const dy = Math.abs(p.y) - h / 2;
      return Math.hypot(Math.max(dr, 0), Math.max(dy, 0)) + Math.min(Math.max(dr, dy), 0);
    },
    half: h / 2,
    volume,
    radius: Math.hypot(r, h / 2),
    size: Math.cbrt(volume),
    area: 2 * r * h,
    drag: 0.9,
    icon: svg('M5 6.5c0 1.5 3.1 2.75 7 2.75s7-1.25 7-2.75S15.9 3.75 12 3.75 5 5 5 6.5ZM5 6.5v11c0 1.5 3.1 2.75 7 2.75s7-1.25 7-2.75v-11'),
  };
}

function torus() {
  const { radius: R, tube: t } = TORUS;
  const geometry = new THREE.TorusGeometry(R, t, 24, 64).rotateX(Math.PI / 2); // (lying flat)
  // UVs in metres: round the ring, and round the tube
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * Math.PI * R, uv.getY(i) * 2 * Math.PI * t);
  // the collider: short tubes round the ring, each the hull of the tube's circles at its two ends
  const circle = (a) =>
    Array.from({ length: 12 }, (_, i) => {
      const b = (i / 12) * Math.PI * 2;
      const out = R + t * Math.cos(b);
      return v3(out * Math.cos(a), t * Math.sin(b), out * Math.sin(a));
    });
  const pieces = Array.from({ length: RING_PIECES }, (_, i) => [
    ...circle((i / RING_PIECES) * Math.PI * 2),
    ...circle(((i + 1) / RING_PIECES) * Math.PI * 2),
  ]);
  const volume = 2 * Math.PI * Math.PI * R * t * t;
  return {
    id: 'torus',
    label: 'Torus',
    geometry,
    pieces: pieces.map((piece) => new Float32Array(piece.flatMap((p) => p.toArray()))),
    hull: pieces,
    distance: (p) => Math.hypot(Math.hypot(p.x, p.z) - R, p.y) - t,
    half: t,
    volume,
    radius: R + t,
    size: Math.cbrt(volume),
    area: Math.PI * (R + t) ** 2 * 0.6,
    drag: 1,
    icon: svg('M2.75 12c0 2.9 4.15 5.25 9.25 5.25s9.25-2.35 9.25-5.25S17.1 6.75 12 6.75 2.75 9.1 2.75 12ZM8 11.6c1.9 1.55 6.1 1.55 8 0M9 12.55c1.6-1.05 4.4-1.05 6 0'),
  };
}

/**
 * A helix: a round tube coiled HELIX.turns times about the upright, rising HELIX.pitch a turn, its ends rounded.
 * Centred on its box. Collides as short tubes along it, each the hull of the tube's circles at its two ends.
 */
function helix() {
  const { radius: R, tube: t, pitch, turns, pieces: perTurn } = HELIX;
  const h = pitch * turns; // (from its tube's middle at the bottom to the top)
  const at = (u) => {
    const a = u * turns * Math.PI * 2;
    return v3(R * Math.cos(a), (u - 0.5) * h, R * Math.sin(a));
  };
  const curve = new (class extends THREE.Curve {
    getPoint(u, out = new THREE.Vector3()) {
      return out.copy(at(u));
    }
  })();
  const length = turns * Math.hypot(2 * Math.PI * R, pitch);
  const tube = new THREE.TubeGeometry(curve, 48 * turns, t, 16, false);
  const cap = (u) => new THREE.SphereGeometry(t, 16, 8).translate(...at(u).toArray()); // (its ends rounded)
  const geometry = mergeGeometries([tube, cap(0), cap(1)]);
  // UVs in metres: along it, and round the tube
  const uv = geometry.getAttribute('uv');
  const tubeCount = tube.getAttribute('uv').count;
  for (let i = 0; i < tubeCount; i++) uv.setXY(i, uv.getX(i) * length, uv.getY(i) * 2 * Math.PI * t);
  // the collider: the tube's circles (8 round) at each piece's ends, square to the coil there
  const circle = (u) => {
    const c = at(u);
    const along = curve.getTangent(u).normalize();
    const out = v3(c.x, 0, c.z).normalize();
    const side = new THREE.Vector3().crossVectors(along, out).normalize();
    return Array.from({ length: 8 }, (_, i) => {
      const b = (i / 8) * Math.PI * 2;
      return c.clone().addScaledVector(out, t * Math.cos(b)).addScaledVector(side, t * Math.sin(b));
    });
  };
  const n = perTurn * turns;
  const hull = Array.from({ length: n }, (_, i) => [...circle(i / n), ...circle((i + 1) / n)]);
  const volume = Math.PI * t * t * length + (4 / 3) * Math.PI * t ** 3;
  return {
    id: 'helix',
    label: 'Helix',
    geometry,
    pieces: hull.map((piece) => new Float32Array(piece.flatMap((p) => p.toArray()))),
    hull,
    distance: (p) => {
      // from the nearest of the coil's points level with it round each turn (and its ends), less the tube
      const a = Math.atan2(p.z, p.x);
      let best = Infinity;
      for (let k = -1; k <= turns; k++) {
        const u = THREE.MathUtils.clamp((a / (Math.PI * 2) + k) / turns, 0, 1);
        best = Math.min(best, at(u).distanceTo(p));
      }
      return best - t;
    },
    half: h / 2 + t,
    volume,
    radius: Math.hypot(R + t, h / 2 + t),
    size: Math.cbrt(volume),
    area: 2 * (R + t) * (h + 2 * t) * 0.5,
    drag: 1,
    icon: svg('M6 4.25c0-1 12-1 12 .5S6 7.25 6 8.75s12 1 12 2.5-12 2-12 3.5 12 1 12 2.5-12 2-12 3.5M6 4.25c0 .75 2 1.25 4 1.4M18 8.75c0 .6-1.6 1-3.5 1.2M6 12.75c0 .6 1.6 1 3.5 1.2M18 16.75c0 .6-1.6 1-3.5 1.2'),
  };
}

/**
 * A hollow cylinder, a tube open at both ends: TUBE's size, its wall TUBE.wall thick, flat rims. It collides
 * as its surface's triangles (as the bowl: Rapier's hulls this thin let things sink through).
 */
function hollowTube() {
  const { radius: R, height: h, wall: t, around } = TUBE;
  const r = R - t;
  const y0 = -h / 2;
  const y1 = h / 2;
  // four lathes (each its own normals, so the rims' corners stay sharp), the profile round so they face out
  const profiles = [
    [[R, y0], [R, y1], h], // outside, up
    [[R, y1], [r, y1], t], // the top rim, inward
    [[r, y1], [r, y0], h], // inside, down
    [[r, y0], [R, y0], t], // the bottom rim, outward
  ];
  const lathe = ([a, b, along], n, uvs) => {
    const g = new THREE.LatheGeometry([new THREE.Vector2(...a), new THREE.Vector2(...b)], n);
    if (!uvs) return g.deleteAttribute('uv').deleteAttribute('normal');
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * Math.PI * R, uv.getY(i) * along); // (in metres)
    return g;
  };
  const geometry = mergeGeometries(profiles.map((p) => lathe(p, 48, true)));
  const surface = mergeGeometries(profiles.map((p) => lathe(p, around, false)));
  const at = (d, a, y) => v3(d * Math.cos(a), y, d * Math.sin(a));
  const pieces = Array.from({ length: around }, (_, j) => {
    const a0 = (2 * Math.PI * j) / around;
    const a1 = (2 * Math.PI * (j + 1)) / around;
    const am = (a0 + a1) / 2;
    return [...[R, r].flatMap((d) => [at(d, a0, y0), at(d, a1, y0), at(d, a0, y1), at(d, a1, y1)]), at(R, am, y0), at(R, am, y1)];
  });
  const volume = Math.PI * (R * R - r * r) * h;
  const sq = R * R + r * r;
  return {
    id: 'hollowCylinder',
    label: 'Hollow Cylinder',
    geometry,
    surface,
    trimesh: trimeshOf(surface),
    // its mass spread (per kg): centred, the inertia about its middle
    spread: { centre: [0, 0, 0], inertia: [(3 * sq + h * h) / 12, sq / 2, (3 * sq + h * h) / 12] },
    pieces: pieces.map((piece) => new Float32Array(piece.flatMap((p) => p.toArray()))),
    hull: pieces,
    distance: (p) => {
      const dr = Math.abs(Math.hypot(p.x, p.z) - (r + t / 2)) - t / 2;
      const dy = Math.abs(p.y) - h / 2;
      return Math.hypot(Math.max(dr, 0), Math.max(dy, 0)) + Math.min(Math.max(dr, dy), 0);
    },
    half: h / 2,
    volume,
    radius: Math.hypot(R, h / 2),
    size: Math.cbrt(volume),
    area: 2 * R * h,
    drag: 0.9,
    icon: svg('M5 6.5c0 1.5 3.1 2.75 7 2.75s7-1.25 7-2.75S15.9 3.75 12 3.75 5 5 5 6.5ZM8 6.5c0 .7 1.8 1.25 4 1.25s4-.55 4-1.25-1.8-1.25-4-1.25-4 .55-4 1.25ZM5 6.5v11c0 1.5 3.1 2.75 7 2.75s7-1.25 7-2.75v-11'),
  };
}

/**
 * A hollow hemisphere, a bowl: open at the top, its wall BOWL.wall thick, a flat rim. Centred on its
 * box (the rim R/2 above the centre, the bottom R/2 below). Collides as pieces of its wall (bands down
 * from the rim, cut round it), each convex.
 */
function bowl() {
  const { radius: R, wall: t, bands, around } = BOWL;
  const r = R - t;
  const lift = R / 2; // (the rim's height over the centre)
  const arc = (radius, from, to, n) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const a = from + ((to - from) * i) / n; // down from the rim
      return new THREE.Vector2(Math.max(radius * Math.cos(a), 1e-6), lift - radius * Math.sin(a));
    });
  // three lathes (each its own normals, so the rim's corners stay sharp), their profiles drawn so they face out
  const lathe = (points, along) => {
    const g = new THREE.LatheGeometry(points, 48);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * Math.PI * R, uv.getY(i) * along); // (in metres)
    return g;
  };
  const geometry = mergeGeometries([
    lathe(arc(R, Math.PI / 2, 0, 24), (Math.PI / 2) * R), // outside: bottom up to the rim
    lathe([new THREE.Vector2(R, lift), new THREE.Vector2(r, lift)], t), // the rim, inward
    lathe(arc(r, 0, Math.PI / 2, 24), (Math.PI / 2) * r), // inside: rim down to the bottom
  ]);
  const surface = mergeGeometries(
    [
      new THREE.LatheGeometry(arc(R, Math.PI / 2, 0, 4), 12),
      new THREE.LatheGeometry([new THREE.Vector2(R, lift), new THREE.Vector2(r, lift)], 12),
      new THREE.LatheGeometry(arc(r, 0, Math.PI / 2, 4), 12),
    ].map((g) => g.deleteAttribute('uv').deleteAttribute('normal')),
  );
  const at = (radius, a, b) => v3(radius * Math.cos(a) * Math.cos(b), lift - radius * Math.sin(a), radius * Math.cos(a) * Math.sin(b));
  const pieces = [];
  for (let i = 0; i < bands; i++)
    for (let j = 0; j < around; j++) {
      const a0 = ((Math.PI / 2) * i) / bands;
      const a1 = ((Math.PI / 2) * (i + 1)) / bands;
      const b0 = (2 * Math.PI * j) / around;
      const b1 = (2 * Math.PI * (j + 1)) / around;
      const am = (a0 + a1) / 2;
      const bm = (b0 + b1) / 2;
      // its corners, inside and out, and the outside's middle (so the bulge isn't cut flat)
      pieces.push([...[R, r].flatMap((d) => [at(d, a0, b0), at(d, a0, b1), at(d, a1, b0), at(d, a1, b1)]), at(R, am, bm), at(R, am, b0), at(R, am, b1), at(R, a0, bm), at(R, a1, bm)]);
    }
  const volume = (2 / 3) * Math.PI * (R ** 3 - r ** 3);
  // its mass spread (per kg): the centre of mass below the rim's middle, and the inertia about it
  const below = (3 / 8) * (R ** 4 - r ** 4) / (R ** 3 - r ** 3);
  const k = 0.4 * (R ** 5 - r ** 5) / (R ** 3 - r ** 3); // (about the rim's middle, any axis)
  return {
    id: 'hollowHemisphere',
    label: 'Hollow Hemisphere',
    geometry,
    surface,
    // it collides as its surface's triangles (`trimesh`, its mass given as `spread`), not as the hull pieces:
    // Rapier's hulls this thin let what rests on them sink through (water fell out through the bottom)
    trimesh: trimeshOf(surface),
    spread: { centre: [0, lift - below, 0], inertia: [k - below ** 2, k, k - below ** 2] },
    pieces: pieces.map((piece) => new Float32Array(piece.flatMap((p) => p.toArray()))),
    hull: pieces,
    distance: (p) => {
      const y = p.y - lift;
      if (y <= 0) return Math.abs(Math.hypot(p.x, y, p.z) - (r + t / 2)) - t / 2; // the wall
      const out = Math.hypot(p.x, p.z);
      return Math.hypot(Math.max(r - out, 0, out - R), y); // above: from the rim
    },
    half: R / 2,
    volume,
    radius: Math.hypot(R, lift),
    size: Math.cbrt(volume),
    area: Math.PI * R * R * 0.75,
    drag: 1.1,
    icon: svg('M3.75 10c0 1.24 3.7 2.25 8.25 2.25s8.25-1.01 8.25-2.25S16.55 7.75 12 7.75 3.75 8.76 3.75 10ZM3.75 10c0 4.56 3.7 8.25 8.25 8.25s8.25-3.69 8.25-8.25'),
  };
}

/**
 * A box: the cube hollow, its top side open, its walls and bottom TUBE.wall thick (as the hollow cylinder's).
 * It collides as its surface's triangles (as the bowl: Rapier's hulls this thin let things sink through).
 */
function box() {
  const a = CUBE_SIZE;
  const t = TUBE.wall;
  const o = a / 2; // the outside's half width, and height
  const i = o - t; // the inside's half width
  const f = -o + t; // the inside's floor
  const ring = (d, y) => [v3(-d, y, d), v3(d, y, d), v3(d, y, -d), v3(-d, y, -d)]; // counter-clockwise from above
  const [low, high, rim, floor] = [ring(o, -o), ring(o, o), ring(i, o), ring(i, f)];
  const quads = [[low[3], low[2], low[1], low[0]], floor]; // the bottom, outside and inside
  for (let k = 0; k < 4; k++) {
    const n = (k + 1) % 4;
    quads.push([low[k], low[n], high[n], high[k]]); // a side, outside
    quads.push([floor[n], floor[k], rim[k], rim[n]]); // ...and inside
    quads.push([high[k], high[n], rim[n], rim[k]]); // its rim
  }
  const geometry = new THREE.BufferGeometry().setFromPoints(quads.flatMap(([p, q, r, s]) => [p, q, r, p, r, s]));
  const surface = mergeVertices(geometry.clone());
  geometry.computeVertexNormals();
  planarUVs(geometry);
  const block = (x0, x1, y0, y1, z0, z1) => [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z) => v3(x, y, z))));
  const pieces = [
    block(-o, o, -o, f, -o, o), // the bottom
    block(-o, -i, f, o, -o, o),
    block(i, o, f, o, -o, o),
    block(-i, i, f, o, -o, -i),
    block(-i, i, f, o, i, o),
  ];
  const w = 2 * i;
  const h = a - t;
  const hollow = w * w * h; // (its middle t / 2 up)
  const volume = a ** 3 - hollow;
  // its mass spread (per kg): the cube's less the hollow's; the centre of mass below the middle, and the inertia about it
  const y = (-hollow * t) / 2 / volume;
  const across = ((a ** 3 * a * a) / 6 - hollow * ((w * w + h * h) / 12 + (t / 2) ** 2)) / volume - y * y;
  const upright = ((a ** 3 * a * a) / 6 - (hollow * w * w) / 6) / volume;
  const planes = pieces.map(planesOf);
  return {
    id: 'box',
    label: 'Box',
    geometry,
    planar: true,
    surface,
    trimesh: trimeshOf(surface),
    spread: { centre: [0, y, 0], inertia: [across, upright, across] },
    pieces: pieces.map((piece) => new Float32Array(piece.flatMap((p) => p.toArray()))),
    hull: pieces,
    distance: (p) => planesDistance(planes, p),
    half: o,
    volume,
    radius: Math.hypot(o, o, o),
    size: Math.cbrt(volume),
    area: a * a,
    drag: 1.05,
    icon: svg('M3.75 7.25 12 2.75l8.25 4.5v9.5L12 21.25l-8.25-4.5v-9.5L12 11.75l8.25-4.5M12 11.75v9.5M7.75 7.25 12 4.95l4.25 2.3L12 9.55l-4.25-2.3ZM12 4.95v4.6'),
  };
}

export const SHAPES = Object.fromEntries(
  [
    cube(),
    box(),
    prism('triangularPrism', 'Triangular Prism', 3),
    prism('pentagonalPrism', 'Pentagonal Prism', 5),
    prism('hexagonalPrism', 'Hexagonal Prism', 6),
    sphere(),
    cylinder(),
    torus(),
    helix(),
    hollowTube(),
    bowl(),
    convex('tetrahedron', 'Tetrahedron', pointsOf(new THREE.TetrahedronGeometry(1))),
    convex('octahedron', 'Octahedron', pointsOf(new THREE.OctahedronGeometry(1))),
    convex('icosahedron', 'Icosahedron', pointsOf(new THREE.IcosahedronGeometry(1))),
    convex('dodecahedron', 'Dodecahedron', pointsOf(new THREE.DodecahedronGeometry(1))),
    stellated('stellatedDodecahedron', 'Stellated Dodecahedron', pointsOf(new THREE.DodecahedronGeometry(1))),
    stellated('stellatedIcosahedron', 'Stellated Icosahedron', pointsOf(new THREE.IcosahedronGeometry(1))),
    convex('rhombicDodecahedron', 'Rhombic Dodecahedron', [...permutations([1, 1, 1]), ...permutations([2, 0, 0])]),
    convex('truncatedOctahedron', 'Truncated Octahedron', permutations([0, 1, 2])),
    convex('rhombicTriacontahedron', 'Rhombic Triacontahedron', [
      ...permutations([0, 1, PHI], true),
      ...permutations([1, 1, 1]),
      ...permutations([0, PHI, 1 / PHI], true),
    ]),
  ].map((s) => [s.id, s]),
);

export const shapeOf = (id) => SHAPES[id] ?? SHAPES.cube;

/**
 * A flat-faced shape's geometry for an object resized by `matrix` (a Matrix4), its UVs projected again
 * from the resized faces, so its texture keeps its size in metres rather than stretching with the
 * object (the platform: a 10 cm cube made 2 m wide). Null for shapes whose UVs aren't projected.
 */
export function metreUVs(shape, matrix) {
  if (!shape.planar) return null;
  const sized = shape.geometry.clone().applyMatrix4(matrix);
  planarUVs(sized);
  const geometry = shape.geometry.clone();
  geometry.setAttribute('uv', sized.getAttribute('uv'));
  sized.dispose();
  return geometry;
}

/** `transform`'s scale if it only scales (the same every way, not turned), else null. */
export function uniformScale(transform) {
  const [a, b, c, d, e, f, g, h, i] = transform;
  const off = Math.max(Math.abs(b), Math.abs(c), Math.abs(d), Math.abs(f), Math.abs(g), Math.abs(h));
  return a > 0 && off < 1e-6 && Math.abs(e - a) < 1e-6 && Math.abs(i - a) < 1e-6 ? a : null;
}

/** How far `p` (in the shape's own space) is outside shape `id` (0 or less: inside it). */
export function distanceOutside(id, p) {
  return shapeOf(id).distance(p);
}

/**
 * A shape stretched or resized: `transform`, a 3×3 matrix (column-major, 9
 * numbers) on its own space. Returns its collider's convex pieces, each a
 * Float32Array of points, and how it measures up: { pieces, volume, radius, size, half, scale }
 * (`scale`: how much bigger on average, the cube root of how much more volume).
 */
const transformed = new Map();
/** `geometry` as a trimesh collider's arrays: { vertices, indices }. */
function trimeshOf(geometry) {
  const vertices = new Float32Array(geometry.getAttribute('position').array);
  const indices = geometry.index ? new Uint32Array(geometry.index.array) : Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i);
  return { vertices, indices };
}

const _tv = new THREE.Vector3();
export function transformedShape(id, transform) {
  const key = `${id}:${transform.map((x) => x.toFixed(4)).join()}`;
  if (transformed.has(key)) return transformed.get(key);
  const shape = shapeOf(id);
  const m = new THREE.Matrix3().fromArray(transform);
  const det = Math.abs(m.determinant());
  const pieces = shape.hull.map((piece) => piece.map((p) => p.clone().applyMatrix3(m)));
  const all = pieces.flat();
  const result = {
    pieces: pieces.map((piece) => new Float32Array(piece.flatMap((p) => p.toArray()))),
    volume: shape.volume * det,
    radius: Math.max(...all.map((p) => p.length())),
    size: shape.size * Math.cbrt(det),
    half: -Math.min(...all.map((p) => p.y)),
    scale: Math.cbrt(det),
  };
  if (shape.trimesh) {
    // (its triangles moved the same way; its mass spread too, the inertia roughly, by the overall scale)
    const vertices = shape.trimesh.vertices.slice();
    for (let i = 0; i < vertices.length; i += 3) _tv.fromArray(vertices, i).applyMatrix3(m).toArray(vertices, i);
    result.trimesh = { vertices, indices: shape.trimesh.indices };
    const s2 = Math.cbrt(det) ** 2;
    result.spread = { centre: _tv.fromArray(shape.spread.centre).applyMatrix3(m).toArray(), inertia: shape.spread.inertia.map((i) => i * s2) };
  }
  if (transformed.size > 500) transformed.clear();
  transformed.set(key, result);
  return result;
}

// a shape's wireframe, for showing where it would go: its edges, by the angle between their two faces.
// Those that aren't shaded smooth (the faces' normals more than SMOOTH_DEGREES apart) show on its near side,
// where a face of theirs looks toward the eye (not behind it); open borders always; the rest only on its
// outline, where one face looks toward the eye and the other away (see wireAt)
const CREASE = THREE.MathUtils.degToRad(SMOOTH_DEGREES); // between the normals
const SHARP_EDGE = THREE.MathUtils.degToRad(59); // ...where the shading runs on across it all the same (a ball's, a tube's, a shape pressed from a soft body), and for the collision mesh
const wires = new Map();
/**
 * Shape `id`'s edges, in its own metres: { sharp, soft }, Float32Arrays of 12 a segment (its ends,
 * then its two faces' normals; a sharp edge without two faces, a border, has both normals 0).
 */
export function edgesOf(id) {
  if (!wires.has(id)) wires.set(id, edgesOfGeometry(shapeOf(id).geometry));
  return wires.get(id);
}

const colliderWires = new Map();
/** Shape `id`'s collider's edges (each convex piece's, as edgesOf's), in its own metres: Show Collision Mesh's. */
export function colliderEdgesOf(id) {
  if (colliderWires.has(id)) return colliderWires.get(id);
  const shape = shapeOf(id);
  if (shape.trimesh) {
    // (one that collides as its triangles: their edges)
    const e = edgesOfGeometry(shape.surface, SHARP_EDGE);
    colliderWires.set(id, e);
    return e;
  }
  const parts = shape.hull.map((piece) => {
    const g = new ConvexGeometry(piece);
    const e = edgesOfGeometry(g, SHARP_EDGE);
    g.dispose();
    return e;
  });
  const join = (key) => {
    const out = new Float32Array(parts.reduce((n, e) => n + e[key].length, 0));
    let at = 0;
    for (const e of parts) {
      out.set(e[key], at);
      at += e[key].length;
    }
    return out;
  };
  const result = { sharp: join('sharp'), soft: join('soft') };
  colliderWires.set(id, result);
  return result;
}

/** `source`'s edges, as edgesOf's; sharp: its faces' normals more than `crease` apart (SHARP_EDGE, where it's shaded smooth across). */
function edgesOfGeometry(source, crease = CREASE) {
  const shading = source.getAttribute('normal');
  const positions = source.getAttribute('position');
  const index = source.index;
  const count = index ? index.count : positions.count;
  // the corners, welded where they meet (a sphere's seam, a cube's faces), so each edge has both its faces
  const weld = new Map();
  const corner = [];
  const points = [];
  for (let i = 0; i < positions.count; i++) {
    const key = `${Math.round(positions.getX(i) * 1e5)},${Math.round(positions.getY(i) * 1e5)},${Math.round(positions.getZ(i) * 1e5)}`;
    if (!weld.has(key)) {
      weld.set(key, points.length);
      points.push(new THREE.Vector3().fromBufferAttribute(positions, i));
    }
    corner.push(weld.get(key));
  }
  const edges = new Map(); // a × how many points + b (a < b) -> [normal, …], and `at`: the first face's corners there (a's, b's), `run`: whether the second's are shaded the same
  const same = (i, j) => i === j || shading.getX(i) * shading.getX(j) + shading.getY(i) * shading.getY(j) + shading.getZ(i) * shading.getZ(j) > 0.999;
  const _ab = new THREE.Vector3();
  const _ac = new THREE.Vector3();
  for (let t = 0; t + 2 < count; t += 3) {
    const [i, j, k] = [0, 1, 2].map((q) => (index ? index.getX(t + q) : t + q));
    const [a, b, c] = [corner[i], corner[j], corner[k]];
    if (a === b || b === c || a === c) continue;
    const n = _ab.subVectors(points[b], points[a]).cross(_ac.subVectors(points[c], points[a])).clone();
    if (n.lengthSq() < 1e-22) continue; // (no area)
    n.normalize();
    for (const [p, q, u, v] of [[a, b, i, j], [b, c, j, k], [c, a, k, i]]) {
      const key = p < q ? p * points.length + q : q * points.length + p; // (a number: much quicker than a string)
      const at = p < q ? [u, v] : [v, u];
      const edge = edges.get(key);
      if (!edge) edges.set(key, Object.assign([n], { at }));
      else {
        edge.push(n);
        edge.run = Boolean(shading) && same(edge.at[0], at[0]) && same(edge.at[1], at[1]);
      }
    }
  }
  const sharp = [];
  const soft = [];
  for (const [key, normals] of edges) {
    const a = points[Math.floor(key / points.length)];
    const b = points[key % points.length];
    if (normals.length === 2 && normals[0].angleTo(normals[1]) < (normals.run ? SHARP_EDGE : crease)) soft.push(a.x, a.y, a.z, b.x, b.y, b.z, ...normals[0].toArray(), ...normals[1].toArray());
    else if (normals.length !== 2) sharp.push(a.x, a.y, a.z, b.x, b.y, b.z, 0, 0, 0, 0, 0, 0);
    else if (normals[0].dot(normals[1]) > -0.999) sharp.push(a.x, a.y, a.z, b.x, b.y, b.z, ...normals[0].toArray(), ...normals[1].toArray()); // (not a face folded flat back on itself)
  }
  return { sharp: new Float32Array(sharp), soft: new Float32Array(soft) };
}

const _eye = new THREE.Vector3();
/**
 * Fills `geometry` (LineSegments, made by wireGeometry) with shape `id`'s wireframe as seen from `eye`
 * (in the shape's own frame): its sharp edges on the near side and its outline, measured along for dashed lines.
 */
export function wireAt(geometry, id, eye, farSide = false) {
  wireOf(geometry, edgesOf(id), eye, farSide);
}

/**
 * Fills `geometry` with `edges` (edgesOf's, or colliderEdgesOf's) as seen from `eye`, as wireAt does;
 * with `farSide`, the sharp edges on the far side too; with `farSide` 'only', those alone.
 */
export function wireOf(geometry, edges, eye, farSide = false) {
  const { sharp, soft } = edges;
  const drawn = geometry.userData.wire;
  if (drawn && drawn.edges === edges && drawn.farSide === farSide && drawn.eye.distanceToSquared(eye) < 1e-10) return; // (as it is already)
  geometry.userData.wire = { edges, farSide, eye: eye.clone(), version: (drawn?.version ?? 0) + 1 };
  const need = ((sharp.length + soft.length) / 12) * 6;
  let position = geometry.getAttribute('position');
  if (!position || position.array.length < need) {
    position = new THREE.BufferAttribute(new Float32Array(Math.max(need, 6)), 3);
    geometry.setAttribute('position', position);
    geometry.setAttribute('lineDistance', new THREE.BufferAttribute(new Float32Array(Math.max(need, 6) / 3), 1));
  }
  const p = position.array;
  let n = 0;
  // (a plain loop: a detailed import has a couple of hundred thousand)
  const { x: ex, y: ey, z: ez } = eye;
  for (const e of farSide === 'only' ? [sharp] : [sharp, soft])
    for (let i = 0; i < e.length; i += 12) {
      // the eye's side of its two faces' planes, from its middle
      const x = ex - (e[i] + e[i + 3]) / 2;
      const y = ey - (e[i + 1] + e[i + 4]) / 2;
      const z = ez - (e[i + 2] + e[i + 5]) / 2;
      const s1 = e[i + 6] * x + e[i + 7] * y + e[i + 8] * z;
      const s2 = e[i + 9] * x + e[i + 10] * y + e[i + 11] * z;
      if (e === soft) {
        if (s1 * s2 >= 0) continue; // (on the outline only, one face toward the eye and the other away)
      } else if (farSide !== true) {
        // sharp: a border always; else where either face looks toward the eye (the near side), or all of them (farSide)
        const near = s1 > 0 || s2 > 0 || (e[i + 6] === 0 && e[i + 7] === 0 && e[i + 8] === 0);
        if (near === (farSide === 'only')) continue;
      }
      for (let k = 0; k < 6; k++) p[n + k] = e[i + k];
      n += 6;
    }
  // each segment measured on from the last, as LineSegments.computeLineDistances does
  const d = geometry.getAttribute('lineDistance').array;
  let along = 0;
  for (let v = 0; v < n / 3; v += 2) {
    d[v] = along;
    along += Math.hypot(p[v * 3 + 3] - p[v * 3], p[v * 3 + 4] - p[v * 3 + 1], p[v * 3 + 5] - p[v * 3 + 2]);
    d[v + 1] = along;
  }
  geometry.setDrawRange(0, n / 3);
  position.clearUpdateRanges();
  position.addUpdateRange(0, n);
  position.needsUpdate = true;
  geometry.getAttribute('lineDistance').needsUpdate = true;
  geometry.computeBoundingSphere();
}

/**
 * Where something of shape `id`, resized by `transform` (or not), rests on a
 * surface at `point`, facing out along `normal` (world): on it if the surface
 * faces up (or down), beside it if it's a wall, a sliver apart. Returns its
 * centre (turned only about the vertical, it reaches as far down as made).
 */
export function restingPosition(id, transform, point, normal) {
  const m = transform ? transformedShape(id, transform) : shapeOf(id);
  const reach = Math.abs(normal.y) > 0.7 ? m.half : m.radius;
  return point.clone().addScaledVector(normal, reach + 0.005);
}

const IMPORT_HULL_POINTS = 4000; // the most of an imported model's points its overall hull is found from (spread through them)
const DECOMPOSE = { cells: 24, least: 8, pieces: 128 }; // an imported model's collider: voxels across its longest side (fewer, down to `least`, while it'd take more than `pieces` boxes)

/**
 * A low-resolution collision mesh for `geometry` (a triangle soup), as convex pieces that keep its hollows
 * (holes, slots, the gaps between teeth): it's voxelized, `cells` across its longest side (each a
 * triangle touches being its surface), filled where the outside can't reach (an open mesh: its shell
 * alone), the solid merged into as few boxes as it greedily can, and each box trimmed to the model's
 * convex `hull` (so a rounded outside stays round, not stepped). Coarser, until it takes no more than
 * `DECOMPOSE.pieces` boxes. Returns the pieces, each a Vector3 array.
 */
function decompose(geometry, hull) {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const size = new THREE.Vector3().subVectors(max, min);
  const planes = planesOf(hull);
  for (let cells = DECOMPOSE.cells; ; cells = Math.max(DECOMPOSE.least, Math.floor(cells * 0.8))) {
    const cell = Math.max(size.x, size.y, size.z) / cells;
    const boxes = solidBoxes(geometry, min, size, cell);
    if (boxes.length <= DECOMPOSE.pieces || cells === DECOMPOSE.least) return boxes.map((box) => trimmed(box, planes)).filter((piece) => piece.length >= 4);
  }
}

/** `geometry`'s solid as boxes, `cell` voxels from `min` (a cell's margin round): each { min, max } (Vector3). */
function solidBoxes(geometry, min, size, cell) {
  const [nx, ny, nz] = [size.x, size.y, size.z].map((s) => Math.ceil(s / cell - 1e-6) + 2);
  const origin = min.clone().subScalar(cell); // (a cell of outside all round, for the flood to start in)
  const at = (x, y, z) => x + nx * (y + ny * z);
  const SURFACE = 1;
  const OUTSIDE = 2;
  const grid = new Uint8Array(nx * ny * nz);
  // the surface: each triangle sampled finer than half a cell
  const pos = geometry.getAttribute('position');
  const index = geometry.index;
  const count = index ? index.count : pos.count;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const mark = (x, y, z) => {
    const i = Math.floor((x - origin.x) / cell);
    const j = Math.floor((y - origin.y) / cell);
    const k = Math.floor((z - origin.z) / cell);
    if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz) grid[at(i, j, k)] = SURFACE;
  };
  for (let t = 0; t + 2 < count; t += 3) {
    a.fromBufferAttribute(pos, index ? index.getX(t) : t);
    b.fromBufferAttribute(pos, index ? index.getX(t + 1) : t + 1);
    c.fromBufferAttribute(pos, index ? index.getX(t + 2) : t + 2);
    const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / (cell * 0.5)));
    for (let u = 0; u <= n; u++)
      for (let v = 0; u + v <= n; v++) {
        const [wu, wv] = [u / n, v / n];
        const wa = 1 - wu - wv;
        mark(a.x * wa + b.x * wu + c.x * wv, a.y * wa + b.y * wu + c.y * wv, a.z * wa + b.z * wu + c.z * wv);
      }
  }
  // the outside: flooded from a corner through what isn't surface
  const queue = new Int32Array(nx * ny * nz);
  let head = 0;
  let tail = 0;
  grid[0] = OUTSIDE;
  queue[tail++] = 0;
  while (head < tail) {
    const i = queue[head++];
    const x = i % nx;
    const y = Math.floor(i / nx) % ny;
    const z = Math.floor(i / (nx * ny));
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const [X, Y, Z] = [x + dx, y + dy, z + dz];
      if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
      const j = at(X, Y, Z);
      if (grid[j]) continue;
      grid[j] = OUTSIDE;
      queue[tail++] = j;
    }
  }
  // the rest is solid: merged greedily into boxes, along x, then y, then z
  const used = new Uint8Array(nx * ny * nz);
  const free = (x, y, z) => grid[at(x, y, z)] !== OUTSIDE && !used[at(x, y, z)];
  const boxes = [];
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        if (!free(x, y, z)) continue;
        let x1 = x + 1;
        while (x1 < nx && free(x1, y, z)) x1++;
        let y1 = y + 1;
        const row = (Y, Z) => {
          for (let X = x; X < x1; X++) if (!free(X, Y, Z)) return false;
          return true;
        };
        while (y1 < ny && row(y1, z)) y1++;
        let z1 = z + 1;
        const slab = (Z) => {
          for (let Y = y; Y < y1; Y++) if (!row(Y, Z)) return false;
          return true;
        };
        while (z1 < nz && slab(z1)) z1++;
        for (let Z = z; Z < z1; Z++) for (let Y = y; Y < y1; Y++) for (let X = x; X < x1; X++) used[at(X, Y, Z)] = 1;
        boxes.push({ min: v3(x, y, z).multiplyScalar(cell).add(origin), max: v3(x1, y1, z1).multiplyScalar(cell).add(origin) });
      }
  return boxes;
}

/** Box `box` ({ min, max }) cut down to the convex hull `planes` ({ n, d }: inside, n·p ≤ d): its corners (Vector3s). */
function trimmed(box, planes) {
  const { min: l, max: h } = box;
  const corner = (x, y, z) => v3(x ? h.x : l.x, y ? h.y : l.y, z ? h.z : l.z);
  // the box as faces, each a polygon of corners
  let faces = [
    [[0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1]],
    [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]],
    [[0, 0, 0], [0, 0, 1], [1, 0, 1], [1, 0, 0]],
    [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]],
    [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]],
    [[0, 0, 1], [0, 1, 1], [1, 1, 1], [1, 0, 1]],
  ].map((face) => face.map(([x, y, z]) => corner(x, y, z)));
  const EPS = 1e-7;
  for (const { n, d } of planes) {
    if (faces.every((face) => face.every((p) => n.dot(p) - d <= EPS))) continue;
    // each face clipped to the plane's inside (Sutherland–Hodgman), and the cut closed with a face of its own
    const cut = [];
    const next = [];
    for (const face of faces) {
      const out = [];
      for (let i = 0; i < face.length; i++) {
        const p = face[i];
        const q = face[(i + 1) % face.length];
        const dp = n.dot(p) - d;
        const dq = n.dot(q) - d;
        if (dp <= EPS) out.push(p);
        if ((dp <= EPS) !== (dq <= EPS)) {
          const x = p.clone().lerp(q, dp / (dp - dq));
          out.push(x);
          cut.push(x);
        }
      }
      if (out.length >= 3) next.push(out);
    }
    if (cut.length >= 3) {
      const centre = cut.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(cut.length);
      const u = new THREE.Vector3().subVectors(cut[0], centre).normalize();
      const w = new THREE.Vector3().crossVectors(n, u);
      cut.sort((p, q) => Math.atan2(_cutA.subVectors(p, centre).dot(w), _cutA.dot(u)) - Math.atan2(_cutB.subVectors(q, centre).dot(w), _cutB.dot(u)));
      next.push(cut);
    }
    faces = next;
    if (!faces.length) return [];
  }
  // its corners, each once
  const points = [];
  for (const face of faces) for (const p of face) if (!points.some((q) => q.distanceToSquared(p) < 1e-14)) points.push(p);
  return points;
}
/**
 * A soft body's or cloth's surface as it lies now made a shape of its own (Set Material on one: what it's
 * made of next keeps the shape it was pressed into). `geometry`: indexed, closed, in metres, its triangles
 * outward (Cloth.jsx's surfaceNow). Centred on its bounds (the caller places it there: `centre`, world).
 * Smooth-shaded where it bends, its sharp creases kept by edgesOf; collides as convex pieces, as an import;
 * cloth or a soft body made of it again starts from this surface. `label`: the shape's it was made as.
 * Kept in SHAPES until the page is reloaded; a saved scene carries its surface (`shaped`) to make it again.
 */
export function shapedShape(geometry, label, id = `shaped-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`) {
  for (const name of Object.keys(geometry.attributes)) if (name !== 'position') geometry.deleteAttribute(name);
  geometry.computeBoundingBox();
  const centre = geometry.boundingBox.getCenter(new THREE.Vector3());
  geometry.translate(-centre.x, -centre.y, -centre.z);
  const surface = geometry.clone();
  geometry.computeVertexNormals();
  const soup = geometry.toNonIndexed();
  const shape = importedShape(id, label, soup, { fit: false, normals: true, surface });
  shape.shaped = { positions: Array.from(surface.getAttribute('position').array, (x) => +x.toFixed(5)), index: Array.from(surface.index.array) };
  try {
    shape.icon = silhouetteIcon(shape.geometry);
  } catch {
    shape.icon = undefined; // (the Imported icon)
  }
  return { shape, centre };
}

/** A saved scene's shaped shape (`{ positions, index }`, see shapedShape) made again under its own id, if it isn't already. */
export function shapedFromSave(id, label, data) {
  if (SHAPES[id]) return SHAPES[id];
  if (!Array.isArray(data?.positions) || !Array.isArray(data?.index) || data.index.length < 12) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(data.positions.map(Number), 3));
  g.setIndex(data.index.map(Number));
  try {
    return shapedShape(g, label, id).shape;
  } catch {
    return null;
  }
}

const _cutA = new THREE.Vector3();
const _cutB = new THREE.Vector3();

/**
 * An imported model (imports.js) made a shape and added to SHAPES as `id`:
 * `geometry`, a triangle soup of positions in the file's own units, centred on
 * its bounds and sized 15 cm across its farthest points (as the polyhedra), shaded
 * smooth where its faces are nearly in line (smooth.js).
 * Its collider is a low-resolution collision mesh of convex pieces (see
 * decompose), which keeps its holes and hollows; its volume and resting height
 * are theirs (the file's mesh needn't be closed). Throws if it's flat (no volume
 * to collide with).
 */
export function importedShape(id, label, geometry, { fit = true, normals = false, surface } = {}) {
  geometry.computeBoundingBox();
  const centre = geometry.boundingBox.getCenter(new THREE.Vector3());
  geometry.translate(-centre.x, -centre.y, -centre.z);
  const pos = geometry.getAttribute('position');
  let far = 0;
  for (let i = 0; i < pos.count; i++) far = Math.max(far, Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i)));
  if (!(far > 0)) throw new Error('It has no size');
  if (fit) geometry.scale(POLY_RADIUS / far, POLY_RADIUS / far, POLY_RADIUS / far);
  const step = Math.max(1, Math.floor(pos.count / IMPORT_HULL_POINTS));
  const sample = [];
  for (let i = 0; i < pos.count; i += step) sample.push(v3(pos.getX(i), pos.getY(i), pos.getZ(i)));
  const hullGeometry = new ConvexGeometry(sample);
  const hull = pointsOf(hullGeometry);
  if (!(volumeOf(hullGeometry) > 1e-8) || hull.length < 4) throw new Error("It's flat: nothing to collide with");
  let pieces = decompose(geometry, hull);
  let volume = pieces.reduce((v, piece) => v + volumeOf(new ConvexGeometry(piece)), 0);
  if (!(volume > 1e-8)) [pieces, volume] = [[hull], volumeOf(hullGeometry)]; // (nothing solid found: its hull, as before)
  if (!normals) smoothNormals(geometry);
  planarUVs(geometry);
  const planes = pieces.map(planesOf);
  const all = pieces.flat();
  const shape = {
    id,
    label,
    geometry,
    pieces: pieces.map((piece) => new Float32Array(piece.flatMap((p) => p.toArray()))),
    hull: pieces,
    distance: (p) => planesDistance(planes, p),
    half: -Math.min(...all.map((p) => p.y)),
    volume,
    radius: Math.max(...all.map((p) => p.length())),
    size: Math.cbrt(volume),
    area: Math.PI * ((3 * volume) / (4 * Math.PI)) ** (2 / 3),
    drag: 0.8,
    imported: true,
    surface: surface ?? hullGeometry, // (what cloth and soft bodies of it are made from: closed, and not too fine)
  };
  SHAPES[id] = shape;
  wires.delete(id); // (made again under the same id: its edges found again)
  colliderWires.delete(id);
  return shape;
}
