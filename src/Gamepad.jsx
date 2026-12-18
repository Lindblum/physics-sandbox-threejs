import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { MENU_TOGGLE, PICK_PREFIX, TOOLS_TOGGLE, focusables, slideEndId, slideId } from './menu.js';
import { playTick } from './sound.js';
import { cameraBounds } from './CameraBounds.jsx';
import { grainHolds, moveGrains, nearestGrain, pourAnchor, pours, releaseGrains, takeGrains } from './grains.js';

// A gamepad, windowed (standard mapping; in XR the controllers are the gamepads, see Grab.jsx):
//
// - Select in hand: A selects the object under the reticle (the middle of the screen, Reticle.jsx),
//   or another one, while one is selected.
// - The D-pad's up / down: a selected object raised / lowered; nothing selected, you.
// - Nothing selected: the left stick moves you about (level, the way you face), the right looks
//   round (turns the view where it stands).
// - Select's object selected: the left stick moves it (level, as you face), and held in (L3) lifts
//   it, the stick pushed or not; the right turns it
//   as the view orbits (across: about the world's up; up / down: about the screen's across),
//   LT shrinks it and RT grows it. It's held while they're used, and let go still when they've
//   rested a moment: its new size is its own then (its collider too). B lets go of the selection.
// - Add Model (or Paste) in hand: A makes one where its wireframe is (straight ahead of the middle
//   of the screen, Scene.jsx's PadPreview).
// - Another tool than Select (Add Model, …): B puts it down, back to Select.
// - A otherwise (nothing selected, no object under the reticle, nothing to place) steps into the Edit panel (opening it): the D-pad or the left stick
//   steps up and down through it (left / right set a slider), A presses what's lit, B goes up a
//   level (closes the dropdown it's in), and from the top level, back out.
// - Start opens Options and steps into it (worked as the Edit panel is), from anything; pressed
//   again (Options open), it closes Options.

const DEAD_ZONE = 0.15;
const TRIGGER_DEAD = 0.05;
const MOVE_SPEED = 1.5; // m/s at full tilt: you
const LOOK_RATE = 1.5; // radians per second at full tilt
const PITCH_LIMIT = 0.05; // radians: the view looks no nearer straight up or down than this
const OBJECT_SPEED = 0.75; // m/s at full tilt: a selected object
const OBJECT_TURN = 2.5; // radians per second at full tilt
const GROW_RATE = 1; // per second at full pull, its size × e
const SIZE = { min: 0.2, max: 10 }; // how much one holding shrinks or grows it
const REST_S = 0.3; // the sticks and triggers at rest this long: let go
const MENU_TILT = 0.6; // a stick tilted this far steps (as Grab.jsx's)...
const MENU_REPEAT = [0.4, 0.12]; // ...again after this long held, then this often
const PAD = 'pad'; // who holds an object the gamepad moves (see Holds)
// the standard mapping's buttons
const BUTTON = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LT: 6,
  RT: 7,
  start: 9,
  L3: 10,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
};

/** Where the gamepad has stepped into a panel: { active, panel ('tools': the Edit panel, or 'options'), id } (id null: its first item). */
export const padMenu = { active: false, panel: 'tools', id: null };

const shaped = (v) => (Math.abs(v) < DEAD_ZONE ? 0 : (v - Math.sign(v) * DEAD_ZONE) / (1 - DEAD_ZONE));

/** The first gamepad connected (a standard one if any). */
function readPad() {
  const pads = [...(navigator.getGamepads?.() ?? [])].filter((p) => p?.connected);
  const pad = pads.find((p) => p.mapping === 'standard') ?? pads[0];
  if (!pad) return null;
  const value = (i) => pad.buttons[i]?.value ?? 0;
  const pressed = (i) => Boolean(pad.buttons[i]?.pressed);
  return {
    ls: { x: shaped(pad.axes[0] ?? 0), y: shaped(pad.axes[1] ?? 0) },
    rs: { x: shaped(pad.axes[2] ?? 0), y: shaped(pad.axes[3] ?? 0) },
    lt: value(BUTTON.LT) > TRIGGER_DEAD ? value(BUTTON.LT) : 0,
    rt: value(BUTTON.RT) > TRIGGER_DEAD ? value(BUTTON.RT) : 0,
    A: pressed(BUTTON.A),
    B: pressed(BUTTON.B),
    X: pressed(BUTTON.X),
    Y: pressed(BUTTON.Y),
    L3: pressed(BUTTON.L3),
    start: pressed(BUTTON.start),
    up: pressed(BUTTON.up),
    down: pressed(BUTTON.down),
    left: pressed(BUTTON.left),
    right: pressed(BUTTON.right),
  };
}

