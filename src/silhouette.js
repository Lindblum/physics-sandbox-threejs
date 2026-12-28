// An imported model's own icon: its outline standing up, as seen from the front or the side (whichever's
// broader), or from above if it lies flat; a shape's pressed from a soft body (shapes.js), along its
// thinnest axis (Y, the top view, when that's as thin as any). In the icons' style (24 px, 1.5 px strokes, as shapes.js's). Its
// triangles are filled into a small grid, the grid's edges traced (marching squares) into loops,
// the loops smoothed and thinned out, the specks dropped. The holes through it (a ring's) are
// drawn too. imports.js keeps the result with the model, so it's made once.

const N = 64; // the grid, cells across
const BOX = 20; // the drawing's size in the 24 px icon (2 px margin round it)
const MAX_LOOPS = 8; // the biggest loops kept
const MIN_AREA = 0.6; // px²: smaller loops are specks, dropped
const TOLERANCE = 0.3; // px: how far the drawn line may stray from the traced one

const FLAT = 0.4; // a model no taller than this, of its narrower side, lies flat

export const SILHOUETTE_VERSION = 2; // (a cached icon of another version is made again)

/** The SVG of a triangle soup's outline (`geometry`: positions, non-indexed), or null if it has none. `upright`: seen standing up (Y up), unless it's flat. */
export function silhouetteIcon(geometry, upright = false) {
  const pos = geometry.getAttribute('position');
  if (!pos?.count) return null;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const span = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z];
  // seen along the thinnest axis, Y unless another's thinner by a margin; screen right / down from it
  let axis = 1;
  if (upright) {
    if (span[1] > FLAT * Math.min(span[0], span[2])) axis = span[0] < span[2] * 0.9 ? 0 : 2;
  } else if (span[0] < span[1] * 0.9 && span[0] <= span[2]) axis = 0;
  else if (span[2] < span[1] * 0.9 && span[2] < span[0]) axis = 2;
  // (Y: from above, x right and z down; X: from +x, -z right and y up; Z: from the front, x right and y up)
  const project = [
    (i) => [-pos.getZ(i), -pos.getY(i)],
    (i) => [pos.getX(i), pos.getZ(i)],
    (i) => [pos.getX(i), -pos.getY(i)],
  ][axis];

  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const [u, v] = project(i);
    uv[2 * i] = u;
    uv[2 * i + 1] = v;
    uMin = Math.min(uMin, u); uMax = Math.max(uMax, u);
    vMin = Math.min(vMin, v); vMax = Math.max(vMax, v);
  }
  const extent = Math.max(uMax - uMin, vMax - vMin);
  if (!(extent > 0)) return null;
  const scale = (N - 2) / extent; // (a cell's margin all round)
  const uOff = (N - (uMax - uMin) * scale) / 2 - uMin * scale;
  const vOff = (N - (vMax - vMin) * scale) / 2 - vMin * scale;
  for (let i = 0; i < pos.count; i++) {
    uv[2 * i] = uv[2 * i] * scale + uOff;
    uv[2 * i + 1] = uv[2 * i + 1] * scale + vOff;
  }

  // the triangles filled in (a cell is in when its middle is, or a corner of one falls in it)
  const W = N + 2; // (a cell of nothing all round, so every loop closes)
  let mask = new Uint8Array(W * W);
  const mark = (x, y) => {
    if (x >= 0 && y >= 0 && x < N && y < N) mask[(y + 1) * W + x + 1] = 1;
  };
  for (let t = 0; t + 2 < pos.count; t += 3) {
    const ax = uv[2 * t], ay = uv[2 * t + 1];
    const bx = uv[2 * t + 2], by = uv[2 * t + 3];
    const cx = uv[2 * t + 4], cy = uv[2 * t + 5];
    mark(Math.floor(ax), Math.floor(ay));
    mark(Math.floor(bx), Math.floor(by));
    mark(Math.floor(cx), Math.floor(cy));
    const d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(d) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(N - 1, Math.floor(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(N - 1, Math.floor(Math.max(ay, by, cy)));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w1 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / d;
        const w2 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / d;
        if (w1 >= 0 && w2 >= 0 && w1 + w2 <= 1) mask[(y + 1) * W + x + 1] = 1;
      }
  }
  // closed (grown a cell, then shrunk back): the hairline gaps between its pieces filled
  mask = morph(morph(mask, W, true), W, false);

  const loops = trace(mask, W)
    .map((loop) => loop.map(([x, y]) => [2 + ((x - 0.5) * BOX) / N, 2 + ((y - 0.5) * BOX) / N])) // (a sample x: cell x - 1's middle)
    .map((loop) => simplify(chaikin(chaikin(loop)), TOLERANCE))
    .filter((loop) => loop.length >= 3 && Math.abs(area(loop)) >= MIN_AREA)
    .sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))
    .slice(0, MAX_LOOPS);
  if (!loops.length) return null;
  const f = (n) => +n.toFixed(2);
  const d = loops.map((loop) => `M${loop.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`).join('');
  return `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="${d}" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

/** The mask grown (`grow`) or shrunk by a cell, 8 neighbours. */
function morph(mask, W, grow) {
  const out = new Uint8Array(W * W);
  for (let y = 1; y < W - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      let any = 0, all = 1;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const v = mask[(y + dy) * W + x + dx];
          any |= v;
          all &= v;
        }
      out[y * W + x] = grow ? any : all;
    }
  return out;
}

/** The mask's edges as closed loops (marching squares), in cell units ([x, y]: x 0 the padding's middle). */
function trace(mask, W) {
  const K = 2 * W + 1;
  const key = (x2, y2) => y2 * K + x2;
  const adj = new Map();
  const link = (a, b) => {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push(b);
    adj.get(b).push(a);
  };
  for (let y = 0; y < W - 1; y++)
    for (let x = 0; x < W - 1; x++) {
      const c = mask[y * W + x] * 8 + mask[y * W + x + 1] * 4 + mask[(y + 1) * W + x + 1] * 2 + mask[(y + 1) * W + x];
      if (c === 0 || c === 15) continue;
      const T = key(2 * x + 1, 2 * y), R = key(2 * x + 2, 2 * y + 1), B = key(2 * x + 1, 2 * y + 2), L = key(2 * x, 2 * y + 1);
      // (corners: 8 top left, 4 top right, 2 bottom right, 1 bottom left; the saddles 5 and 10 kept apart)
      const segments = { 1: [[L, B]], 2: [[B, R]], 3: [[L, R]], 4: [[T, R]], 5: [[T, R], [L, B]], 6: [[T, B]], 7: [[T, L]], 8: [[T, L]], 9: [[T, B]], 10: [[T, L], [B, R]], 11: [[T, R]], 12: [[L, R]], 13: [[B, R]], 14: [[L, B]] }[c];
      for (const [a, b] of segments) link(a, b);
    }
  const seen = new Set();
  const loops = [];
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const loop = [];
    let prev = -1, at = start;
    while (!seen.has(at)) {
      seen.add(at);
      loop.push([(at % K) / 2, Math.floor(at / K) / 2]);
      const next = adj.get(at).find((n) => n !== prev && !seen.has(n));
      if (next == null) break;
      prev = at;
      at = next;
    }
    loops.push(loop);
  }
  return loops;
}

/** A closed loop's corners cut (Chaikin), rounding the grid's stairs. */
function chaikin(loop) {
  const out = [];
  for (let i = 0; i < loop.length; i++) {
    const [ax, ay] = loop[i];
    const [bx, by] = loop[(i + 1) % loop.length];
    out.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by], [0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
  }
  return out;
}

/** A closed loop thinned out (Ramer–Douglas–Peucker), no point dropped that's further than `tol` from the line. */
function simplify(loop, tol) {
  if (loop.length < 4) return loop;
  // (split at the point furthest from the first, so both halves are open lines)
  let far = 0, best = 0;
  for (let i = 1; i < loop.length; i++) {
    const d = (loop[i][0] - loop[0][0]) ** 2 + (loop[i][1] - loop[0][1]) ** 2;
    if (d > best) [best, far] = [d, i];
  }
  const line = (pts) => {
    if (pts.length < 3) return pts;
    const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let worst = 0, at = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len;
      if (d > worst) [worst, at] = [d, i];
    }
    if (worst <= tol) return [pts[0], pts[pts.length - 1]];
    return [...line(pts.slice(0, at + 1)).slice(0, -1), ...line(pts.slice(at))];
  };
  const a = line(loop.slice(0, far + 1));
  const b = line([...loop.slice(far), loop[0]]);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

/** A loop's signed area. */
function area(loop) {
  let s = 0;
  for (let i = 0; i < loop.length; i++) {
    const [ax, ay] = loop[i];
    const [bx, by] = loop[(i + 1) % loop.length];
    s += ax * by - bx * ay;
  }
  return s / 2;
}
