// Gravel and snow (see Fluids.jsx) at rest: a heap's grains jostle each other a little for ever (snow's lumps, each
// pressing back into shape against the next, squirm), so the engine never puts them to sleep by itself, and a heap
// lying still costs as much as one pouring. So every LOOK_S each heap (grains touching, whichever pours they're of) is
// looked at, and one that's hardly moved since is put to sleep, all of it together (a grain awake in it would wake the
// rest), till something touches it. The longer it's been slow, the more it may still be moving and be stopped.

const LOOK_S = 1 / 3; // s
const STILL = 0.0008; // m: a heap whose grains have moved no more than this since the last look, on average, is at rest...
const PATIENCE = 8; // ...or up to this many times as much, twice as much at each look it's been no faster than that
const STRAY = 0.02; // m: ...but none of them more than this
const TOUCHING = 1.15; // × two radii: grains this near are of one heap

const seen = new WeakMap(); // grain (body) -> { at: where it was at the last look, slow: how many looks its heap's been slow for }
let since = 0;

/** Before a step of `dt` s: `pours`, those of gravel and snow ({ bodies, radius }). */
export function settle(pours, dt) {
  since += dt;
  if (since < LOOK_S - 1e-6) return;
  since = 0;
  if (pours.every((p) => p.bodies.every((b) => b.isSleeping()))) return;
  const grains = pours.flatMap((p) => p.bodies.map((body) => ({ body, r: p.radius, at: body.translation() })));
  const heap = grains.map((_, i) => i);
  const root = (i) => {
    while (heap[i] !== i) i = heap[i] = heap[heap[i]];
    return i;
  };
  const size = 2 * TOUCHING * Math.max(...pours.map((p) => p.radius));
  const cells = new Map();
  const key = (x, y, z) => `${x},${y},${z}`;
  grains.forEach(({ at, r }, i) => {
    const [x, y, z] = [at.x, at.y, at.z].map((v) => Math.floor(v / size));
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let c = -1; c <= 1; c++)
          for (const j of cells.get(key(x + a, y + b, z + c)) ?? []) {
            const o = grains[j];
            if (Math.hypot(o.at.x - at.x, o.at.y - at.y, o.at.z - at.z) < (o.r + r) * TOUCHING) heap[root(j)] = root(i);
          }
    const own = key(x, y, z);
    if (cells.has(own)) cells.get(own).push(i);
    else cells.set(own, [i]);
  });
  const heaps = new Map();
  grains.forEach(({ body, at }, i) => {
    const h = heaps.get(root(i)) ?? { bodies: [], sum: 0, most: 0, slow: Infinity, awake: false };
    heaps.set(root(i), h);
    const was = seen.get(body);
    const moved = was && body.isDynamic() ? Math.hypot(at.x - was.at.x, at.y - was.at.y, at.z - was.at.z) : Infinity; // (held, or just made: not at rest)
    seen.set(body, { at, slow: 0 });
    h.slow = Math.min(h.slow, was?.slow ?? 0);
    h.bodies.push(body);
    h.sum += moved;
    h.most = Math.max(h.most, moved);
    h.awake ||= !body.isSleeping();
  });
  for (const h of heaps.values()) {
    const moved = h.sum / h.bodies.length;
    if (!(moved < STILL * PATIENCE && h.most < STRAY)) continue;
    const rest = h.awake && moved < STILL * Math.min(PATIENCE, 2 ** h.slow);
    for (const b of h.bodies) {
      seen.get(b).slow = h.slow + 1; // (kept while it sleeps: woken by a touch that hardly moves it, it's soon asleep again)
      if (rest) b.sleep();
    }
  }
}
