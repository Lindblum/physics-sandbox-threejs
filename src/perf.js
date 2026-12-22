// The load: how much of each frame's time the page's own work takes, for Performance → Load and for
// holding back new non-rigid objects (liquids, sand, cloth, soft bodies, gases) while it's heavy.
//
// Rapier (0.12) reports no timings, so the whole frame's JavaScript is timed instead: from R3F's
// first global effect (before every useFrame, the physics steps among them) to its last (after the
// render's submitted). That's the CPU's share; the GPU's shows as frames coming late (the interval
// between them longer than the display's). Both are measured against the frame budget: the
// display's refresh (the shortest steady interval seen), or 60 Hz with VSync off (frames then come
// as fast as they're done, so the interval says nothing of the display).
//
// Heavy: the work over HEAVY_IN of the budget, or frames late, for ENTER_S; light again once
// under HEAVY_OUT, on time, for LEAVE_S (so it doesn't flicker on a passing spike).

import { addAfterEffect, addEffect } from '@react-three/fiber';

/** The non-rigid kinds (see materials.js materialKind) held back while heavy. Jiggle is a rigid body that wobbles, cheap: not held back. */
export const THROTTLED_KINDS = ['soft', 'fluid', 'cloth', 'grains', 'particle'];

const SMOOTH = 0.05; // each frame's share of the running averages (about the last 20 frames)
const HEAVY_IN = 0.7; // the work's share of the budget that makes it heavy...
const HEAVY_OUT = 0.5; // ...and that it must fall under to be light again
const LATE = 1.25; // frames this much longer than the budget, on average: late (the GPU, or a long frame)
const ENTER_S = 1;
const LEAVE_S = 3;
const NOTIFY_S = 0.5; // the readout's updated at most this often
const MIN_BUDGET = 1000 / 240;
const MAX_BUDGET = 1000 / 30;
const SAMPLES = 120; // intervals kept for the refresh's estimate

const state = {
  cpuMs: 0, // the work per frame (ms, averaged)
  frameMs: 1000 / 60, // the interval between frames (ms, averaged)
  budgetMs: 1000 / 60,
  heavy: false,
};
let vsync = true;
let watched = false; // the readout's on show: its steps sent (else only heavy / light, so the app isn't drawn again for nothing)
let start = 0;
let last = 0;
let since = 0; // s the heavy / light condition has held against the state
let notified = 0;
const intervals = [];
let frames = 0;
let snapshot = { load: 0, heavy: false, cpuMs: 0, frameMs: 1000 / 60, budgetMs: 1000 / 60 };
const listeners = new Set();

/** Options → Display → VSync: off, the budget's 60 Hz's. */
export function setPerfVSync(on) {
  vsync = on;
}

/** Performance → Load on show (its group open): every step of the load notified, not only heavy / light. */
export function setPerfWatched(on) {
  watched = on;
}

/** The load now: { load (the work's share of the budget, 0.05 steps), heavy, cpuMs, frameMs, budgetMs }; the same object until it changes. */
export const getPerf = () => snapshot;

/** Calls `listener` when getPerf changes (at most twice a second). Returns the undo. */
export function subscribePerf(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The display's frame interval: the 10th percentile of those seen lately (late frames don't pull it longer). */
function refreshMs() {
  const sorted = [...intervals].sort((a, b) => a - b);
  return Math.min(MAX_BUDGET, Math.max(MIN_BUDGET, sorted[Math.floor(sorted.length * 0.1)] ?? 1000 / 60));
}

let installed = false;
/** Starts measuring (once). */
export function startPerf() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  addEffect((t) => {
    start = performance.now();
    if (last) {
      const dt = t - last;
      // (a hidden tab's or a paused loop's gap isn't a frame)
      if (dt > 0 && dt < 250) {
        state.frameMs += (dt - state.frameMs) * SMOOTH;
        intervals.push(dt);
        if (intervals.length > SAMPLES) intervals.shift();
      }
    }
    last = t;
  });
  addAfterEffect(() => {
    const now = performance.now();
    state.cpuMs += (now - start - state.cpuMs) * SMOOTH;
    if (++frames % 30 === 0) state.budgetMs = vsync ? refreshMs() : 1000 / 60;
    const load = state.cpuMs / state.budgetMs;
    const late = state.frameMs > state.budgetMs * LATE;
    const dt = Math.min(0.25, state.frameMs / 1000);
    const flip = state.heavy ? load < HEAVY_OUT && !late : load > HEAVY_IN || late;
    since = flip ? since + dt : 0;
    if (since >= (state.heavy ? LEAVE_S : ENTER_S)) {
      state.heavy = !state.heavy;
      since = 0;
    }
    const nowS = now / 1000;
    const stepped = Math.round(load * 20) / 20;
    if (state.heavy !== snapshot.heavy || (watched && stepped !== snapshot.load && nowS - notified >= NOTIFY_S)) {
      notified = nowS;
      snapshot = { load: stepped, heavy: state.heavy, cpuMs: state.cpuMs, frameMs: state.frameMs, budgetMs: state.budgetMs };
      listeners.forEach((l) => l());
    }
  });
}
