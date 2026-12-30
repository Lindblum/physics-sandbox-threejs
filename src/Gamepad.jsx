import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { attach, attachTarget, attachingId, stopAttach } from './Attach.jsx';
import { PERFORMANCE_TOGGLE } from './perf.js';
import { MENU_TOGGLE, TOOLS_TOGGLE, TOOL_PREFIX, focusables, gridStep, slideEndId, slideId } from './menu.js';
import { placeIn, trailOf } from './keepPlace.js';
import { playTick, wakeSound } from './sound.js';
import { flashLocked } from './Physics.jsx';
import { takeGyro } from './gyro.js';
import { cameraPanelOpen, setMenuFocus } from './menuFocus.js';
import { axisLock, axisSpace, axisStretch, cycleAxisLock, gizmoMode } from './Gizmo.jsx';
import { closeTransformMenu } from './transformMenu.js';
import { acceptPicker, adjustPicker, cancelPicker, getPicker, randomPicker } from './ColorPicker.jsx';
import { cameraBounds } from './CameraBounds.jsx';
import { unleaned } from './HeadCamera.jsx';
import { chosenPads } from './gamepads.js';
import { grainHolds, moveGrains, nearestGrain, pourAnchor, pourCentre, pours, releaseGrains, takeGrains, takeWholePour } from './grains.js';

// A gamepad, windowed (standard mapping; in XR the controllers are the gamepads, see Grab.jsx):
//
// - Select in hand: A selects the object under the reticle (the middle of the screen, Reticle.jsx),
//   or another one, while one is selected.
// - The D-pad's up / down: a selected object raised / lowered; nothing selected, you.
// - Nothing selected: the left stick moves you about (level, the way you face), the right looks
//   round (turns the view where it stands). Held in (L3): twice as fast (an object being moved, too).
// - Select's object selected: the left stick moves it (level, as you face); the right turns it
//   as the view orbits (across: about the world's up; up / down: about the screen's across),
//   LT shrinks it and RT grows it. R3 limits that to one of its axes (the frame's: all, X, Y, Z in
//   turn; the others greyed, see Gizmo.jsx): LT / RT then stretch it along that axis, and the right
//   stick turns it about it. It's held while they're used, and let go still when they've
//   rested a moment: its new size is its own then (its collider too). B lets go of the selection.
// - Add Object (or Paste) in hand: A makes one where its wireframe is (straight ahead of the middle
//   of the screen, Scene.jsx's PadPreview).
// - Another tool than Select (Add Object, …): B puts it down, back to Select.
// - A otherwise (nothing selected, no object under the reticle, nothing to place) steps into the Edit panel (opening it): the D-pad or the left stick
//   steps up and down through it (left / right set a slider), A presses what's lit, B goes up a
//   level (closes the dropdown it's in), and from the top level, back out.
// - Controls → Gyro Turning: turning the pad itself does what the right stick does just then (gyro.js, gyroUse; not in
//   menus): looks round, so the reticle aims with it; in orbit mode, or Select held, orbits; an object selected, turns
//   it, as if it were the pad in your hands.
// - X: an object selected, the Object menu beside it; nothing selected, the Edit panel opened and stepped into;
//   pressed again (either open), it closes.
// - Start opens Options and steps into it (worked as the Edit panel is), from anything; pressed
//   again (Options open), it closes Options.
// - A click in a panel gives it the focus too (the screen dimmed, gamepad or not; the pad then steps
//   on from the item clicked); a click outside the panels, or the panel closing, takes it away.

const DEAD_ZONE = 0.15;
const TRIGGER_DEAD = 0.05;
const MOVE_SPEED = 1.5; // m/s at full tilt: you
const SPRINT = 2; // L3 held: moving this many times as fast (you, or what you're moving)
const LOOK_RATE = 1.5; // radians per second at full tilt
const PITCH_LIMIT = 0.05; // radians: the view looks no nearer straight up or down than this
const OBJECT_SPEED = 0.75; // m/s at full tilt: a selected object
const OBJECT_TURN = 2.5; // radians per second at full tilt
const GROW_RATE = 1; // per second at full pull, its size × e
const SIZE = { min: 0.2, max: 10 }; // how much one holding shrinks or grows it

/** Add Object's (and Paste's) size before it's put down: LT / RT shrink and grow its wireframe (Scene.jsx's PadPreview makes it so). */
export const placeSize = { k: 1, tool: null };
const REST_S = 0.3; // the sticks and triggers at rest this long: let go
// the gyro turning an object: a hand's never quite still, so it starts with a real turn of the pad and stops once it's held still
// (else the object would hang in the air, held, as long as it's selected)
const GYRO_START = 8; // degrees a second: this fast, it starts...
const GYRO_STILL = 3; // ...under this for REST_S, it stops
const GYRO_TAP = 5; // degrees turned with Select held: that was orbiting, not a tap
const MENU_TILT = 0.6; // a stick tilted this far steps (as Grab.jsx's)...
const MENU_REPEAT = [0.4, 0.12]; // ...again after this long held, then this often
const PICK_SV_RATE = 0.8; // the colour picker: across its square per second at full tilt (left stick)...
const PICK_HUE_RATE = 180; // ...and degrees of hue per second (right stick)
const PICK_STEP = 0.02; // ...and a D-pad press's step across the square
const PAD = 'pad'; // who holds an object the gamepad moves (see Holds)
// the standard mapping's buttons
const BUTTON = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  view: 8,
  start: 9,
  L3: 10,
  R3: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
};

