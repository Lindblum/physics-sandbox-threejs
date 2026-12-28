// Whether a menu panel (Options, the Edit panel, the Transform menu) has the controls' focus: the gamepad
// stepping through it or a click in it (windowed: Gamepad.jsx), or a controller's stick working it (XR:
// Grab.jsx). While one does, the simulation pauses (App.jsx), with a soft chime each way (sound.js).

const sources = { pad: false, xr: false, camera: false };
const listeners = new Set();
let focused = false;

/** Source `source` ('pad', 'xr', or 'camera': the Camera Tracking panel, open) has a panel focused, or not. */
export function setMenuFocus(source, on) {
  if (sources[source] === Boolean(on)) return;
  sources[source] = Boolean(on);
  const now = Object.values(sources).some(Boolean);
  if (now === focused) return;
  focused = now;
  for (const l of listeners) l();
}

/** Whether the Camera Tracking panel's open (the keys are its own). */
export const cameraPanelOpen = () => sources.camera;

/** For useSyncExternalStore. */
export const getMenuFocus = () => focused;
export function subscribeMenuFocus(l) {
  listeners.add(l);
  return () => listeners.delete(l);
}
