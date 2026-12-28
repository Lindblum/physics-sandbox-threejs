// Snow: grains (see Fluids.jsx) frozen to their neighbours in lumps. Each lump moves as one rigid thing: before
// every step its grains' velocities are replaced by the one motion (of its middle, and turning about it) that keeps
// their momentum, and puts back in their places in it (`home`) those the step has shifted. Where a knock has pulled two neighbours apart faster than their bond can stand, it breaks, so a lump
// that strikes something hard bursts into smaller ones and powder. Grains come to rest against each other freeze
// again, more weakly, so a heap packs, and two lumps pressed together become one.

const REACH = 1.5; // × the grains' spacing: neighbours this near are frozen together as it's made
const TOUCH = 1.08; // × the spacing: this near, they're touching, and may freeze
const PARTED = 1.3; // × how far apart they froze: a bond pulled this long has broken
const CRUSHED = 0.7; // ...or crushed this short
const FREEZE_SPEED = 0.04; // m/s: ...if they pass each other no faster
const LOOSE_STEPS = 45; // a grain broken off freezes to nothing for this long
const BURST = 2; // m/s: a knock this hard on a lump of BURST_LEAST grains or more splits it in chunks...
const BURST_LEAST = 12;
const CHUNKS = 1.6; // ...this many for each m/s of it (2 to 12)
const APART = 0.4; // ...flying apart at this much of it (m/s, no more than APART_MAX)
const APART_MAX = 2;
const HOP = 0.4; // ...and up, at this much of that
const BURST_AGAIN = 20; // steps: a chunk just made holds together this long
const REFROZEN = 0.5; // how strong a bond is that froze later, of one made with it
const SPREAD = 0.75; // bonds differ, by up to this much either way: it breaks into lumps, not all at once

const bonds = new Map(); // key -> { a, b (bodies), rest (m), strength }
const known = new Map(); // each grain (body) seen -> { frame: which lump's shape `home` is of, home: [x, y, z] there, q: how that's turned now, id, at: where it was at the last look (see SETTLED), loose, burst: till which step it freezes to nothing, and its lump won't burst }
let frames = 0;
const HOMING_MAX = 0.25; // m/s: ...no faster than this (or a lump squashed as it lands would spring apart)
const SETTLED = 0.0025; // m: a lump whose grains have moved less than this, on the whole, in SETTLE_STEPS is put to sleep
const SETTLE_STEPS = 20;
const GIVE = 0.003; // ...and its shape gives this much, each step, to where its grains have been pressed (or lumps pressed together would push at each other for ever)
const SLOW = 0.25; // m/s: slower than this, a lump loses CALM of its speed each step (snow gives, and doesn't bounce)
const CALM = 0.2;
let serial = 0;
let steps = 0;
const HOMING = 0.6; // of how far a grain's out of its place in its lump, put right each step

/** How many bonds there are now (for tests). */
export const bondCount = () => bonds.size;

const cross = (ax, ay, az, bx, by, bz) => [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];

/** Solves the symmetric 3 × 3 `m` ([xx, yy, zz, xy, xz, yz]) times w = `l`. */
function solve([a, b, c, d, e, f], [x, y, z]) {
  const A = b * c - f * f;
  const B = e * f - d * c;
  const C = d * f - b * e;
  const det = a * A + d * B + e * C;
  if (!(Math.abs(det) > 1e-30)) return [0, 0, 0];
  return [(A * x + B * y + C * z) / det, (B * x + (a * c - e * e) * y + (d * e - a * f) * z) / det, (C * x + (d * e - a * f) * y + (a * b - d * d) * z) / det];
}

/** `v` turned by quaternion `q`. */
function turned([x, y, z, w], v) {
  const t = cross(x, y, z, v[0], v[1], v[2]).map((c) => c * 2);
  const u = cross(x, y, z, t[0], t[1], t[2]);
  return [v[0] + w * t[0] + u[0], v[1] + w * t[1] + u[1], v[2] + w * t[2] + u[2]];
}

/**
 * Where each grain belongs, its lump's shape laid over where its grains are now (shape matching: the turn that fits
 * best, from the last one, as Müller et al. 2016). A lump whose grains come of several (they've frozen together) takes
 * the shape of the one most are of, the rest joining it where they are.
 */