/** Panel `panel`'s control `id` lit (null: none), in the windowed panel (both copies, in 3D: SBS). */
function light(id, panel = 'tools') {
  document.body.classList.toggle('menu-focus', padMenu.active); // (the rest of the screen dimmed: see styles.css)
  for (const el of document.querySelectorAll('[data-pad-focus]')) if (el.dataset.menuId !== id) delete el.dataset.padFocus;
  if (id == null) return;
  const stack = panel === 'options' ? '.hud-stack:not(.hud-stack-right)' : '.hud-stack-right'; // (Options on the left, the Edit panel on the right)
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
 * making Add Model's (or Paste's) where its wireframe is, or null. `options`: Options' template. `tools`: the Edit panel's
 * template, `onSelect(id)` its buttons.
 */
export function GamepadControls({ enabled, tool, selected, setSelected, registry, holds, onResize, onResizePour, aimed, place, options, tools, onSelect, onPaint, onCopy, onRematerial }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls);
  const was = useRef({}); // the buttons last frame
  const steps = useRef({});
  const hold = useRef(null); // { id, start (Matrix3), size, rest }; grains or cloth: { id, grains: true, point, turn, rest }
  const sliding = useRef(null);

  /** The held object let go, still, keeping its new size. */
  const letGo = () => {
    const h = hold.current;
    hold.current = null;
    if (!h) return;
    if (h.grains) {
      if (grainHolds.get(PAD)?.id === h.id) releaseGrains(PAD); // (a handful let go, as the mouse's)
      const pour = pours.get(h.id);
      if (pour) delete pour.preview;
      if (h.size !== 1) onResizePour?.(h.id, h.size); // (made again at its new size)
      return;
    }
    if (h.size !== 1) {
      const t = h.start.clone().multiplyScalar(h.size).elements;
      onResize(h.id, t.every((x, i) => Math.abs(x - (i % 4 === 0 ? 1 : 0)) < 1e-4) ? undefined : [...t]);
    }
    holds.release(h.id, PAD, true);
  };

  /** The object under the select reticle (its id), Select, Color or Copy in hand (grains and cloth too); else null. */
  const aimedId = () => {
    const mesh = ['select', 'color', 'copy', 'setMaterial'].includes(tool) ? aimed?.current : null;
    if (mesh) for (const [key, e] of registry) if (e.mesh.current === mesh) return key;
    return mesh?.userData.pourId ?? null; // (grains and cloth: painted or selected too)
  };

  useFrame((state, dt) => {
    if (import.meta.env.DEV) window.__camera = camera; // (for tests)
    const pad = enabled ? readPad() : null;
    if (!pad) {
      letGo();
      if (padMenu.active) {
        padMenu.active = false;
        light(null);
      }
      was.current = {};
      return;
    }
    dt = Math.min(dt, 0.1);
    const now = state.clock.elapsedTime;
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
    const target = tool === 'select' && selected != null && (registry.has(selected) || pours.has(selected)) ? selected : null;
    if (hold.current && hold.current.id !== target) letGo();

    // X / Y: Undo / Redo (what's held let go first)
    if (pressedNow('X') || pressedNow('Y')) {
      letGo();
      onSelect(pad.X ? 'undo' : 'redo');
    }

    // Start: Options opened and stepped into, or (open) closed
    if (pad.start && !was.current.start && options) {
      if (options.open) {
        onSelect(MENU_TOGGLE);
        if (padMenu.active && padMenu.panel === 'options') {
          padMenu.active = false;
          light(null);
        }
      } else {
        letGo();
        Object.assign(padMenu, { active: true, panel: 'options', id: null });
        onSelect(MENU_TOGGLE);
      }
    } else if (padMenu.active) {
      // stepping through the Edit panel, or Options
      const panel = padMenu.panel === 'options' ? options : tools;
      const list = panel ? focusables(panel) : [];
      let i = list.findIndex((f) => f.id === padMenu.id);
      if (i < 0) i = Math.min(1, list.length - 1); // (its first item, or its button while it's closed)
      const dy = step('y', (pad.down ? 1 : pad.up ? -1 : 0) || (pad.ls.y > MENU_TILT ? 1 : pad.ls.y < -MENU_TILT ? -1 : 0));
      if (dy && list.length) {
        const next = THREE.MathUtils.clamp(i + dy, 0, list.length - 1);
        if (next !== i) playTick();
        i = next;
      }
      let at = list[i];
      const dx = step('x', (pad.right ? 1 : pad.left ? -1 : 0) || (pad.ls.x > MENU_TILT ? 1 : pad.ls.x < -MENU_TILT ? -1 : 0));
      if (dx && at?.slider) {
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
        if (at?.parent) {
          onSelect(at.parent); // (up a level: the dropdown or group it's in closes, and is lit)
          at = { id: at.parent };
        } else {
          padMenu.active = false;
          playTick();
          at = null;
        }
      }
      padMenu.id = at?.id ?? null;
      light(padMenu.active ? padMenu.id : null, padMenu.panel);
    } else if (target != null) {
      // the selected object: moved, turned, shrunk and grown
      const other = pressedNow('A') ? aimedId() : null;
      if (pressedNow('B')) {
        letGo();
        setSelected(null);
      } else if (other != null && other !== target) {
        letGo();
        setSelected(other);
        playTick();
      } else {
        const rise = (pad.up ? 1 : 0) - (pad.down ? 1 : 0); // (the D-pad)
        const using = pad.ls.x || pad.ls.y || pad.rs.x || pad.rs.y || pad.lt || pad.rt || pad.L3 || rise;
        if (pours.has(target)) {
          // grains or cloth: a handful taken from their middle, as a mouse drag takes one, moved and turned the same way
          // (LT / RT: the whole shrunk or grown about its middle, drawn so meanwhile, made again at that size when let go)
          if (using && !hold.current && ![...grainHolds.values()].some((g) => g.id === target)) {
            const centre = new THREE.Vector3();
            const { bodies } = pours.get(target);
            for (const b of bodies) centre.add(b.translation());
            centre.divideScalar(Math.max(1, bodies.length));
            const near = nearestGrain(target, centre);
            const point = near ? new THREE.Vector3().copy(near.body.translation()) : centre;
            if (takeGrains(target, PAD, point))
              hold.current = {
                id: target,
                grains: true,
                point,
                turn: new THREE.Quaternion(),
                size: 1,
                rest: 0,
              };
          }
          const h = hold.current;
          if (h?.grains && grainHolds.get(PAD)?.id === h.id) {
            levelAxes(camera);
            _move
              .set(0, 0, 0)
              .addScaledVector(_right, pad.ls.x)
              .addScaledVector(_forward, -pad.ls.y)
              .addScaledVector(_up, Math.max(-1, Math.min(1, (pad.L3 ? 1 : 0) + rise)))
              .multiplyScalar(OBJECT_SPEED * dt);
            h.point.add(_move);
            if (pad.rs.x) h.turn.premultiply(_turnQ.setFromAxisAngle(_turnAxis.set(0, 1, 0), pad.rs.x * OBJECT_TURN * dt));
            if (pad.rs.y) h.turn.premultiply(_turnQ.setFromAxisAngle(_turnAxis.set(1, 0, 0).applyQuaternion(camera.quaternion), pad.rs.y * OBJECT_TURN * dt));
            moveGrains(PAD, h.point, h.turn, Math.min(dt, 0.1));
            if (pad.lt || pad.rt) {
              h.size = THREE.MathUtils.clamp(h.size * Math.exp((pad.rt - pad.lt) * GROW_RATE * dt), SIZE.min, SIZE.max);
              const pour = pours.get(h.id);
              if (pour) pour.preview = { centre: pourAnchor(h.id, pour.preview?.centre ?? new THREE.Vector3()), k: h.size };
            }
            h.rest = using ? 0 : h.rest + dt;
            if (h.rest >= REST_S) letGo();
          } else if (h) hold.current = null; // (taken by something else: the mouse, a hand)
        } else {
          if (using && !hold.current && !holds.isHeld(target)) {
            const entry = registry.get(target);
            if (holds.take(target, PAD))
              hold.current = {
                id: target,
                start: entry.def.transform ? new THREE.Matrix3().fromArray(entry.def.transform) : new THREE.Matrix3(),
                size: 1,
                rest: 0,
              };
          }
          const h = hold.current;
          if (h && holds.isHeld(h.id, PAD)) {
            const held = holds.map.get(h.id);
            levelAxes(camera);
            // (L3 held: lifted as well, at full speed)
            _move
              .set(0, 0, 0)
              .addScaledVector(_right, pad.ls.x)
              .addScaledVector(_forward, -pad.ls.y)
              .addScaledVector(_up, Math.max(-1, Math.min(1, (pad.L3 ? 1 : 0) + rise)))
              .multiplyScalar(OBJECT_SPEED * dt);
            holds.move(h.id, PAD, held.position.clone().add(_move));
            turnHeld(holds, h.id, PAD, camera, pad.rs.x * OBJECT_TURN * dt, pad.rs.y * OBJECT_TURN * dt);
            if (pad.lt || pad.rt) {
              h.size = THREE.MathUtils.clamp(h.size * Math.exp((pad.rt - pad.lt) * GROW_RATE * dt), SIZE.min, SIZE.max);
              const entry = registry.get(h.id);
              if (entry) entry.preview = (entry.preview ?? new THREE.Matrix4()).setFromMatrix3(h.start.clone().multiplyScalar(h.size));
            }
            h.rest = using ? 0 : h.rest + dt;
            if (h.rest >= REST_S) letGo();
          } else if (h) hold.current = null; // (taken by something else: the mouse, a gizmo)
        }
      }
    } else {
      // you: moved and looking round
      if (pressedNow('B') && tool !== 'select') onSelect(`${PICK_PREFIX}tool:0`); // (back to Select, the first tool)
      const pick = pressedNow('A') ? aimedId() : null;
      if (pick != null) {
        if (tool === 'color')
          onPaint?.(pick); // (painted the colour chosen)
        else if (tool === 'setMaterial')
          onRematerial?.(pick); // (made again of the material chosen)
        else if (tool === 'copy')
          onCopy?.(pick); // (copied, and Paste taken up)
        else setSelected(pick);
        playTick();
      } else if (pressedNow('A') && place?.current) {
        place.current();
      } else if (pressedNow('A')) {
        Object.assign(padMenu, { active: true, panel: 'tools', id: null });
        if (tools && !tools.open) onSelect(TOOLS_TOGGLE);
        else playTick();
      }
      const rise = (pad.up ? 1 : 0) - (pad.down ? 1 : 0); // (the D-pad: up / down)
      if (controls && (pad.ls.x || pad.ls.y || pad.rs.x || pad.rs.y || rise)) {
        levelAxes(camera);
        _move
          .set(0, 0, 0)
          .addScaledVector(_right, pad.ls.x)
          .addScaledVector(_forward, -pad.ls.y)
          .addScaledVector(_up, rise)
          .multiplyScalar(MOVE_SPEED * dt);
        camera.position.add(_move);
        controls.target.add(_move);
        // (not through the floor or an object: stopped, the point looked at with it, so the view doesn't turn)
        const pushed = cameraBounds.keepOut?.(camera.position);
        if (pushed) controls.target.add(pushed);
        // looking round: the point looked at turned about where you stand
        _offset.subVectors(controls.target, camera.position);
        if (pad.rs.x) _offset.applyQuaternion(_q.setFromAxisAngle(_up, -pad.rs.x * LOOK_RATE * dt));
        if (pad.rs.y) {
          const pitch = -pad.rs.y * LOOK_RATE * dt;
          const angle = _offset.angleTo(_up); // (from straight up)
          const turned = THREE.MathUtils.clamp(angle - pitch, PITCH_LIMIT, Math.PI - PITCH_LIMIT);
          levelAxes(camera);
          _offset.applyQuaternion(_q.setFromAxisAngle(_right, angle - turned));
        }
        controls.target.copy(camera.position).add(_offset);
        controls.update();
      }
    }
    was.current = { A: pad.A, B: pad.B, X: pad.X, Y: pad.Y, start: pad.start };
  });
  return null;
}
