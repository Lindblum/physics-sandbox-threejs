import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { queryable } from './worldQueries.js';
import * as THREE from 'three';
import { floor, overFloor } from './Physics.jsx';
import { unleaned } from './HeadCamera.jsx';

// The windowed camera (you) kept out of the floor and of solid objects: a ball round it, a little
// bigger than what the near plane cuts, is pushed out of any collider it's in (the disc's, and the
// objects' that collide with everything: not gases, fog or grains). Over the disc it never goes
// below the floor's top, even in one jump (an orbit swung fast), while it's on the floor's side;
// it can go under the disc only round its edge. Nor does it pass through anything solid in one jump
// (a fast pan, zoom or move): the way from where it last was is followed, and it stops short of
// what it would cross (the platform's 10 cm, a thin object). A jump of more than SWEEP_MAX (a
// view reset) isn't followed.
// Whatever moves the camera (orbiting, the wheel, the gamepad) calls `cameraBounds.keepOut` after,
// and this does too each frame, for the rest.

const RADIUS = 0.06; // m: the ball round the camera
const PASSES = 3; // pushed out of the nearest collider, again, up to this often (in a corner, two at once)
const SWEEP_MAX = 1; // m: a move longer than this in one go is a jump (placed, not travelled), not followed

/** `keepOut(position, peek)`: moves `position` (world) out of the floor and the objects (`peek`: not where the camera goes on from, a head's lean: HeadCamera.jsx); returns how far it moved it (a Vector3, reused), or null with nothing to keep out of. */
export const cameraBounds = { keepOut: null };

const _point = new THREE.Vector3();
const _push = new THREE.Vector3();
const _moved = new THREE.Vector3();
const _way = new THREE.Vector3();

/** In <Physics>, windowed (`enabled`). `registry`: the objects, by id (see Physics.jsx), the platform among them (`floor`: where it is). */
export function CameraBounds({ enabled, registry }) {
  const { world, rapier } = useRapier();
  const camera = useThree((s) => s.camera);
  const above = useRef(true); // on the floor's side of the disc (its top), not under it
  const last = useRef(null); // where it was last kept (a Vector3), to follow the way from

  useEffect(() => {
    if (!enabled) return;
    /** The rigid bodies the camera can't pass through: each object's (the platform's too) that collides with everything. */
    // the solid objects' colliders, by handle: the queries' filters test only these, never calling into
    // the physics for a collider's body (one React has just taken away, as it does on starting, makes
    // Rapier panic: `unreachable`, the world broken after)
    const solidColliders = () => {
      const handles = new Set();
      for (const entry of registry.values()) {
        const body = entry.body.current;
        if (!body || !world.getRigidBody(body.handle) || (entry.material.collides ?? 'all') !== 'all') continue;
        for (let i = 0, n = body.numColliders(); i < n; i++) handles.add(body.collider(i).handle);
      }
      return handles;
    };
    last.current = null;
    cameraBounds.keepOut = (position, peek = false) => {
      _moved.set(0, 0, 0);
      const solid = solidColliders();
      // the way from where it was: stopped short of the first solid thing it would pass into
      const from = last.current;
      const ask = queryable(world); // (not while the physics hasn't caught up with objects made or taken away: Rapier panics)
      if (from && ask) {
        _way.subVectors(position, from);
        const length = _way.length();
        if (length > 1e-6 && length <= SWEEP_MAX) {
          _way.divideScalar(length);
          const hit = world.castRay(
            new rapier.Ray(from, _way),
            length + RADIUS,
            false, // (from outside only: one it starts in is the projection's, below, to push out of)
            rapier.QueryFilterFlags.EXCLUDE_SENSORS,
            undefined,
            undefined,
            undefined,
            (collider) => solid.has(collider?.handle),
          );
          const toi = hit?.timeOfImpact ?? hit?.toi;
          if (toi != null && toi > 0 && toi - RADIUS < length) {
            const to = Math.max(0, toi - RADIUS);
            _moved.addScaledVector(_way, to - length);
            position.copy(from).addScaledVector(_way, to);
          }
        }
      }
      // the floor, over the disc: never through its top from above
      const over = overFloor(position.x, position.z);
      if (over && above.current && position.y < floor.top + RADIUS) {
        _moved.y += floor.top + RADIUS - position.y;
        position.y = floor.top + RADIUS;
      }
      // the objects (and the disc's sides and underside)
      for (let pass = 0; ask && pass < PASSES; pass++) {
        const hit = world.projectPoint(
          position,
          false, // (onto the surface, inside or out, so there's a way out)
          rapier.QueryFilterFlags.EXCLUDE_SENSORS,
          undefined,
          undefined,
          undefined,
          (collider) => solid.has(collider?.handle),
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
      if (peek) return _moved;
      // (which side of the floor it's on changes only round the disc's edge, where there's no floor to pass)
      if (!overFloor(position.x, position.z)) above.current = position.y >= floor.top;
      (last.current ??= new THREE.Vector3()).copy(position);
      return _moved;
    };
    return () => {
      cameraBounds.keepOut = null;
    };
  }, [enabled, world, rapier, registry]);

  // the rest (orbiting, panning): the camera alone moved, so it alone is kept out
  useFrame(() => {
    if (enabled) unleaned(camera, () => cameraBounds.keepOut?.(camera.position));
  });
  return null;
}
