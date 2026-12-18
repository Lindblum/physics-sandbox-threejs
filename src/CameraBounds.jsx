import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import * as THREE from 'three';
import { DISC, overFloor } from './Physics.jsx';

// The windowed camera (you) kept out of the floor and of solid objects: a ball round it, a little
// bigger than what the near plane cuts, is pushed out of any collider it's in (the disc's, and the
// objects' that collide with everything: not gases, fog or grains). Over the disc it never goes
// below the floor's top, even in one jump (an orbit swung fast), while it's on the floor's side;
// it can go under the disc only round its edge.
// Whatever moves the camera (orbiting, the wheel, the gamepad) calls `cameraBounds.keepOut` after,
// and this does too each frame, for the rest.

const RADIUS = 0.06; // m: the ball round the camera
const PASSES = 3; // pushed out of the nearest collider, again, up to this often (in a corner, two at once)

/** `keepOut(position)`: moves `position` (world) out of the floor and the objects; returns how far it moved it (a Vector3, reused), or null with nothing to keep out of. */
export const cameraBounds = { keepOut: null };

const _point = new THREE.Vector3();
const _push = new THREE.Vector3();
const _moved = new THREE.Vector3();

/** In <Physics>, windowed (`enabled`). `registry`: the objects, by id (see Physics.jsx); `disc`: the floor's first collider (a ref). */
export function CameraBounds({ enabled, registry, disc }) {
  const { world, rapier } = useRapier();
  const camera = useThree((s) => s.camera);
  const above = useRef(true); // on the floor's side of the disc (its top), not under it

  useEffect(() => {
    if (!enabled) return;
    /** The rigid bodies the camera can't pass through: the disc's, and each object's that collides with everything. */
    const solidBodies = () => {
      const handles = new Set();
      const floor = disc.current?.parent?.();
      if (floor) handles.add(floor.handle);
      for (const entry of registry.values()) {
        const body = entry.body.current;
        if (body && (entry.material.collides ?? 'all') === 'all') handles.add(body.handle);
      }
      return handles;
    };
    cameraBounds.keepOut = (position) => {
      _moved.set(0, 0, 0);
      // the floor, over the disc: never through its top from above
      const over = overFloor(position.x, position.z);
      if (over && above.current && position.y < RADIUS) {
        _moved.y += RADIUS - position.y;
        position.y = RADIUS;
      }
      // the objects (and the disc's sides and underside)
      const solid = solidBodies();
      for (let pass = 0; pass < PASSES; pass++) {
        const hit = world.projectPoint(
          position,
          false, // (onto the surface, inside or out, so there's a way out)
          rapier.QueryFilterFlags.EXCLUDE_SENSORS,
          undefined,
          undefined,
          undefined,
          (collider) => solid.has(collider.parent()?.handle),
        );
        if (!hit) break;
        _point.set(hit.point.x, hit.point.y, hit.point.z);
        const distance = _point.distanceTo(position);
        if (!hit.isInside && distance >= RADIUS) break;
        // out along the way from the surface to the camera (inside: back out the way to the surface)
        _push.subVectors(position, _point);
        if (_push.lengthSq() < 1e-12) _push.set(0, 1, 0);
        _push.normalize();
        if (hit.isInside) _push.negate();
        const by = hit.isInside ? distance + RADIUS : RADIUS - distance;
        position.addScaledVector(_push, by);
        _moved.addScaledVector(_push, by);
      }
      // (which side of the floor it's on changes only round the disc's edge, where there's no floor to pass)
      if (!overFloor(position.x, position.z)) above.current = position.y >= 0;
      return _moved;
    };
    return () => {
      cameraBounds.keepOut = null;
    };
  }, [enabled, world, rapier, registry, disc]);

  // the rest (orbiting, panning): the camera alone moved, so it alone is kept out
  useFrame(() => {
    if (enabled) cameraBounds.keepOut?.(camera.position);
  });
  return null;
}
