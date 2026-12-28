import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { edgeTable, triTable } from 'three/examples/jsm/objects/MarchingCubes.js';

// A liquid's one smooth surface round its droplets, wherever they are (metaballs, marching cubes): the
// grid exists only in blocks round the droplets, so every cluster of a pour that's splashed or spread
// apart is covered, and the cost goes by how many droplets there are, not by the space they're over.
//
// Each droplet adds (1 - d²/R²)³ to the grid's points within R of it; the surface is where that comes to
// ISO, so those within about three radii of each other run together. A droplet with none that near isn't
// in the surface: it's listed in `lone`, for the caller to draw as a drop (far cheaper than a grid of its own).

const REACH = 3; // R, in droplet radii
const LONE = 1.2; // how big one droplet's part of the surface is, in droplet radii
const NEAR = 3.4; // droplet radii: about as far apart as two still run together
const ISO = (1 - (LONE / REACH) ** 2) ** 3;
const STILL = 0.03; // droplet radii: moved less than this since the surface was made, it's left as it is
const B = 8; // points a side in a block
const P = B + 1; // ...and with the next blocks' first ones, which its last cells need
const FAR = 2 ** 16; // blocks each way from the middle (keys stay whole numbers)

/** A cell's size, in droplet radii, for Liquid Surface Detail (24 to 80). (At most 1.35: a coarser grid could miss a lone droplet.) */
const cellFor = (detail) => 1.35 - ((detail - 24) * 0.6) / 56;

const keyOf = (x, y, z) => ((x + FAR) * 2 * FAR + (y + FAR)) * 2 * FAR + (z + FAR);

// a cell's 12 edges: its two corners' places in the padded block (marching cubes' usual numbering)
const CORNERS = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
const EDGES = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
const CORNER_AT = CORNERS.map(([x, y, z]) => (z * P + y) * P + x);

// (scratch, shared: surfaces are made one at a time)
const padded = new Float32Array(P * P * P * 4);
const edgeV = new Float32Array(12 * 6);

/** For each droplet of `at`, 1 if no other's within `near` of it. */
function loners(at, near) {
  const n = at.length / 3;
  const lone = new Uint8Array(n).fill(1);
  const cells = new Map();
  const c = (v) => Math.floor(v / near);
  for (let i = 0; i < n; i++) {
    const x = at[i * 3], y = at[i * 3 + 1], z = at[i * 3 + 2];
    const cx = c(x), cy = c(y), cz = c(z);
    // (against those before it, each pair once)
    for (let a = cx - 1; a <= cx + 1; a++)
      for (let b = cy - 1; b <= cy + 1; b++)
        for (let d = cz - 1; d <= cz + 1; d++) {
          const cell = cells.get(keyOf(a, b, d));
          if (!cell) continue;
          for (const j of cell) {
            if (!lone[i] && !lone[j]) continue;
            if ((at[j * 3] - x) ** 2 + (at[j * 3 + 1] - y) ** 2 + (at[j * 3 + 2] - z) ** 2 < near * near) lone[i] = lone[j] = 0;
          }
        }
    const key = keyOf(cx, cy, cz);
    const own = cells.get(key);
    if (own) own.push(i);
    else cells.set(key, [i]);
  }
  return lone;
}

export class LiquidSurface extends THREE.Mesh {
  constructor(material) {
    super(new THREE.BufferGeometry(), material);
    this.castShadow = this.receiveShadow = true;
    this.frustumCulled = false;
    this.blocks = new Map(); // key -> { x, y, z, data, x0 … z1 }: 4 numbers a point (the field, and its slope); the first and last cells droplets reach
    this.pool = []; // blocks' data to use again
    this.made = null; // what the surface was last made from: { at, radius, detail }
    this.lone = []; // the droplets (their places in the list) with none near
    this.vertices = 0;
    this.grow(3000);
    this.geometry.boundingSphere = new THREE.Sphere();
    this.geometry.setDrawRange(0, 0);
  }

