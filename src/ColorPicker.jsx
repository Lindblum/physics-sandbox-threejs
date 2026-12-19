import { useEffect, useRef, useSyncExternalStore } from 'react';
import { playTick } from './sound.js';

/**
 * The Color tool's colour picker, ours rather than the browser's (whose picker no gamepad can work).
 * A saturation / brightness square, a hue bar beneath it, the colour before and the new one, and
 * Random, Cancel and OK. Mouse: drag in the square or the bar. Gamepad (Gamepad.jsx): the left
 * stick moves round the square (the D-pad in small steps), the right stick along the hue bar,
 * A accepts, B cancels, X picks a colour at random. Keyboard: Enter accepts, Escape cancels.
 * A click outside it cancels. Opened by the Color tool's colour, and on taking the tool up.
 */

let picker = null; // open: { h (0–360), s, v (0–1), from (the colour it opened on) }
let commit = null; // what OK does with the colour (App's)
const listeners = new Set();
const emit = () => listeners.forEach((f) => f());

export const getPicker = () => picker;
export const subscribePicker = (f) => (listeners.add(f), () => listeners.delete(f));

/** The picker opened on colour `hex`. */
export function openPicker(hex) {
  picker = { ...hexToHsv(hex), from: hex };
  emit();
}

/** The picker's colour changed: `change(picker)` gives the new { h, s, v } (any of them). */
export function adjustPicker(change) {
  if (!picker) return;
  picker = { ...picker, ...change(picker) };
  emit();
}

/** OK: the colour taken, the picker closed. */
export function acceptPicker() {
  if (!picker) return;
  const hex = hsvToHex(picker);
  picker = null;
  emit();
  commit?.(hex);
}

/** Cancel: the picker closed, the colour as it was. */
export function cancelPicker() {
  if (!picker) return;
  picker = null;
  emit();
}

/** Random: a colour at random (bright enough to see, never grey), not yet taken. */
export function randomPicker() {
  adjustPicker(() => ({ h: Math.random() * 360, s: 0.35 + Math.random() * 0.65, v: 0.45 + Math.random() * 0.55 }));
}

const clamp01 = (x) => Math.min(1, Math.max(0, x));

function hexToHsv(hex) {
  const n = parseInt(/^#[0-9a-f]{6}$/i.test(hex ?? '') ? hex.slice(1) : 'ffffff', 16);
  const r = (n >> 16) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: max ? d / max : 0, v: max };
}

export function hsvToHex({ h, s, v }) {
  const f = (k) => {
    const x = (k + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(x, 4 - x, 1))) * 255);
  };
  return `#${[f(5), f(3), f(1)].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** Dragging in element `ref`: `set(x, y)` with where the pointer is across and down it (0–1). */
function dragIn(ref, set) {
  return (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = ref.current;
    el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const r = el.getBoundingClientRect();
      set(clamp01((ev.clientX - r.left) / r.width), clamp01((ev.clientY - r.top) / r.height));
    };
    move(e);
    el.onpointermove = move;
    el.onpointerup = el.onpointercancel = () => {
      el.onpointermove = el.onpointerup = el.onpointercancel = null;
    };
  };
}

/** The picker, while open (`onPick(hex)`: OK's colour). */
export function ColorPicker({ onPick }) {
  const p = useSyncExternalStore(subscribePicker, getPicker);
  const square = useRef(null);
  const bar = useRef(null);
  commit = onPick;
  const open = Boolean(p);

  // Enter: OK; Escape: Cancel (caught first, so Escape doesn't close a panel too)
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Enter') acceptPicker();
      else cancelPicker();
      playTick();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  if (!p) return null;
  const hex = hsvToHex(p);
  const press = (f) => () => {
    f();
    playTick();
  };
  return (
    <div
      className="color-picker-backdrop"
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget) return;
        cancelPicker();
        playTick();
      }}
    >
      <div className="color-picker" role="dialog" aria-label="Choose a colour">
        <div
          ref={square}
          className="cp-square"
          style={{ backgroundColor: `hsl(${p.h} 100% 50%)` }}
          onPointerDown={dragIn(square, (x, y) => adjustPicker(() => ({ s: x, v: 1 - y })))}
          title="Saturation (across) and brightness (up). Gamepad: the left stick"
        >
          <span className="cp-knob" style={{ left: `${p.s * 100}%`, top: `${(1 - p.v) * 100}%`, backgroundColor: hex }} />
        </div>
        <div ref={bar} className="cp-hue" onPointerDown={dragIn(bar, (x) => adjustPicker(() => ({ h: Math.min(x * 360, 359.9) })))} title="Hue. Gamepad: the right stick">
          <span className="cp-knob" style={{ left: `${(p.h / 360) * 100}%`, top: '50%', backgroundColor: `hsl(${p.h} 100% 50%)` }} />
        </div>
        <div className="cp-row">
          <span className="cp-swatch" style={{ backgroundColor: p.from }} title="Before" />
          <span className="cp-swatch" style={{ backgroundColor: hex }} title="New" />
          <span className="cp-hex">{hex.toUpperCase()}</span>
        </div>
        <div className="cp-buttons">
          <button type="button" className="menu-btn" onClick={press(randomPicker)} title="A colour at random (gamepad: X)">
            Random
          </button>
          <button type="button" className="menu-btn" onClick={press(cancelPicker)} title="The colour as it was (Escape; gamepad: B)">
            Cancel
          </button>
          <button type="button" className="menu-btn" onClick={press(acceptPicker)} title="Paint with this colour (Enter; gamepad: A)">
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
