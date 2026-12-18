// What each input does here, for Options → Controls (controlsGuide.js draws it) and the
// XR Control Guides (ControllerGuide.jsx labels the controllers with XR_CONTROLS).

/** XR controllers: what each part does, by hand; the XR Control Guides' labels too. */
const GRIP = 'Hold: pick up what the probe\ntouches or you point at, or a menu\nOn what the other holds: turn, resize\nBoth in mid-air: scale the scene\nTap twice: dock / undock\nTap 3 times: menus here';
const TRIGGER = 'Point and press\nSelect: drag an object\nAdd Model: make one\nResizing: stretch along the hands\' line';
export const XR_CONTROLS = {
  left: {
    'xr-standard-trigger': TRIGGER,
    'xr-standard-squeeze': GRIP,
    'xr-standard-thumbstick': 'Fly (where it points)\nPointing at a menu: scroll it\nIts menu pointed at: step through\nPress: this hand\'s menus / back\nGripping: push / pull, roll',
    'x-button': 'In menus: choose',
    'y-button': 'In menus: back a level',
  },
  right: {
    'xr-standard-trigger': TRIGGER,
    'xr-standard-squeeze': GRIP,
    'xr-standard-thumbstick': 'Turn; up / down: rise, sink\nPointing at a menu: scroll it\nIts menu pointed at: step through\nPress: this hand\'s menus / back\nGripping: push / pull, roll',
    'a-button': 'In menus: choose',
    'b-button': 'In menus: back a level',
  },
};
/** Each input's controls (see controlsGuide.js; the gamepad's: Gamepad.jsx). */
export const CONTROLS = {
  mk: {
    mouse: {
      left: 'Drag: pan\nClick: use the tool\nSelect: drag an object, let go moving to throw it',
      middle: 'Drag: pick up and throw (any tool)',
      wheel: 'Zoom\nHolding: nearer / further',
      right: 'Drag: orbit\nSelect: drag an object to turn it',
    },
    keys: [
      { keys: ['1', '–', '5'], action: 'Tools, in order' },
      { keys: ['G'], action: 'Gravity on / off' },
      { keys: ['P'], action: 'Pause / resume' },
      { keys: ['R'], action: 'Reset the objects' },
      { keys: ['Ctrl', 'Z'], action: 'Undo' },
      { keys: ['Ctrl', 'Y'], action: 'Redo' },
      { keys: ['M'], action: 'Mute / unmute' },
      { keys: ['Enter', '/', 'Esc'], action: 'Options' },
    ],
  },
  pad: {
    L: 'Move around\nSelected: move it\nMenus: step',
    L3: 'Held, selected: lift it',
    R: 'Look around\nSelected: turn it',
    LT: 'Selected: shrink it',
    RT: 'Selected: grow it',
    A: 'Select: select what the reticle is on\nSet Color: paint it\nSet Material: make it of the material chosen\nCopy: copy it (then Paste)\nAdd Model…: make one at its wireframe\nElse: step into the Edit panel\nMenus: choose',
    X: 'Undo',
    Y: 'Redo',
    B: 'Selected: let go of it\nAdd Model…: back to Select\nMenus: back / out',
    dpad: 'Up / down: rise, sink\nSelected: raise / lower it\nMenus: step',
    start: 'Options: open (step in) / close',
  },
  xr: XR_CONTROLS,
};
