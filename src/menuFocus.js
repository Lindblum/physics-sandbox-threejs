// Whether a menu panel (Options, the Edit panel, the Transform menu) has the controls' focus: the gamepad
// stepping through it or a click in it (windowed: Gamepad.jsx), or a controller's stick working it (XR:
// Grab.jsx). While one does, the simulation pauses (App.jsx), with a soft chime each way (sound.js).

const sources = { pad: false, xr: false };
const listeners = new Set();
let focused = false;

/** Source `source` ('pad' or 'xr') has a panel focused, or not. */
export function setMenuFocus(source, on) {
  if (sources[source] === Boolean(on)) return;
  sources[source] = Boolean(on);
  const now = sources.pad || sources.xr;
  if (now === focused) return;
  focused = now;
  for (const l of listeners) l();
}

/** For useSyncExternalStore. */
export const getMenuFocus = () => focused;
export function subscribeMenuFocus(l) {
  listeners.add(l);
  return () => listeners.delete(l);
}