function shapes(bodies, pos, n, root) {
  const lumps = new Map();
  for (let i = 0; i < n; i++) {
    const r = root(i);
    const l = lumps.get(r);
    if (l) l.push(i);
    else lumps.set(r, [i]);
  }
  const places = new Float32Array(pos);
  for (const all of lumps.values()) {
    if (all.length < 2) continue;
    const counts = new Map();
    for (const i of all) {
      const f = known.get(bodies[i]).frame;
      counts.set(f, (counts.get(f) ?? 0) + 1);
    }
    let frame = 0;
    for (const [f, c] of counts) if (c > (counts.get(frame) ?? 0)) frame = f;
    const own = counts.size === 1 ? all : all.filter((i) => known.get(bodies[i]).frame === frame);
    const c = [0, 0, 0]; // their middle now, and in the shape
    const h = [0, 0, 0];
    for (const i of own) {
      const { home } = known.get(bodies[i]);
      for (let a = 0; a < 3; a++) {
        c[a] += pos[i * 3 + a] / own.length;
        h[a] += home[a] / own.length;
      }
    }
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; // A[k]: the sum of (where now) × (home's k)
    for (const i of own) {
      const { home } = known.get(bodies[i]);
      for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) A[k][a] += (pos[i * 3 + a] - c[a]) * (home[k] - h[k]);
    }
    let q = known.get(bodies[own[0]]).q;
    if (own.length > 3)
      for (let pass = 0; pass < 6; pass++) {
        const R = [turned(q, [1, 0, 0]), turned(q, [0, 1, 0]), turned(q, [0, 0, 1])];
        const w = [0, 0, 0];
        let d = 0;
        for (let k = 0; k < 3; k++) {
          const t = cross(...R[k], ...A[k]);
          for (let a = 0; a < 3; a++) {
            w[a] += t[a];
            d += R[k][a] * A[k][a];
          }
        }
        const s = 1 / (Math.abs(d) + 1e-12);
        const angle = Math.hypot(...w) * s;
        if (angle < 1e-6) break;
        const k = (Math.sin(angle / 2) / angle) * s;
        const [x, y, z, o] = [w[0] * k, w[1] * k, w[2] * k, Math.cos(angle / 2)];
        const [X, Y, Z, W] = q;
        q = [o * X + x * W + y * Z - z * Y, o * Y - x * Z + y * W + z * X, o * Z + x * Y - y * X + z * W, o * W - x * X - y * Y - z * Z];
        const len = Math.hypot(...q);
        q = q.map((e) => e / len);
      }
    const back = [-q[0], -q[1], -q[2], q[3]];
    for (const i of all) {
      const g = known.get(bodies[i]);
      if (g.frame !== frame) {
        g.frame = frame;
        g.home = turned(back, [pos[i * 3] - c[0], pos[i * 3 + 1] - c[1], pos[i * 3 + 2] - c[2]]).map((e, a) => e + h[a]);
      }
      g.q = q;
      const at = turned(q, [g.home[0] - h[0], g.home[1] - h[1], g.home[2] - h[2]]);
      if (own.length > 3) for (let a = 0; a < 3; a++) places[i * 3 + a] = c[a] + at[a]; // (so few: how they're turned can't be told, and they'd be pushed round for ever)
    }
  }
  return places;
}