  grow(vertices) {
    const g = this.geometry;
    const old = [this.pos, this.nor];
    g.dispose(); // (the old buffers, on the graphics card)
    this.pos = new Float32Array(vertices * 3);
    this.nor = new Float32Array(vertices * 3);
    if (old[0]) {
      this.pos.set(old[0]);
      this.nor.set(old[1]);
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
  }

  /** The surface round droplets at `at` (x, y, z, x, …), `radius` each. Returns whether it was made again. */
  update(at, radius, detail) {
    const was = this.made;
    if (was && was.radius === radius && was.detail === detail && was.at.length === at.length) {
      const still = radius * STILL;
      let i = 0;
      while (i < at.length && Math.abs(at[i] - was.at[i]) <= still) i++;
      if (i === at.length) return false;
    }
    this.made = { at, radius, detail };
    this.make(at, radius, radius * cellFor(detail));
    return true;
  }

  /** The surface made, its grid's cells `cell` (m); `all`: the lone droplets in it too. */
  make(at, radius, cell, all = false) {
    for (const b of this.blocks.values()) this.pool.push(b.data);
    this.blocks.clear();
    this.vertices = 0;
    const lone = loners(at, radius * NEAR);
    this.lone = [];
    for (let i = 0; i < at.length; i += 3)
      if (lone[i / 3] && !all) this.lone.push(i / 3);
      else this.addDrop(at[i] / cell, at[i + 1] / cell, at[i + 2] / cell, (radius * REACH) / cell);
    for (const b of this.blocks.values()) this.meshBlock(b, cell);
    this.finish();
  }

  block(x, y, z) {
    const key = keyOf(x, y, z);
    let b = this.blocks.get(key);
    if (!b) {
      const data = this.pool.pop()?.fill(0) ?? new Float32Array(B * B * B * 4);
      this.blocks.set(key, (b = { x, y, z, data, x0: B, y0: B, z0: B, x1: 0, y1: 0, z1: 0 }));
    }
    return b;
  }

  /** A droplet's field added (all in cells). */
  addDrop(x, y, z, reach) {
    const r2 = reach * reach;
    const lo = (v) => Math.ceil(v - reach);
    const hi = (v) => Math.floor(v + reach);
    const x0 = lo(x), y0 = lo(y), z0 = lo(z), x1 = hi(x), y1 = hi(y), z1 = hi(z);
    // (from one point before: the cells that end at its first points belong to that block)
    for (let bz = (z0 - 1) >> 3; bz <= z1 >> 3; bz++)
      for (let by = (y0 - 1) >> 3; by <= y1 >> 3; by++)
        for (let bx = (x0 - 1) >> 3; bx <= x1 >> 3; bx++) {
          const b = this.block(bx, by, bz);
          const { data } = b;
          const ox = bx * B, oy = by * B, oz = bz * B;
          const xe = Math.min(x1, ox + B - 1), ye = Math.min(y1, oy + B - 1), ze = Math.min(z1, oz + B - 1);
          b.x0 = Math.min(b.x0, Math.max(x0 - 1 - ox, 0));
          b.y0 = Math.min(b.y0, Math.max(y0 - 1 - oy, 0));
          b.z0 = Math.min(b.z0, Math.max(z0 - 1 - oz, 0));
          b.x1 = Math.max(b.x1, xe - ox);
          b.y1 = Math.max(b.y1, ye - oy);
          b.z1 = Math.max(b.z1, ze - oz);
          for (let k = Math.max(z0, oz); k <= ze; k++) {
            const dz = k - z;
            for (let j = Math.max(y0, oy); j <= ye; j++) {
              const dy = j - y;
              const d2 = dy * dy + dz * dz;
              if (d2 >= r2) continue;
              for (let i = Math.max(x0, ox); i <= xe; i++) {
                const dx = i - x;
                const f = 1 - (d2 + dx * dx) / r2;
                if (f <= 0) continue;
                const q = (((k - oz) * B + (j - oy)) * B + (i - ox)) * 4;
                const f2 = f * f;
                data[q] += f2 * f;
                data[q + 1] += f2 * dx; // (its slope outward, but for a constant)
                data[q + 2] += f2 * dy;
                data[q + 3] += f2 * dz;
              }
            }
          }
        }
  }

  /** One block's cells made into triangles. */
  meshBlock(b, cell) {
    // the points of its cells that droplets reach, the last ones' from the next blocks
    for (let c = 0; c < 8; c++) {
      const nx = c & 1, ny = (c >> 1) & 1, nz = c >> 2;
      if ((nx && b.x1 < B - 1) || (ny && b.y1 < B - 1) || (nz && b.z1 < B - 1)) continue;
      const from = c ? this.blocks.get(keyOf(b.x + nx, b.y + ny, b.z + nz))?.data : b.data;
      const i0 = nx ? 0 : b.x0, j0 = ny ? 0 : b.y0, k0 = nz ? 0 : b.z0;
      const w = ((nx ? 0 : Math.min(b.x1 + 1, B - 1)) - i0 + 1) * 4;
      const j1 = ny ? 0 : Math.min(b.y1 + 1, B - 1), k1 = nz ? 0 : Math.min(b.z1 + 1, B - 1);
      for (let k = k0; k <= k1; k++)
        for (let j = j0; j <= j1; j++) {
          const to = (((k + nz * B) * P + j + ny * B) * P + nx * B + i0) * 4;
          const src = ((k * B + j) * B + i0) * 4;
          for (let i = 0; i < w; i++) padded[to + i] = from ? from[src + i] : 0;
        }
    }
    for (let k = b.z0; k <= b.z1; k++)
      for (let j = b.y0; j <= b.y1; j++)
        for (let i = b.x0; i <= b.x1; i++) {
          const q = (k * P + j) * P + i;
          let cube = 0;
          for (let c = 0; c < 8; c++) if (padded[(q + CORNER_AT[c]) * 4] < ISO) cube |= 1 << c;
          const bits = edgeTable[cube];
          if (!bits) continue;
          for (let e = 0; e < 12; e++) {
            if (!(bits & (1 << e))) continue;
            const [c0, c1] = EDGES[e];
            const a = (q + CORNER_AT[c0]) * 4, z = (q + CORNER_AT[c1]) * 4;
            const t = (ISO - padded[a]) / (padded[z] - padded[a]);
            const A = CORNERS[c0], Z = CORNERS[c1];
            const v = e * 6;
            edgeV[v] = (b.x * B + i + A[0] + t * (Z[0] - A[0])) * cell;
            edgeV[v + 1] = (b.y * B + j + A[1] + t * (Z[1] - A[1])) * cell;
            edgeV[v + 2] = (b.z * B + k + A[2] + t * (Z[2] - A[2])) * cell;
            const x = padded[a + 1] + t * (padded[z + 1] - padded[a + 1]);
            const y = padded[a + 2] + t * (padded[z + 2] - padded[a + 2]);
            const w = padded[a + 3] + t * (padded[z + 3] - padded[a + 3]);
            const l = 1 / (Math.sqrt(x * x + y * y + w * w) || 1);
            edgeV[v + 3] = x * l;
            edgeV[v + 4] = y * l;
            edgeV[v + 5] = w * l;
          }
          if ((this.vertices + 15) * 3 > this.pos.length) this.grow((this.pos.length / 3) * 2);
          for (let n = cube * 16; triTable[n] !== -1; n++) {
            const v = triTable[n] * 6;
            const o = this.vertices++ * 3;
            for (let m = 0; m < 3; m++) {
              this.pos[o + m] = edgeV[v + m];
              this.nor[o + m] = edgeV[v + 3 + m];
            }
          }
        }
  }

  finish() {
    const g = this.geometry;
    g.setDrawRange(0, this.vertices);
    for (const a of [g.attributes.position, g.attributes.normal]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.vertices * 3); // (only what's used is sent)
      a.needsUpdate = true;
    }
    // (its bounds, for clicks and taps to find it: only what's used counts)
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.vertices * 3; i++) {
      const a = i % 3;
      if (this.pos[i] < lo[a]) lo[a] = this.pos[i];
      if (this.pos[i] > hi[a]) hi[a] = this.pos[i];
    }
    g.boundingBox = null;
    if (this.vertices) {
      g.boundingSphere.center.set((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
      g.boundingSphere.radius = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
    } else g.boundingSphere.makeEmpty();
  }
}

const LUMPS = 12; // the most lumps kept
const LUMP_LEAST = 4; // droplets' worth: a smaller lump's dropped (unless there's nothing bigger)

/**
 * Droplets (or gravel's grains) at `at`, `radius` each, as the solid lumps they lie in now: each a closed, indexed
 * geometry (world, its triangles outward), the biggest first. The grid's made coarser till the biggest has no
 * more than `maxPoints`; [] if it can't be.
 */
export function lumpsOf(at, radius, maxPoints) {
  const surface = new LiquidSurface(undefined);
  let all = false;
  for (let cell = radius; cell <= radius * 2.2; cell *= 1.25) {
    surface.make(at, radius, cell, all);
    if (!surface.vertices && !all) surface.make(at, radius, cell, (all = true)); // (nothing but lone droplets)
    const lumps = split(surface, radius);
    if (lumps.length && lumps[0].getAttribute('position').count <= maxPoints) return lumps;
  }
  return [];
}

/** `surface`'s separate pieces, as lumpsOf gives them. */
function split(surface, radius) {
  const soup = new THREE.BufferGeometry();
  soup.setAttribute('position', new THREE.BufferAttribute(surface.pos.slice(0, surface.vertices * 3), 3));
  const merged = mergeVertices(soup, 1e-6);
  const pos = merged.getAttribute('position').array;
  const index = merged.index.array;
  // which points are joined by triangles (union-find)
  const parent = Int32Array.from({ length: pos.length / 3 }, (_, i) => i);
  const root = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let t = 0; t < index.length; t += 3) {
    parent[root(index[t + 1])] = root(index[t]);
    parent[root(index[t + 2])] = root(index[t]);
  }
  const pieces = new Map(); // root -> { index, volume }
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    if (a === b || b === c || c === a) continue; // (a sliver merged away)
    const r = root(a);
    if (!pieces.has(r)) pieces.set(r, { index: [], volume: 0 });
    const piece = pieces.get(r);
    piece.index.push(a, b, c);
    const [A, C, D] = [a * 3, b * 3, c * 3];
    piece.volume +=
      (pos[A] * (pos[C + 1] * pos[D + 2] - pos[C + 2] * pos[D + 1]) +
        pos[A + 1] * (pos[C + 2] * pos[D] - pos[C] * pos[D + 2]) +
        pos[A + 2] * (pos[C] * pos[D + 1] - pos[C + 1] * pos[D])) / 6;
  }
  const least = LUMP_LEAST * (2 * radius) ** 3;
  return [...pieces.values()]
    .filter((p) => p.volume > 0) // (a hollow inside one faces inward: filled in)
    .sort((a, b) => b.volume - a.volume)
    .filter((p, i) => i === 0 || (i < LUMPS && p.volume >= least))
    .map((p) => {
      // its own points only
      const places = new Map();
      const own = [];
      const g = new THREE.BufferGeometry();
      g.setIndex(p.index.map((i) => {
        if (!places.has(i)) {
          places.set(i, own.length / 3);
          own.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        }
        return places.get(i);
      }));
      g.setAttribute('position', new THREE.Float32BufferAttribute(own, 3));
      return g;
    });
}
