import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { HeadTracker } from './eye/head.js';
import { turnCamera } from './eye/turnCamera.js';
import { cameraBounds } from './CameraBounds.jsx';

// Controls → Head Tracking and Head Turning (eye/: archery-threejs's, unchanged), on the windowed camera.
// Head Tracking leans the camera by the head's offset from home, on top of where the orbit controls, the
// gamepad and the gyro have it. Those work from the camera's own place, so whatever moves the camera does it
// inside `unleaned`; everything else (the reticle, the mouse, the menus by an object) sees it as it's drawn.
// Head Turning turns the camera where it stands, a layer likewise, whatever Orbit is.

const _lean = new THREE.Vector3(); // on camera.position now, while `leaning`
const _facing = new THREE.Quaternion(); // the camera's own, under Head Turning's layer, while `leaning`
const _turn = { yaw: 0, pitch: 0 };
const _to = new THREE.Vector3();
let leaning = false;

/** Runs `move()` with `camera` where its controls have it, the lean and the turn put back after. */
export function unleaned(camera, move) {
  if (!leaning) return move();
  straighten(camera);
  try {
    return move();
  } finally {
    camera.position.add(_lean);
    _facing.copy(camera.quaternion);
    turnCamera(camera, _turn);
    leaning = true;
  }
}

function straighten(camera) {
  if (leaning) {
    camera.position.sub(_lean);
    camera.quaternion.copy(_facing);
  }
  leaning = false;
}

/** `tracking`: useCameraTracking's; `settings`: App's (eye/options.js's among them); `enabled`: windowed. */
export function HeadCamera({ tracking, settings, enabled }) {
  const camera = useThree((s) => s.camera);
  const head = useRef(null);
  head.current ??= new HeadTracker();
  const { tracker, home } = tracking;
  const tracks = enabled && tracking.headTracking;
  const turns = enabled && tracking.headTurning;
  useEffect(() => head.current.setHome(home), [home]);
  useEffect(() => head.current.setSmoothing(settings.headSmoothing, settings.eyeSmoothing), [settings.headSmoothing, settings.eyeSmoothing]);
  useEffect(() => {
    if (!tracks && !turns) head.current.reset();
  }, [tracks, turns]);
  useEffect(() => () => straighten(camera), [camera, enabled]);

  // (the orbit controls' own frame, at -1, falls between these two)
  useFrame(() => straighten(camera), -2);
  useFrame((_, delta) => {
    if (!tracks && !turns) return;
    const dt = Math.min(delta, 0.1);
    head.current.read(tracker.latest);
    const offset = tracks ? head.current.offset(dt) : null;
    const turn = turns ? head.current.turning(dt, settings.turnMultiplier) : null;
    if (!offset && !turn) return;
    _facing.copy(camera.quaternion);
    Object.assign(_turn, turn ?? { yaw: 0, pitch: 0 });
    if (!offset) _lean.set(0, 0, 0);
    else _lean.set(offset.x, offset.y, offset.z).multiplyScalar(0.01 * settings.headParallax).applyQuaternion(camera.quaternion);
    // (nor does a lean go through the floor or an object)
    if (offset) {
      _to.copy(camera.position).add(_lean);
      cameraBounds.keepOut?.(_to, true);
      _lean.subVectors(_to, camera.position);
      camera.position.copy(_to);
    }
    turnCamera(camera, _turn);
    leaning = true;
  }, -0.5);
  return null;
}
