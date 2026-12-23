// Whether the physics world may be asked where things are (castRay, projectPoint, ...) right now.
//
// Rapier 0.19 panics (`unreachable`) on a query made before the world's first step, or after a body or
// collider was taken away and before the next step: its broad phase still lists what's gone. A panic
// breaks the world for good (every later call: "recursive use of an object detected"), so queries wait:
// any body or collider made or taken away marks the world changed, and its next step clears that.
const changed = new WeakMap(); // world → true while changed since its last step

/** Wraps `world`'s make / take-away calls (once) so they mark it changed, and its step so it clears. */
function watch(world) {
  if (changed.has(world)) return;
  changed.set(world, true); // (not stepped yet)
  for (const name of ['createRigidBody', 'createCollider', 'removeRigidBody', 'removeCollider']) {
    const original = world[name];
    world[name] = function (...args) {
      changed.set(world, true);
      return original.apply(this, args);
    };
  }
  const step = world.step;
  world.step = function (...args) {
    const result = step.apply(this, args);
    changed.set(world, false);
    return result;
  };
}

/** True when `world` can be queried safely: stepped since anything was made or taken away. */
export function queryable(world) {
  watch(world);
  return !changed.get(world);
}