/** Controls → Gyro Turning, as App.jsx last drew it: { on (and a gyro found, windowed), sensitivity }. */
export const gyroUse = { on: false, sensitivity: 1 };
/** Controls → Orbit: Object (`on`), else User: the right stick (and the mouse's right drag) orbits round the selected
 *  object (none: the scene's middle) instead of looking round. R3 (outside Grab / Scale / Rotate) or a tap of Select
 *  switches it, as the menu's toggle does (`toggle`, set by App.jsx: the setting, saved). Shown on the active label. */
export const orbitMode = {
  on: false,
  toggle() {
    this.on = !this.on;
  },
};

/**
 * Where the gamepad has stepped into a panel: { active, panel ('tools': the Edit panel, or 'options'), id } (id null: its first item).
 * `clicked`: a click in the panel gave it the focus (kept with no gamepad connected, the rest of the screen dimmed all the same).
 */
export const padMenu = { active: false, panel: 'tools', id: null, clicked: false, auto: null };

/** The menu focus given up (the screen undimmed). */
function unfocus() {
  padMenu.active = false;
  padMenu.clicked = false;
  padMenu.auto = null;
  light(null);
}

/**
 * Panel `panel`'s item `id` given the controls' focus (the screen dimmed, the item lit), as a click
 * there would, gamepad or not. `auto`: the tool that gave it (Set Material), whose focus goes when
 * another tool's taken up.
 */
export function focusMenu(panel, id, auto = null) {
  if (padMenu.active && padMenu.panel !== panel) light(null);
  Object.assign(padMenu, { active: true, panel, id, clicked: true, auto });
  light(id, panel);
}

const shaped = (v) => (Math.abs(v) < DEAD_ZONE ? 0 : (v - Math.sign(v) * DEAD_ZONE) / (1 - DEAD_ZONE));

let activeIndex = null; // the pad last used (its index in getGamepads())

/** Whether a pad's being used: a button pressed, or a stick pushed past half way. */
const inUse = (p) => p.buttons.some((b) => b.pressed) || p.axes.some((v) => Math.abs(v) > 0.5);

/**
 * The pad last used, read: with more than one connected (an Xbox pad plugged in and a DualShock
 * over Bluetooth, say), whichever was last touched works the controls; until one is, the first
 * (standard mapping preferred). As earth-threejs's gamepad.js. `switched`: it's just taken over
 * (its buttons held then aren't fresh presses).
 */
function readPad() {
  const pads = chosenPads();
  const used = pads.find((p) => p.index !== activeIndex && inUse(p));
  let switched = false;
  if (used) {
    switched = activeIndex != null;
    activeIndex = used.index;
  }
  let pad = pads.find((p) => p.index === activeIndex);
  if (!pad) {
    pad = pads.find((p) => p.mapping === 'standard') ?? pads[0];
    activeIndex = pad?.index ?? null;
  }
  if (!pad) return null;
  const value = (i) => pad.buttons[i]?.value ?? 0;
  const pressed = (i) => Boolean(pad.buttons[i]?.pressed);
  return {
    switched,
    anyButton: pad.buttons.some((b) => b.pressed),
    ls: { x: shaped(pad.axes[0] ?? 0), y: shaped(pad.axes[1] ?? 0) },
    rs: { x: shaped(pad.axes[2] ?? 0), y: shaped(pad.axes[3] ?? 0) },
    lt: value(BUTTON.LT) > TRIGGER_DEAD ? value(BUTTON.LT) : 0,
    rt: value(BUTTON.RT) > TRIGGER_DEAD ? value(BUTTON.RT) : 0,
    A: pressed(BUTTON.A),
    B: pressed(BUTTON.B),
    X: pressed(BUTTON.X),
    Y: pressed(BUTTON.Y),
    LB: pressed(BUTTON.LB),
    RB: pressed(BUTTON.RB),
    L3: pressed(BUTTON.L3),
    R3: pressed(BUTTON.R3),
    view: pressed(BUTTON.view),
    start: pressed(BUTTON.start),
    up: pressed(BUTTON.up),
    down: pressed(BUTTON.down),
    left: pressed(BUTTON.left),
    right: pressed(BUTTON.right),
  };
}

/** The windowed panel `panel`'s element: Options on the left, the Edit panel on the right, the Object menu by its object. */
const stackOf = (panel) => (panel === 'transform' ? '.hud-context' : panel === 'options' ? '.hud-stack:not(.hud-stack-right):not(.hud-context)' : '.hud-stack-right');

/** For focusables: how many columns list `listId` of windowed panel `panel` is drawn in now (null: not drawn). */
const colsIn = (panel) => (listId) => {
  const el = document.querySelector(`${stackOf(panel)} [data-flow="${CSS.escape(listId)}"]`);
  return el ? getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length || null : null;
};

/** Panel `panel`'s control `id` lit (null: none), in the windowed panel (both copies, in 3D: SBS). */
function light(id, panel = 'tools') {
  document.body.classList.toggle('menu-focus', padMenu.active || cameraPanelOpen()); // (the rest of the screen dimmed: see styles.css)
  setMenuFocus('pad', padMenu.active); // (the simulation paused meanwhile: App.jsx)
  for (const el of document.querySelectorAll('[data-pad-focus]')) if (el.dataset.menuId !== id) delete el.dataset.padFocus;
  if (id == null) return;
  const stack = stackOf(panel);
  for (const el of document.querySelectorAll(`${stack} [data-menu-id="${CSS.escape(id)}"]`)) {
    if (el.dataset.padFocus) continue;
    el.dataset.padFocus = '1';
    el.scrollIntoView({ block: 'nearest' });
  }
}

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _offset = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _move = new THREE.Vector3();
const _turnAxis = new THREE.Vector3();
const _turnQ = new THREE.Quaternion();

