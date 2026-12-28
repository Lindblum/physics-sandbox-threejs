// An imported model's shading: its file gives triangles, each flat. Where faces meet at a point nearly in line (their
// planes within SMOOTH_DEGREES of each other), the surface is taken for a curve, and shaded across them; at anything
// sharper it stays an edge.

import * as THREE from 'three';

export const SMOOTH_DEGREES = 15; // (the outlines' edges begin where this ends: shapes.js's edgesOf)
const GRID = 1e-6; // m: corners this near are the same point

/** Normals for `geometry` (a triangle soup, in metres): each corner's, its own face's evened out with those of the faces nearly in line with it there, by their areas. */
export function smoothNormals(geometry, degrees = SMOOTH_DEGREES) {
  const p = geometry.getAttribute('position').array;
  const corners = p.length / 3;
  const faces = Math.floor(corners / 3);
  const cross = new Float32Array(faces * 3); // each face's normal × twice its area
  const unit = new Float32Array(faces * 3);
  for (let f = 0; f < faces; f++) {
    const o = f * 9;
    const ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2];
    const vx = p[o + 6] - p[o], vy = p[o + 7] - p[o + 1], vz = p[o + 8] - p[o + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const len = Math.hypot(x, y, z) || 1;
    cross.set([x, y, z], f * 3);
    unit.set([x / len, y / len, z / len], f * 3);
  }
  // the corners at each point, as linked lists: `head` (a hash table's slots) -> a corner, `next` -> another at the same point
  const at = new Int32Array(corners * 3);
  for (let i = 0; i < at.length; i++) at[i] = Math.round(p[i] / GRID);
  const size = 2 ** Math.ceil(Math.log2(corners * 2 + 1));
  const head = new Int32Array(size).fill(-1);
  const next = new Int32Array(corners).fill(-1);
  const slots = new Int32Array(corners);
  for (let c = 0; c < corners; c++) {
    const x = at[c * 3], y = at[c * 3 + 1], z = at[c * 3 + 2];
    let s = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (size - 1);
    for (; head[s] >= 0; s = (s + 1) & (size - 1)) {
      const h = head[s] * 3;
      if (at[h] === x && at[h + 1] === y && at[h + 2] === z) break;
    }
    next[c] = head[s];
    head[s] = c;
    slots[c] = s;
  }
  const least = Math.cos(degrees * THREE.MathUtils.DEG2RAD);
  const normals = new Float32Array(corners * 3);
  for (let c = 0; c < corners; c++) {
    const f = Math.floor(c / 3) * 3;
    let x = 0, y = 0, z = 0;
    for (let o = head[slots[c]]; o >= 0; o = next[o]) {
      const g = Math.floor(o / 3) * 3;
      if (g !== f && unit[f] * unit[g] + unit[f + 1] * unit[g + 1] + unit[f + 2] * unit[g + 2] < least) continue;
      x += cross[g];
      y += cross[g + 1];
      z += cross[g + 2];
    }
    const len = Math.hypot(x, y, z);
    normals.set(len > 0 ? [x / len, y / len, z / len] : [0, 1, 0], c * 3);
  }
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}