/** Before a step of `dt` s: `bodies`, every snow grain, `radius` (half their spacing); `strength`: the knock (m/s) that breaks a bond. */
export function freeze(bodies, radius, strength, dt) {
  const n = bodies.length;
  if (!n) {
    bonds.clear();
    known.clear();
    return;
  }
  if (bodies.every((b) => b.isSleeping())) return;
  const index = new Map(bodies.map((b, i) => [b.handle, i]));
  const pos = new Float32Array(n * 3);
  const vel = new Float32Array(n * 3);
  const held = new Uint8Array(n);
  const fresh = new Uint8Array(n);
  const h = radius * 2 * REACH;
  const cells = new Map();
  const cellOf = (x, y, z) => (Math.floor(x / h) + 4096) * 67108864 + (Math.floor(y / h) + 4096) * 8192 + Math.floor(z / h) + 4096;
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    const t = b.translation();
    const v = b.linvel();
    pos.set([t.x, t.y, t.z], i * 3);
    vel.set([v.x, v.y, v.z], i * 3);
    held[i] = b.isDynamic() ? 0 : 1;
    if (!known.has(b)) fresh[i] = 1;
    const key = cellOf(t.x, t.y, t.z);
    const cell = cells.get(key);
    if (cell) cell.push(i);
    else cells.set(key, [i]);
  }
  for (const b of known.keys()) if (bodies[index.get(b.handle)] !== b) known.delete(b);

  // the lumps (union-find over the bonds): those standing
  const lump = Int32Array.from({ length: n }, (_, i) => i);
  const root = (i) => {
    while (lump[i] !== i) i = lump[i] = lump[lump[i]];
    return i;
  };
  const join = () => {
    for (let i = 0; i < n; i++) lump[i] = i;
    for (const [key, bond] of bonds) {
      const i = index.get(bond.a.handle);
      const j = index.get(bond.b.handle);
      if (i === undefined || j === undefined || bodies[i] !== bond.a || bodies[j] !== bond.b) bonds.delete(key);
      else lump[root(j)] = root(i);
    }
  };
  /** Each lump's one motion, from its grains' (a held one's: the hand's alone). root -> { n, c, v, w } */
  const motions = () => {
    const all = new Map();
    for (let i = 0; i < n; i++) {
      const r = root(i);
      let m = all.get(r);
      if (!m) all.set(r, (m = { n: 0, c: [0, 0, 0], v: [0, 0, 0], l: [0, 0, 0], I: [0, 0, 0, 0, 0, 0], held: 0, w: null }));
      if (held[i] && !m.held) Object.assign(m, { n: 0, c: [0, 0, 0], v: [0, 0, 0], held: 1 });
      if (m.held && !held[i]) continue;
      m.n++;
      for (let a = 0; a < 3; a++) {
        m.c[a] += pos[i * 3 + a];
        m.v[a] += vel[i * 3 + a];
      }
    }
    for (const m of all.values()) for (let a = 0; a < 3; a++) (m.c[a] /= m.n), (m.v[a] /= m.n);
    for (let i = 0; i < n; i++) {
      const m = all.get(root(i));
      if (m.held && !held[i]) continue;
      const x = pos[i * 3] - m.c[0];
      const y = pos[i * 3 + 1] - m.c[1];
      const z = pos[i * 3 + 2] - m.c[2];
      const l = cross(x, y, z, vel[i * 3] - m.v[0], vel[i * 3 + 1] - m.v[1], vel[i * 3 + 2] - m.v[2]);
      for (let a = 0; a < 3; a++) m.l[a] += l[a];
      const own = 0.4 * radius * radius; // (its own, so two in a line, or one, can be solved too)
      m.I[0] += y * y + z * z + own;
      m.I[1] += x * x + z * z + own;
      m.I[2] += x * x + y * y + own;
      m.I[3] -= x * y;
      m.I[4] -= x * z;
      m.I[5] -= y * z;
    }
    for (const m of all.values()) m.w = solve(m.I, m.l);
    return all;
  };
  /** Grain `i`'s velocity moving with its lump. */
  const rigid = (m, i) => {
    const t = cross(m.w[0], m.w[1], m.w[2], pos[i * 3] - m.c[0], pos[i * 3 + 1] - m.c[1], pos[i * 3 + 2] - m.c[2]);
    return [m.v[0] + t[0], m.v[1] + t[1], m.v[2] + t[2]];
  };

  // the bonds a knock has broken: their two grains knocked different ways off their lump's motion
  join();
  const was = motions();
  const chunk = new Int32Array(n); // which chunk of a lump bursting now (0: none is)
  const off = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = rigid(was.get(root(i)), i);
    for (let a = 0; a < 3; a++) off[i * 3 + a] = vel[i * 3 + a] - v[a];
  }
  for (const [key, { a, b, rest, strength: own }] of bonds) {
    const i = index.get(a.handle) * 3;
    const j = index.get(b.handle) * 3;
    const knock = Math.hypot(off[j] - off[i], off[j + 1] - off[i + 1], off[j + 2] - off[i + 2]);
    const apart = Math.hypot(pos[j] - pos[i], pos[j + 1] - pos[i + 1], pos[j + 2] - pos[i + 2]);
    if (knock > strength * own || apart > rest * PARTED || apart < rest * CRUSHED) {
      bonds.delete(key);
      known.get(a).loose = known.get(b).loose = steps + LOOSE_STEPS;
      const m = was.get(root(index.get(a.handle)));
      if (knock > (m.knock ?? 0)) m.knock = knock;
    }
  }

  const made = ++frames; // (all made now share one)
  for (let i = 0; i < n; i++) if (fresh[i]) known.set(bodies[i], { frame: made, home: [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], q: [0, 0, 0, 1], id: ++serial, at: [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], loose: 0, burst: 0 });

  const ids = bodies.map((b) => known.get(b).id);
  const loose = bodies.map((b) => known.get(b).loose > steps);
  // a lump struck hard: split in chunks (each grain with the nearest of a few of them, taken at random), flying apart
  for (const [r, m] of was) {
    if (!(m.knock > BURST) || m.held || m.n < BURST_LEAST) continue;
    const all = [];
    for (let i = 0; i < n; i++) if (root(i) === r) all.push(i);
    if (all.some((i) => known.get(bodies[i]).burst > steps)) continue;
    const seeds = Array.from({ length: Math.min(12, Math.max(2, Math.round(m.knock * CHUNKS))) }, () => all[Math.floor(Math.random() * all.length)]);
    const fly = Math.min(APART_MAX, m.knock * APART);
    for (const i of all) {
      let best = Infinity;
      for (const k of seeds) {
        const d = (pos[i * 3] - pos[k * 3]) ** 2 + (pos[i * 3 + 1] - pos[k * 3 + 1]) ** 2 + (pos[i * 3 + 2] - pos[k * 3 + 2]) ** 2;
        if (d < best) (best = d), (chunk[i] = k + 1);
      }
      const k = chunk[i] - 1;
      const x = pos[k * 3] - m.c[0];
      const z = pos[k * 3 + 2] - m.c[2];
      const out = Math.hypot(x, z) || 1;
      vel[i * 3] += (x / out) * fly;
      vel[i * 3 + 1] = Math.max(vel[i * 3 + 1], 0) + fly * HOP; // (its fall spent in the breaking)
      vel[i * 3 + 2] += (z / out) * fly;
      const g = known.get(bodies[i]);
      g.burst = steps + BURST_AGAIN;
      g.loose = steps + LOOSE_STEPS;
    }
  }
  for (const [key, { a, b }] of bonds) if (chunk[index.get(a.handle)] !== chunk[index.get(b.handle)]) bonds.delete(key);

  // those freezing together: neighbours, as they're made; after that, touching and still
  for (let i = 0; i < n; i++)
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++)
        for (let z = -1; z <= 1; z++) {
          const cell = cells.get(cellOf(pos[i * 3] + x * h, pos[i * 3 + 1] + y * h, pos[i * 3 + 2] + z * h));
          if (!cell) continue;
          for (const j of cell) {
            if (j <= i) continue;
            const d = Math.hypot(pos[j * 3] - pos[i * 3], pos[j * 3 + 1] - pos[i * 3 + 1], pos[j * 3 + 2] - pos[i * 3 + 2]);
            const both = fresh[i] && fresh[j];
            if (d > (both ? h : radius * 2 * TOUCH)) continue;
            if (!both && (loose[i] || loose[j])) continue;
            if (!both && Math.hypot(vel[j * 3] - vel[i * 3], vel[j * 3 + 1] - vel[i * 3 + 1], vel[j * 3 + 2] - vel[i * 3 + 2]) > FREEZE_SPEED) continue;
            const p = ids[i];
            const q = ids[j];
            const key = p < q ? p * 67108864 + q : q * 67108864 + p;
            if (!bonds.has(key)) bonds.set(key, { a: bodies[i], b: bodies[j], rest: d, strength: (both ? 1 : REFROZEN) * (1 + (Math.random() * 2 - 1) * SPREAD) });
          }
        }

  // each lump on as one
  join();
  const now = motions();
  const places = shapes(bodies, pos, n, root);
  const look = ++steps % SETTLE_STEPS === 0;
  for (let i = 0; i < n; i++) {
    const m = now.get(root(i));
    m.awake ||= !bodies[i].isSleeping();
    if (!look) continue;
    const g = known.get(bodies[i]);
    const at = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    m.count = (m.count ?? 0) + 1;
    m.moved = (m.moved ?? 0) + Math.hypot(at[0] - g.at[0], at[1] - g.at[1], at[2] - g.at[2]);
    g.at = at;
  }
  for (const m of now.values()) {
    m.settled = look && !m.held && m.moved / m.count < SETTLED;
    m.slow = !m.held && Math.hypot(...m.v) < SLOW;
    if (m.slow) for (let a = 0; a < 3; a++) (m.v[a] *= 1 - CALM), (m.w[a] *= 1 - CALM);
  }
  for (let i = 0; i < n; i++) {
    const m = now.get(root(i));
    const b = bodies[i];
    // (settled: asleep, all of it together, till something wakes one of its grains)
    if (held[i] || !m.awake || (m.n < 2 && !m.held && !chunk[i])) continue;
    if (m.slow) {
      const g = known.get(b);
      const off = turned([-g.q[0], -g.q[1], -g.q[2], g.q[3]], [0, 1, 2].map((a) => (pos[i * 3 + a] - places[i * 3 + a]) * GIVE));
      g.home = g.home.map((e, a) => e + off[a]);
    }
    if (m.settled) {
      b.sleep();
      continue;
    }
    const v = rigid(m, i);
    const back = [0, 1, 2].map((a) => ((places[i * 3 + a] - pos[i * 3 + a]) * HOMING) / dt);
    const k = Math.min(1, HOMING_MAX / (Math.hypot(...back) || 1));
    b.setLinvel({ x: v[0] + back[0] * k, y: v[1] + back[1] * k, z: v[2] + back[2] * k }, true);
  }
}