/**
 * Turns object `id`, held by `by`, as the view orbits (an orbit-rotation): `yaw` radians about the world's
 * up, `pitch` about the camera's right, round its middle. Its turn is held where it's put.
 */
export function turnHeld(holds, id, by, camera, yaw, pitch) {
  const h = holds.map.get(id);
  if (!h || h.by !== by) return;
  const q = h.quaternion.clone();
  if (yaw) q.premultiply(_turnQ.setFromAxisAngle(_turnAxis.set(0, 1, 0), yaw));
  if (pitch) q.premultiply(_turnQ.setFromAxisAngle(_turnAxis.set(1, 0, 0).applyQuaternion(camera.quaternion), pitch));
  holds.move(id, by, h.position, q);
}

const _orbitPivot = new THREE.Vector3();
const _orbitQ = new THREE.Quaternion();
const _orbitAxis = new THREE.Vector3();
const _orbitUp = new THREE.Vector3(0, 1, 0);
const ORBIT_PITCH_LIMIT = 0.05; // radians: the camera no nearer straight above or below the object than this

/** The middle of object `id` (rigid, in `registry`, or a pour's), into `out`; null when nothing's selected or it's gone. */
export function selectedCentre(id, registry, out) {
  if (id == null) return null;
  const mesh = registry.get(id)?.mesh.current;
  if (mesh) return mesh.getWorldPosition(out);
  return pours.get(id)?.bodies.length ? pourCentre(id, out) : null;
}

/** The camera, and the point `controls` look at, swung round `pivot`: `yaw` radians about the world's up, `pitch` about the screen's across. */
export function orbitAbout(camera, controls, pivot, yaw, pitch) {
  const swing = (q) => {
    camera.position.sub(pivot).applyQuaternion(q).add(pivot);
    controls.target.sub(pivot).applyQuaternion(q).add(pivot);
  };
  if (yaw) swing(_orbitQ.setFromAxisAngle(_orbitUp, yaw));
  if (pitch) {
    const offset = _orbitAxis.subVectors(camera.position, pivot);
    const angle = offset.angleTo(_orbitUp); // (from straight above)
    const turned = THREE.MathUtils.clamp(angle - pitch, ORBIT_PITCH_LIMIT, Math.PI - ORBIT_PITCH_LIMIT);
    const across = new THREE.Vector3().crossVectors(_orbitUp, offset);
    if (across.lengthSq() < 1e-8) across.setFromMatrixColumn(camera.matrixWorld, 0).setY(0); // (straight above or below it, as at the start: about the screen's across)
    across.normalize();
    if (across.lengthSq() > 0) swing(_orbitQ.setFromAxisAngle(across, turned - angle));
  }
}

/**
 * The view turned where it stands: `yaw` radians to the left, `pitch` up (kept short of straight
 * up and down), the point looked at (`controls.target`) turned about the camera.
 */
export function look(camera, controls, yaw, pitch) {
  _offset.subVectors(controls.target, camera.position);
  if (yaw) _offset.applyQuaternion(_q.setFromAxisAngle(_up, yaw));
  if (pitch) {
    const angle = _offset.angleTo(_up); // (from straight up)
    const turned = THREE.MathUtils.clamp(angle - pitch, PITCH_LIMIT, Math.PI - PITCH_LIMIT);
    levelAxes(camera);
    _offset.applyQuaternion(_q.setFromAxisAngle(_right, angle - turned));
  }
  controls.target.copy(camera.position).add(_offset);
}

/** Object `id`, held by `by`, turned `angle` radians about axis `axis` (0 X, 1 Y, 2 Z: its own, or the world's with Transform Axes Global), round its middle. */
function turnHeldAbout(holds, id, by, axis, angle) {
  const h = holds.map.get(id);
  if (!h || h.by !== by || !angle) return;
  _turnAxis.set(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0);
  _turnQ.setFromAxisAngle(_turnAxis, angle);
  holds.move(id, by, h.position, axisSpace.global ? _turnQ.clone().multiply(h.quaternion) : h.quaternion.clone().multiply(_turnQ));
}

/**
 * How far the right stick `rs` turns an object about its locked axis `axis` (its own, turned `q`, or the world's
 * with Transform Axes Global), -1–1: as the turn the stick asks for, seen from the camera (its side facing you
 * moved the way the stick's pushed), shares that axis; an axis pointing at you takes the stick's left / right
 * as clockwise / anticlockwise.
 */
function lockedTurn(camera, axis, q, rs) {
  const along = _lockAxis.set(0, 0, 0).setComponent(axis, 1);
  if (!axisSpace.global) along.applyQuaternion(q);
  const toCamera = _lockView.set(0, 0, 1).applyQuaternion(camera.quaternion);
  const push = _lockPush.set(rs.x, -rs.y, 0).applyQuaternion(camera.quaternion); // (the stick's way, on the screen)
  return _lockPush.crossVectors(toCamera, push).dot(along) - toCamera.dot(along) * rs.x;
}
/** The gyro's turn (`twist`: { yaw, pitch } radians) about the locked axis `axis` (as lockedTurn): the share of it that's about that axis. */
function lockedTwist(camera, axis, q, twist) {
  const along = _lockAxis.set(0, 0, 0).setComponent(axis, 1);
  if (!axisSpace.global) along.applyQuaternion(q);
  return twist.yaw * along.y + twist.pitch * _lockView.set(1, 0, 0).applyQuaternion(camera.quaternion).dot(along);
}
const _lockAxis = new THREE.Vector3();
const _lockView = new THREE.Vector3();
const _lockPush = new THREE.Vector3();

/** The resizing matrix (a Matrix3) `start` × `size`: all of it, or along axis `axis` alone (null: all; its own, or the world's with Transform Axes Global, for an object turned `q`). */
function sized(start, size, axis, q) {
  if (axis == null) return start.clone().multiplyScalar(size);
  return axisStretch(axis, size, q).multiply(start);
}

