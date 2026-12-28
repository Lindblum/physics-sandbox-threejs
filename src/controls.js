// What each input does here, for Options → Controls (controlsGuide.js draws it) and the
// XR Control Guides (ControllerGuide.jsx labels the controllers with XR_CONTROLS).

/** XR controllers: what each part does, by hand; the XR Control Guides' labels too. */
const GRIP = 'Hold: pick up what the probe\ntouches or you point at, or a menu\nOn what the other holds: turn, resize\nBoth in mid-air: scale the scene\nTap twice: dock / undock\nTap 3 times: menus here';
const TRIGGER = 'Point and press\nSelect: drag an object\nAdd Object: make one\nResizing: stretch along the hands\' line';
export const XR_CONTROLS = {
  left: {
    'xr-standard-trigger': TRIGGER,
    'xr-standard-squeeze': GRIP,
    'xr-standard-thumbstick': 'Fly (where it points)\nPointing at a menu: scroll it\nIts menu pointed at: step through\nPress: this hand\'s menus / back\nGripping: push / pull, roll',
    'x-button': 'Selected: its Edit menu\nIn menus: choose',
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
      left: 'Click: use the tool\nSelect: drag an object, let go moving to throw it\nDrag off objects: orbit the one selected',
      middle: 'Drag: pan',
      wheel: 'Zoom\nHolding: nearer / further',
      right: 'Drag: look around (Orbit: Object: orbit the selected, or the middle)\nShift+drag: the other\nSelect: drag an object to turn it\nClick: Edit menu (an object: its own)',
    },
    keys: [
      { keys: ['Shift', 'G'], action: 'Gravity on / off' },
      { keys: ['Shift', 'A'], action: 'Transform axes: local / global' },
      { keys: ['P'], action: 'Pause / resume' },
      { keys: ['Ctrl', 'Z'], action: 'Undo' },
      { keys: ['Ctrl', 'Y'], action: 'Redo' },
      { keys: ['Ctrl', 'X'], action: 'Cut (the selected or aimed object)' },
      { keys: ['Ctrl', 'C'], action: 'Copy (the selected or aimed object)' },
      { keys: ['Ctrl', 'V'], action: 'Paste (put the copy down)' },
      { keys: ['Del'], action: 'Delete the selected object' },
      { keys: ['Tab'], action: 'Selected: one axis (all, X, Y, Z)\nGrab: moves along it only' },
      { keys: ['X', '/', 'Y', '/', 'Z'], action: 'Selected: that axis alone' },
      { keys: ['S', '/', 'R', '/', 'G'], action: 'Selected: scale / rotate / grab handles (again: hide)' },
      { keys: ['E'], action: 'Edit menu (selected: its own)' },
      { keys: ['Esc'], action: 'Add Object, Paste: back to Select' },
      { keys: ['Enter', '/', 'Esc'], action: 'Options' },
      { keys: ['Alt', 'C'], action: 'Camera Tracking' },
      { keys: ['Alt', '2'], action: 'View Mode: Normal (2D)' },
      { keys: ['Alt', '3'], action: 'View Mode: 3D: SBS (Half)' },
      { keys: ['Alt', 'P'], action: 'Performance on / off' },
    ],
  },
  touch: {
    tap: 'Use the tool',
    drag: 'Select: drag an object, let go moving to throw it\nOff objects: orbit',
    pinch: 'Zoom',
    twoDrag: 'Pan',
  },
  pad: {
    L: 'Move around\nSelected: move it\nMenus: step',
    L3: 'Held: move 2× as fast',
    R: 'Look around\nSelected: turn it',
    R3: 'Grab / Scale / Rotate: one axis (all, X, Y, Z)\nOtherwise: Orbit: User / Object',
    view: 'Tap: Orbit: User / Object\n(Grab / Scale / Rotate: axes local / global)\nHeld, right stick: orbit the selected (or the middle)',
    LT: 'Selected: shrink it\nAdd Object / Paste: shrink it first',
    RT: 'Selected: grow it\nAdd Object / Paste: grow it first',
    A: 'Use Tool',
    X: 'Edit menu (selected: its own)\n(Again: close)',
    B: 'Selected: let go of it\nAdd Object / Paste: back to Select\nMenus: back / out',
    dpad: 'Up / down: rise, sink\nSelected: raise / lower it\nGrab / Scale / Rotate: more / less\nLeft / right: undo, redo\nMenus: step',
    start: 'Options',
  },
  xr: XR_CONTROLS,
};