/** The way the camera faces, level, and its right: into `_forward`, `_right`. */
function levelAxes(camera) {
  camera.getWorldDirection(_forward);
  _forward.y = 0;
  if (_forward.lengthSq() < 1e-8) _forward.set(0, 0, -1).applyQuaternion(camera.quaternion).setY(0);
  _forward.normalize();
  _right.crossVectors(_forward, _up).normalize();
}

/**
 * The gamepad, windowed (`enabled`). `selected` / `setSelected`: Select's object
 * (`tool` 'select' only); `registry`, `holds`: the objects; `onResize(id, transform)`
 * keeps a new size; `aimed` (a ref): the mesh under the select reticle; `place` (a ref): a function
 * making Add Object's (or Paste's) where its wireframe is, or null. `options`: Options' template. `tools`: the Edit panel's
 * template, `onSelect(id)` its buttons.
 */
export function GamepadControls({ enabled, tool, selected, setSelected, registry, holds, onResize, onResizePour, aimed, place, options, tools, transform, onTransform, onSelect, onPaint, onCopy, onRematerial, onDelete }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls);
  const was = useRef({}); // the buttons last frame
  const viewOrbit = useRef(false); // Select held: has the right stick orbited (then letting go doesn't switch the axes)
  const viewGyro = useRef(0); // ...and the degrees the gyro's orbited meanwhile
  const gyroTurn = useRef({ on: false, rest: 0 }); // the gyro's turning the selected object (GYRO_START, GYRO_STILL)
  const steps = useRef({});
  const hold = useRef(null); // { id, start (Matrix3), size, rest }; grains or cloth: { id, grains: true, point, turn, rest }
  const sliding = useRef(null);
  const wasOpen = useRef({}); // the panels open last frame: { tools, options }
  const hadTools = useRef(false); // the Edit panel had the focus last frame

  // Options open as the page starts: it has the focus (the simulation paused, the rest dimmed) until it's closed or a click is elsewhere
  // (and on leaving XR with it open; run again, not once by a ref, as React's dev double-mount's cleanup below unfocuses)
  useEffect(() => {
    if (enabled && options?.open && !padMenu.active) focusMenu('options', MENU_TOGGLE);
  }, [enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  // a click (or tap) in a panel gives it the controls' focus, the item clicked lit for the gamepad; one outside the panels takes it away
  useEffect(() => {
    if (!enabled) return;
    const onDown = (e) => {
      if (e.target instanceof Element && e.target.closest('[data-panel="performance"]')) return; // (it never takes the focus, nor from another menu: opened and closed without pausing)
      const stack = e.target instanceof Element && e.target.closest('.hud-stack');
      if (!stack) {
        if (padMenu.active) unfocus();
        return;
      }
      const panel = stack.classList.contains('hud-context') ? 'transform' : stack.classList.contains('hud-stack-right') ? 'tools' : 'options';
      const id = e.target.closest('[data-menu-id]')?.dataset.menuId ?? null;
      if (padMenu.active && padMenu.panel !== panel) light(null); // (the other panel's lit item put out)
      Object.assign(padMenu, { active: true, panel, id, clicked: true, auto: null });
      document.body.classList.add('menu-focus');
      setMenuFocus('pad', true); // (paused with the dimming, at once: not only once the gamepad lights something)
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      if (padMenu.active) unfocus();
    };
  }, [enabled]);

  /** The held object let go, still, keeping its new size. */
  const letGo = () => {
    const h = hold.current;
    hold.current = null;
    if (!h) return;
    if (h.grains) {
      if (grainHolds.get(PAD)?.id === h.id) releaseGrains(PAD, h.whole); // (a handful let go, as the mouse's; all of it, left where it is)
      const pour = pours.get(h.id);
      if (pour) delete pour.preview;
      if (h.size !== 1) onResizePour?.(h.id, h.size); // (made again at its new size)
      return;
    }
    if (h.size !== 1) {
      const t = sized(h.start, h.size, h.axis, holds.map.get(h.id)?.quaternion ?? new THREE.Quaternion()).elements;
      onResize(h.id, t.every((x, i) => Math.abs(x - (i % 4 === 0 ? 1 : 0)) < 1e-4) ? undefined : [...t]);
    }
    holds.release(h.id, PAD, true);
  };

  /** The object under the select reticle (its id), Select, Color, Copy, Delete or Set Material in hand (grains and cloth too); else null. */
  const aimedId = () => {
    const mesh = tool === 'select' ? aimed?.current : null;
    if (mesh) for (const [key, e] of registry) if (e.mesh.current === mesh) return key;
    return mesh?.userData.pourId ?? null; // (grains and cloth: painted or selected too)
  };

  useFrame((state, dt) => {
    if (import.meta.env.DEV) window.__camera = camera; // (for tests)
    // the item with the focus lit once it's drawn (a panel opened with its focus, as the Object menu by X, is drawn a frame later)
    if (padMenu.active && padMenu.id != null && !document.querySelector(`${stackOf(padMenu.panel)} [data-pad-focus]`)) light(padMenu.id, padMenu.panel);
    // the focused panel closed (its toggle clicked, Escape, …): the focus goes with it
    const open = { tools: Boolean(tools?.open), options: Boolean(options?.open), transform: Boolean(transform) };
    if (padMenu.active && wasOpen.current[padMenu.panel] && !open[padMenu.panel]) unfocus();
    wasOpen.current = open;
    // the Edit panel open only while it has the focus: the focus leaving it (B out of it, a click elsewhere, another
    // panel taking it, …) collapses it, gamepad or not
    const toolsFocused = padMenu.active && padMenu.panel === 'tools';
    if (hadTools.current && !toolsFocused && open.tools) onSelect(TOOLS_TOGGLE);
    hadTools.current = toolsFocused;
    // Controls → Gyro Turning: the degrees the pad's turned since last frame (taken every frame, so none pile up while it's off)
    // (yaw +: turned left; pitch +: up). It does what the right stick does just then: looks round, orbits, or turns the selected object
    const gyro = takeGyro();
    const target = tool === 'select' && selected != null && (registry.has(selected) || pours.has(selected)) ? selected : null;
    const gyroGoes = gyroUse.on && enabled && controls && !padMenu.active && !getPicker();
    const gyroTurns = gyroGoes && target != null && !orbitMode.on && !was.current.view && was.current.A !== undefined; // (a gamepad read last frame: it holds the object)
    let twist = null; // the selected object's turn by the gyro this frame, in radians (done below, where the stick's is)
    if (gyroTurns) {
      const g = gyroTurn.current;
      const rate = Math.hypot(gyro.yaw, gyro.pitch) / Math.max(dt, 1e-3);
      if (rate > GYRO_START) Object.assign(g, { on: true, rest: 0 });
      else g.rest = rate > GYRO_STILL ? 0 : g.rest + dt;
      if (g.rest >= REST_S) g.on = false;
      const k = gyroUse.sensitivity * THREE.MathUtils.DEG2RAD;
      if (g.on) twist = { yaw: gyro.yaw * k, pitch: gyro.pitch * k };
    } else gyroTurn.current.on = false;
    if (gyroGoes && !gyroTurns && (gyro.yaw || gyro.pitch)) {
      const k = gyroUse.sensitivity * THREE.MathUtils.DEG2RAD;
      if (orbitMode.on || was.current.view) {
        const pivot = (target != null && selectedCentre(target, registry, _orbitPivot)) || _orbitPivot.set(0, 0, 0);
        orbitAbout(camera, controls, pivot, gyro.yaw * k, -gyro.pitch * k); // (as the stick: right, the view swings right)
        controls.update();
        if (was.current.view && (viewGyro.current += Math.hypot(gyro.yaw, gyro.pitch)) > GYRO_TAP) viewOrbit.current = true;
      } else
        unleaned(camera, () => {
          look(camera, controls, gyro.yaw * k, gyro.pitch * k);
          controls.update();
        });
    }
    if (enabled && cameraPanelOpen()) {
      // (the Camera Tracking panel reads the pad itself; what's held as it closes, its B, isn't pressed then)
      letGo();
      was.current = { ...readPad() };
      return;
    }
    const pad = enabled ? readPad() : null;
    if (!pad) {
      letGo();
      if (padMenu.active && (!enabled || !padMenu.clicked)) unfocus(); // (a click's focus kept without a gamepad)
      was.current = {};
      return;
    }
    // another pad taken over: what it holds down already isn't pressed now
    if (pad.switched) was.current = { A: pad.A, B: pad.B, X: pad.X, Y: pad.Y, LB: pad.LB, RB: pad.RB, R3: pad.R3, view: pad.view, start: pad.start, left: pad.left, right: pad.right };
    dt = Math.min(dt, 0.1);
    const now = state.clock.elapsedTime;
    if (pad.anyButton) wakeSound(); // (played with the gamepad alone, nothing else would start it)
    const pressedNow = (b) => pad[b] && !was.current[b];
    /** Held over along `key` (dir -1, 0 or 1): -1 or 1 when it steps (at once, then again while held), else 0. */
    const step = (key, dir) => {
      const s = (steps.current[key] ??= { dir: 0, next: 0 });
      if (dir !== s.dir) {
        s.dir = dir;
        s.next = now + MENU_REPEAT[0];
        return dir;
      }
      if (dir && now >= s.next) {
        s.next = now + MENU_REPEAT[1];
        return dir;
      }
      return 0;
    };
    // the colour picker open (Set Color): it has the pad, all else waits
    if (getPicker()) {
      {
        letGo();
        if (pad.ls.x || pad.ls.y) adjustPicker((p) => ({ s: THREE.MathUtils.clamp(p.s + pad.ls.x * PICK_SV_RATE * dt, 0, 1), v: THREE.MathUtils.clamp(p.v - pad.ls.y * PICK_SV_RATE * dt, 0, 1) }));
        const hue = Math.abs(pad.rs.x) >= Math.abs(pad.rs.y) ? pad.rs.x : -pad.rs.y; // (along the bar, or up for more)
        if (hue) adjustPicker((p) => ({ h: (((p.h + hue * PICK_HUE_RATE * dt) % 360) + 360) % 360 }));
        const dx = step('x', pad.right ? 1 : pad.left ? -1 : 0);
        const dy = step('y', pad.down ? 1 : pad.up ? -1 : 0);
        if (dx || dy) adjustPicker((p) => ({ s: THREE.MathUtils.clamp(p.s + dx * PICK_STEP, 0, 1), v: THREE.MathUtils.clamp(p.v - dy * PICK_STEP, 0, 1) }));
        if (pressedNow('A')) acceptPicker();
        else if (pressedNow('B')) cancelPicker();
        else if (pressedNow('X')) randomPicker();
        if (pressedNow('A') || pressedNow('B') || pressedNow('X')) playTick();
        was.current = { A: pad.A, B: pad.B, X: pad.X, Y: pad.Y, LB: pad.LB, RB: pad.RB, R3: pad.R3, view: pad.view, start: pad.start, left: pad.left, right: pad.right };
        return;
      }
      cancelPicker();
    }
    // the focus Set Material gave (into its materials) goes when another tool's taken up
    if (padMenu.active && padMenu.auto && padMenu.auto !== tool) unfocus();
    if (hold.current && hold.current.id !== target) letGo();

    // LT / RT, Add Object or Paste in hand: what it'll make shrunk or grown before it's put down (back to life size with another tool)
    if (placeSize.tool !== tool) placeSize.k = 1;
    placeSize.tool = tool;
    if (!padMenu.active && (tool === 'add' || tool === 'paste') && (pad.lt || pad.rt))
      placeSize.k = THREE.MathUtils.clamp(placeSize.k * Math.exp((pad.rt - pad.lt) * GROW_RATE * dt), SIZE.min, SIZE.max);

    // X: the Object menu beside the selected object, the focus in it (what's held let go first); nothing selected, the
    // Edit panel opened and stepped into; either open, X again closes it (as B from its top level does)
    if (pressedNow('X')) {
      if (transform) {
        closeTransformMenu();
        playTick();
      } else if (!padMenu.active && target != null) {
        letGo();
        onTransform?.(target);
      } else if (tools?.open) {
        onSelect(TOOLS_TOGGLE);
        if (padMenu.active && padMenu.panel === 'tools') unfocus();
      } else if (tools) {
        letGo();
        Object.assign(padMenu, { active: true, panel: 'tools', id: null, clicked: false });
        onSelect(TOOLS_TOGGLE);
      }
    }

    // R3 outside Grab / Scale / Rotate (where it steps the axis lock): orbit mode on / off
    if (pressedNow('R3') && gizmoMode.mode == null && !padMenu.active && !getPicker()) {
      orbitMode.toggle();
      letGo();
      playTick();
    }
    // Orbit mode on, or Select (View / Back / Share) held, the right stick: orbit round the selected object (nothing
    // selected: the scene's middle), as Shift with the mouse's right drag; the stick does nothing else meanwhile
    if ((pad.view || orbitMode.on) && !padMenu.active && !getPicker()) {
      if (pad.rs.x || pad.rs.y) {
        if (pad.view) viewOrbit.current = true;
        if (controls) {
          const pivot = (target != null && selectedCentre(target, registry, _orbitPivot)) || _orbitPivot.set(0, 0, 0);
          orbitAbout(camera, controls, pivot, -pad.rs.x * LOOK_RATE * dt, pad.rs.y * LOOK_RATE * dt); // (as looking: right, the view swings right)
          controls.update();
        }
      }
      pad.rs = { x: 0, y: 0 };
    }
    // Select tapped (let go without orbiting): in Grab / Scale / Rotate, Transform Axes, Local ↔ Global (what's held let
    // go first, at the size it had); otherwise orbit mode on / off, as R3
    if (!pad.view && was.current.view) {
      if (!viewOrbit.current) {
        letGo();
        if (gizmoMode.mode != null) onSelect('globalAxes');
        else {
          orbitMode.toggle();
          playTick();
        }
      }
      viewOrbit.current = false;
    }
    if (!pad.view) viewGyro.current = 0;

    // D-pad left / right: Undo / Redo (in a panel they set its sliders instead)
    if (!padMenu.active && (pressedNow('left') || pressedNow('right'))) {
      letGo();
      onSelect(pad.left ? 'undo' : 'redo');
    }

    // Start: Options opened and stepped into, or (open) closed
    if (pad.start && !was.current.start && options) {
      if (options.open) {
        onSelect(MENU_TOGGLE);
        if (padMenu.active && padMenu.panel === 'options') unfocus();
      } else {
        letGo();
        Object.assign(padMenu, { active: true, panel: 'options', id: null, clicked: false });
        onSelect(MENU_TOGGLE);
      }
    } else if (padMenu.active && padMenu.panel === 'transform' && !transform) {
      // (the Transform menu just opened, not drawn yet: its focus, on its close button, waits for it)
    } else if (padMenu.active) {
      // stepping through the Edit panel, or Options
      const panel = padMenu.panel === 'options' ? options : padMenu.panel === 'transform' ? transform : tools;
      const list = panel ? focusables(panel, colsIn(padMenu.panel)) : [];
      if (padMenu.panel === 'options') list.push({ id: PERFORMANCE_TOGGLE, parent: null }); // (the Performance panel's button, beneath Options: the pad's way to it)
      let i = placeIn(list, padMenu.id, padMenu.trail); // (just opened: its button, top left; gone, a choice picked: its dropdown)
      const dy = step('y', (pad.down ? 1 : pad.up ? -1 : 0) || (pad.ls.y > MENU_TILT ? 1 : pad.ls.y < -MENU_TILT ? -1 : 0));
      if (dy && list.length) {
        // (a dropdown's choices: up / down a row of its grid; else round from the bottom to the top, and back)
        const next = gridStep(list, i, 0, dy) ?? (i + dy + list.length) % list.length;
        if (next !== i) playTick();
        i = next;
      }
      let at = list[i];
      const dx = step('x', (pad.right ? 1 : pad.left ? -1 : 0) || (pad.ls.x > MENU_TILT ? 1 : pad.ls.x < -MENU_TILT ? -1 : 0));
      if (dx && at?.cell) {
        // a dropdown's choices: along the row
        const next = gridStep(list, i, dx, 0);
        if (next !== i) playTick();
        at = list[(i = next)];
      } else if (dx && at?.slider) {
        const { min, max, step: by, value } = at.slider;
        const v = THREE.MathUtils.clamp(+(value + dx * by).toFixed(4), min, max);
        if (v !== value) {
          onSelect(slideId(at.id, v));
          sliding.current = at.id;
        }
      }
      if (!dx && !steps.current.x?.dir && sliding.current) {
        onSelect(slideEndId(sliding.current));
        sliding.current = null;
      }
      if (pressedNow('A') && at && !at.slider) onSelect(at.id);
      if (pressedNow('B')) {
        if (at?.open) {
          onSelect(at.id); // (on an open group's or dropdown's own button: that closes, still lit)
        } else if (at?.parent) {
          onSelect(at.parent); // (up a level: the dropdown or group it's in closes, and is lit)
          at = { id: at.parent };
        } else {
          // (out of the panel: it closes; the Edit panel by losing the focus, above)
          if (padMenu.panel === 'transform') closeTransformMenu();
          else if (padMenu.panel === 'options' && options?.open) onSelect(MENU_TOGGLE);
          padMenu.active = false;
          padMenu.clicked = false;
          playTick();
          at = null;
        }
      }
      padMenu.id = at?.id ?? null;
      padMenu.trail = trailOf(list, i);
      light(padMenu.active ? padMenu.id : null, padMenu.panel);
    } else if (target != null) {
      // the selected object: moved, turned, shrunk and grown
      const other = pressedNow('A') ? aimedId() : null;
      if (attachingId() === target && (pressedNow('A') || pressedNow('B'))) {
        // attach mode (Attach.jsx): A attaches it to the object outlined grey (none in reach: nothing); B leaves the mode
        letGo();
        if (pressedNow('B')) stopAttach();
        else if (attachTarget() != null) attach.now();
        playTick();
      } else if (pressedNow('R3') && gizmoMode.mode != null) {
        // Grab / Scale / Rotate (their axes shown): the frame's axis lock: all → X → Y → Z → all (what's held let go first, keeping its size so far)
        letGo();
        cycleAxisLock();
        playTick();
      } else if (pressedNow('B')) {
        letGo();
        setSelected(null);
      } else if (other != null && other !== target) {
        letGo();
        setSelected(other);
        playTick();
      } else {
        const rise = (pad.up ? 1 : 0) - (pad.down ? 1 : 0); // (the D-pad)
        const using = pad.ls.x || pad.ls.y || pad.rs.x || pad.rs.y || pad.lt || pad.rt || rise || twist;
        if (pours.has(target)) {
          // grains or cloth: a handful taken from their middle, as a mouse drag takes one, moved and turned the same way
          // (LT / RT: the whole shrunk or grown about its middle, drawn so meanwhile, made again at that size when let go)
          if (using && !hold.current && ![...grainHolds.values()].some((g) => g.id === target)) {
            const centre = new THREE.Vector3();
            const { bodies } = pours.get(target);
            for (const b of bodies) centre.add(b.translation());
            centre.divideScalar(Math.max(1, bodies.length));
            const near = nearestGrain(target, centre);
            // (in a transform mode: all of it at once, about its middle; else a handful, a patch)
            const whole = gizmoMode.mode != null;
            const point = near && !whole ? new THREE.Vector3().copy(near.body.translation()) : centre;
            if (whole ? takeWholePour(target, PAD, point) : takeGrains(target, PAD, point))
              hold.current = {
                id: target,
                grains: true,
                whole,
                point,
                turn: new THREE.Quaternion(),
                size: 1,
                rest: 0,
              };
          }
          const h = hold.current;
          if (h?.grains && grainHolds.get(PAD)?.id === h.id) {
            levelAxes(camera);
            // the D-pad: in a transform mode, up does it one way, down the other (no turn of its own: the world's
            // axes, the lock's, else up; Scale evenly); else it lifts
            const mode = gizmoMode.mode;
            _move
              .set(0, 0, 0)
              .addScaledVector(_right, pad.ls.x)
              .addScaledVector(_forward, -pad.ls.y)
              .addScaledVector(_up, mode ? 0 : rise)
              .multiplyScalar(OBJECT_SPEED * (pad.L3 ? SPRINT : 1) * dt);
            const along = _turnAxis.set(0, 0, 0).setComponent(axisLock.axis ?? 1, 1);
            if (mode === 'grab' && rise) _move.addScaledVector(along, rise * OBJECT_SPEED * dt);
            if (mode === 'rotate' && rise) h.turn.premultiply(_turnQ.setFromAxisAngle(along, rise * OBJECT_TURN * dt));
            h.point.add(_move);
            if (pad.rs.x) h.turn.premultiply(_turnQ.setFromAxisAngle(_turnAxis.set(0, 1, 0), pad.rs.x * OBJECT_TURN * dt));
            if (pad.rs.y) h.turn.premultiply(_turnQ.setFromAxisAngle(_turnAxis.set(1, 0, 0).applyQuaternion(camera.quaternion), pad.rs.y * OBJECT_TURN * dt));
            if (twist) h.turn.premultiply(_turnQ.setFromAxisAngle(_turnAxis.set(0, 1, 0), twist.yaw)).premultiply(_turnQ.setFromAxisAngle(_turnAxis.set(1, 0, 0).applyQuaternion(camera.quaternion), twist.pitch));
            moveGrains(PAD, h.point, h.turn, Math.min(dt, 0.1));
            const grow = pad.rt - pad.lt + (mode === 'scale' ? rise : 0);
            if (grow) {
              h.size = THREE.MathUtils.clamp(h.size * Math.exp(grow * GROW_RATE * dt), SIZE.min, SIZE.max);
              const pour = pours.get(h.id);
              if (pour) pour.preview = { centre: pourAnchor(h.id, pour.preview?.centre ?? new THREE.Vector3()), k: h.size };
            }
            h.rest = using ? 0 : h.rest + dt;
            if (h.rest >= REST_S) letGo();
          } else if (h) hold.current = null; // (taken by something else: the mouse, a hand)
        } else {
          if (using && !hold.current && !holds.isHeld(target)) {
            const entry = registry.get(target);
            // (Movable: Off: moved or turned, its outline a moment red, again while it's still tried)
            if (entry?.def.movable === false && (pad.ls.x || pad.ls.y || pad.rs.x || pad.rs.y || rise)) flashLocked(target);
            if (holds.take(target, PAD))
              hold.current = {
                id: target,
                start: entry.def.transform ? new THREE.Matrix3().fromArray(entry.def.transform) : new THREE.Matrix3(),
                size: 1,
                axis: axisLock.axis, // (the lock when it was taken: R3 lets go before changing it)
                rest: 0,
              };
          }
          const h = hold.current;
          if (h && holds.isHeld(h.id, PAD)) {
            const held = holds.map.get(h.id);
            levelAxes(camera);
            // the D-pad: in a transform mode (the frame's: Grab, Scale, Rotate), up does it one way, down the other,
            // on the axis the lock leaves (all: Scale on every axis, Grab and Rotate along / about the world's up); else it lifts
            const mode = gizmoMode.mode;
            const lift = mode ? 0 : rise;
            _move
              .set(0, 0, 0)
              .addScaledVector(_right, pad.ls.x)
              .addScaledVector(_forward, -pad.ls.y)
              .addScaledVector(_up, lift)
              .multiplyScalar(OBJECT_SPEED * (pad.L3 ? SPRINT : 1) * dt);
            if (mode === 'grab' && rise) {
              _turnAxis.set(0, 0, 0).setComponent(h.axis ?? 1, 1);
              if (h.axis != null && !axisSpace.global) _turnAxis.applyQuaternion(held.quaternion); // (locked: its own axis, or the world's; all: straight up)
              _move.addScaledVector(_turnAxis, rise * OBJECT_SPEED * dt);
            }
            holds.move(h.id, PAD, held.position.clone().add(_move));
            if (h.axis == null) turnHeld(holds, h.id, PAD, camera, pad.rs.x * OBJECT_TURN * dt, pad.rs.y * OBJECT_TURN * dt);
            else if (pad.rs.x || pad.rs.y) turnHeldAbout(holds, h.id, PAD, h.axis, lockedTurn(camera, h.axis, held.quaternion, pad.rs) * OBJECT_TURN * dt);
            if (twist) {
              // (the gyro: the object follows the pad, as if it were in your hands)
              if (h.axis == null) turnHeld(holds, h.id, PAD, camera, twist.yaw, twist.pitch);
              else turnHeldAbout(holds, h.id, PAD, h.axis, lockedTwist(camera, h.axis, holds.map.get(h.id).quaternion, twist));
            }
            if (mode === 'rotate' && rise) {
              if (h.axis != null) turnHeldAbout(holds, h.id, PAD, h.axis, rise * OBJECT_TURN * dt);
              else {
                const now = holds.map.get(h.id); // (all: about the vertical, round its middle)
                holds.move(h.id, PAD, now.position, _turnQ.setFromAxisAngle(_turnAxis.set(0, 1, 0), rise * OBJECT_TURN * dt).clone().multiply(now.quaternion));
              }
            }
            const grow = pad.rt - pad.lt + (mode === 'scale' ? rise : 0);
            if (grow) {
              h.size = THREE.MathUtils.clamp(h.size * Math.exp(grow * GROW_RATE * dt), SIZE.min, SIZE.max);
              const entry = registry.get(h.id);
              if (entry) entry.preview = (entry.preview ?? new THREE.Matrix4()).setFromMatrix3(sized(h.start, h.size, h.axis, held.quaternion));
            }
            h.rest = using ? 0 : h.rest + dt;
            if (h.rest >= REST_S) letGo();
          } else if (h) hold.current = null; // (taken by something else: the mouse, a gizmo)
        }
      }
    } else {
      // you: moved and looking round
      if (pressedNow('B') && tool !== 'select') {
        // B: out of Add Object or Paste, back to Select (the Tool dropdown this picked from is gone)
        onSelect(`${TOOL_PREFIX}select`); // (its tick: onSelect's)
      }
      const pick = pressedNow('A') ? aimedId() : null;
      if (pick != null) {
        setSelected(pick);
        playTick();
      } else if (pressedNow('A') && place?.current) {
        place.current();
      } // (A on nothing does nothing: Y opens the Edit panel)
      const rise = (pad.up ? 1 : 0) - (pad.down ? 1 : 0); // (the D-pad: up / down)
      if (controls && (pad.ls.x || pad.ls.y || pad.rs.x || pad.rs.y || rise)) {
        levelAxes(camera);
        _move
          .set(0, 0, 0)
          .addScaledVector(_right, pad.ls.x)
          .addScaledVector(_forward, -pad.ls.y)
          .addScaledVector(_up, rise)
          .multiplyScalar(MOVE_SPEED * (pad.L3 ? SPRINT : 1) * dt);
        unleaned(camera, () => {
          camera.position.add(_move);
          controls.target.add(_move);
          // (not through the floor or an object: stopped, the point looked at with it, so the view doesn't turn)
          const pushed = cameraBounds.keepOut?.(camera.position);
          if (pushed) controls.target.add(pushed);
          // looking round: the point looked at turned about where you stand
          look(camera, controls, -pad.rs.x * LOOK_RATE * dt, -pad.rs.y * LOOK_RATE * dt);
          controls.update();
        });
      }
    }
    was.current = { A: pad.A, B: pad.B, X: pad.X, Y: pad.Y, LB: pad.LB, RB: pad.RB, R3: pad.R3, view: pad.view, start: pad.start, left: pad.left, right: pad.right };
  });
  return null;
}
