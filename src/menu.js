// Options menu model shared by the windowed panel (DOM) and the XR panel
// (drawn on a canvas): five groups, File, Physics, Controls, Display and Accessibility, each
// opening a list of setting buttons beneath it, each "Name: Value". A
// dropdown opens a list of choices beneath it (a chevron on its right); a
// slider sets a value along its track; the rest toggle when pressed.

import { TRANSFORM, TRANSFORM_MATERIAL_PREFIX } from './transformMenu.js';
import { XR_RESOLUTION } from './xrResolution.js';
import { MATERIALS, isAllowed, materialById, materialKind } from './materials.js';
import { SHAPES } from './shapes.js';
import { INPUT_NAMES, controlsGuide } from './controlsGuide.js';
import { CONTROLS } from './controls.js';

export const MENU_TITLE = 'Physics Sandbox';

/** The panels' toggle buttons: Options' gear (opens and closes it), the View panel's (into XR or back) and the Edit panel's. */
export const MENU_TOGGLE = 'menu:toggle';
export const VIEW_TOGGLE = 'view:toggle';
export const TOOLS_TOGGLE = 'tools:toggle';
/** Options' corner, the scene scale: pressed, back to real size. */
export const SCALE_RESET = 'scale:reset';

/**
 * The tools, in the Tool dropdown: Select picks objects up; Add Object makes
 * one of the Model dropdown's shapes where you click (its wireframe showing
 * where, before); Copy takes an object (its shape, material and size), Paste
 * makes another like it, Delete takes one away; Set Color paints one the colour chosen in Edit → Color;
 * Set Material makes one again of the material chosen in Edit → Material.
 */
export const TOOLS = [
  { value: 'select', label: 'Select', icon: 'select' },
  { value: 'add', label: 'Add Object', icon: 'add' },
  { value: 'copy', label: 'Copy', icon: 'copy' },
  { value: 'paste', label: 'Paste', icon: 'paste' },
  { value: 'delete', label: 'Delete', icon: 'delete' },
  { value: 'color', label: 'Set Color', icon: 'color' },
  { value: 'setMaterial', label: 'Set Material', icon: 'material' },
];

/** The Color tool's colour to begin with. */
export const PAINT_COLOR = '#ff8c1a';
/** A colour picker's id, as in archery-threejs: "color:<id>=<#rrggbb>". */
export const COLOR_PREFIX = 'color:';
export const colorId = (id, value) => `${COLOR_PREFIX}${id}=${value}`;
export function parseColor(id) {
  if (!id.startsWith(COLOR_PREFIX)) return null;
  const [name, value] = id.slice(COLOR_PREFIX.length).split('=');
  return /^#[0-9a-f]{6}$/i.test(value) ? { id: name, value: value.toLowerCase() } : null;
}

/** The Model dropdown's built-in choices: the shapes (see shapes.js), what Add Object makes. */
export const MODELS = Object.values(SHAPES).map((s) => ({ value: s.id, label: s.label, icon: s.id === 'cube' ? 'shape' : s.id === 'sphere' ? 'sphere' : `shape:${s.id}` }));
/** Model's dropdowns: the curved shapes, the rest (polyhedra), and the models imported. */
const CURVED = ['sphere', 'cylinder', 'torus', 'helix', 'hollowHemisphere'];
export const MODEL_LISTS = [
  { id: 'modelPolyhedral', name: 'Polyhedral', icon: 'shape' },
  { id: 'modelCurved', name: 'Curved', icon: 'sphere' },
  { id: 'modelImported', name: 'Imported', icon: 'imported' },
];
/** Model → Import…: its button's id. Pressed, it asks for a 3D file (imports.js). */
export const IMPORT_MODEL = 'import';
/** An imported model's X: "unimport:<id>" takes it out of the list and the cache. */
export const UNIMPORT_PREFIX = 'unimport:';

/**
 * The scene scale as shown, as a ratio (as in earth-threejs): "1:1" is real
 * size, "2.5:1" two and a half times it, "1:20" a twentieth. One decimal
 * under 10 (SCENE_SCALE reaches 20 and 1:20), whole numbers above.
 */
export function scaleLabel(scale) {
  const ratio = (n) => (n >= 9.95 ? Math.round(n) : +n.toFixed(1));
  return scale >= 1 ? `${ratio(scale)}:1` : `1:${ratio(1 / scale)}`;
}

/** The Material dropdown's choices: Random (a solid one each time), then the table's, alphabetically. */
export const MATERIAL_CHOICES = [
  { value: 'random', label: 'Random' },
  ...MATERIALS.map((m) => ({ value: m.id, label: m.name, material: m })).sort((a, b) => a.label.localeCompare(b.label)),
];

/**
 * Edit → Material's dropdowns, a kind of material each, simplest first: { id, name, icon, has(m) },
 * each listing its materials alphabetically. A material is in the first whose `has` takes it.
 */
export const MATERIAL_LISTS = [
  { id: 'materialGases', name: 'Gases & Plasma', icon: 'particle', has: (m) => m.state === 'gas' || m.state === 'plasma' },
  { id: 'materialLiquids', name: 'Liquids', icon: 'fluid', has: (m) => materialKind(m) === 'fluid' || (m.state === 'liquid' && !m.simulation) },
  { id: 'materialRigid', name: 'Rigid', icon: 'shape', has: (m) => materialKind(m) === null },
  { id: 'materialJiggle', name: 'Jiggle', icon: 'jiggle', has: (m) => materialKind(m) === 'jiggle' },
  { id: 'materialSoft', name: 'Soft', icon: 'soft', has: (m) => materialKind(m) === 'soft' },
  { id: 'materialCloth', name: 'Cloth', icon: 'cloth', has: (m) => materialKind(m) === 'cloth' },
  { id: 'materialGrains', name: 'Grains', icon: 'grains', has: (m) => materialKind(m) === 'grains' },
];
// (shown simplest first; matched with the gases and liquids first, so lava and air aren't Rigid)
const MATERIAL_ORDER = ['materialRigid', 'materialJiggle', 'materialSoft', 'materialCloth', 'materialGrains', 'materialLiquids', 'materialGases'];
MATERIAL_LISTS.sort((a, b) => MATERIAL_ORDER.indexOf(a.id) - MATERIAL_ORDER.indexOf(b.id));
const MATERIAL_MATCH = MATERIAL_ORDER.slice().sort((a, b) => (b === 'materialGases') - (a === 'materialGases') || (b === 'materialLiquids') - (a === 'materialLiquids'));
/** Which of MATERIAL_LISTS material `m` is in: its id. */
export const materialListOf = (m) => MATERIAL_MATCH.find((id) => MATERIAL_LISTS.find((l) => l.id === id).has(m));
export const MATERIAL_RANDOM = 'materialRandom'; // Edit → Material → Random: a solid or liquid at random each time

/**
 * Physics' Allow toggles: the kinds of material that can cost a lot to
 * simulate (see materials.js materialKind). Off, that kind can't be made and
 * those already made are taken away. { id: setting id, kind, label, icon }.
 */
export const ALLOW = [
  { id: 'allowSoft', kind: 'soft', label: 'Soft Bodies', icon: 'soft' },
  { id: 'allowJiggle', kind: 'jiggle', label: 'Jiggle', icon: 'jiggle' },
  { id: 'allowFluid', kind: 'fluid', label: 'Fluids', icon: 'fluid' },
  { id: 'allowCloth', kind: 'cloth', label: 'Cloth', icon: 'cloth' },
  { id: 'allowGrains', kind: 'grains', label: 'Grains', icon: 'grains' },
  { id: 'allowParticle', kind: 'particle', label: 'Particles', icon: 'particle' },
];
const ALLOW_TITLES = {
  soft: 'Gelatin, Foam, Silicone, Wet Clay, Wool and Soap Bubbles: squashy bodies of many linked points. Off: none made, those on the disc taken away',
  jiggle: 'Flubber and Glue: solids that wobble when struck. Off: none made, those on the disc taken away',
  fluid: 'Water, Oil, Honey and Mercury: liquids of many droplets. Off: none poured, those on the disc taken away',
  cloth: 'Fabric: a sheet of many linked points. Off: none made, those on the disc taken away',
  grains: 'Sand: hundreds of small grains that pour and heap. Off: none poured, those on the disc taken away',
  particle: "Smoke, Steam, Haze, Heavy Fog, Dander, Fire and Plasma: streams of drifting sprites (cheaper: they don't collide). Off: none made, those on the disc taken away",
};

/**
 * The panels, one template for both renderers (the windowed one in App.jsx,
 * the XR one in XRMenuPanel.jsx), stacked top to bottom: each { id, toggle:
 * { id, icon, label }, title, corner?, status?, open, items, labels? } (items and
 * labels: see menuItems, possibleLabels). Closed, a panel shows only its
 * toggle button, top left; open, the title beside it, `corner` ({ id,
 * label, title, widest }: a small button) in the top-right corner, and its items beneath.
 *
 * Options: the gear, the title, the scene scale, the XR status line, the
 * menu. `menu`: { open, status, items, labels, scale }.
 */
export function optionsPanel({ scale, ...menu }) {
  return {
    id: 'options',
    toggle: { id: MENU_TOGGLE, icon: 'gear', label: menu.open ? 'Hide options' : 'Show options' },
    title: MENU_TITLE,
    corner: {
      id: SCALE_RESET,
      label: scaleLabel(scale),
      title: scale === 1 ? 'Scene scale: real size. In XR, hold both grips in mid-air and move your hands apart or together to scale it' : 'Scene scale. Press for real size',
      widest: '1:9.9',
    },
    ...menu,
  };
}

/**
 * The View panel, as in grid-game-threejs: one button, never opened, that
 * switches between the Normal view and XR: HMD Stereo, showing the one it
 * switches to (outside XR the headset, in XR the monitor).
 */
export function viewPanel(inXR) {
  const label = inXR ? 'Normal view' : 'XR: HMD Stereo';
  return { id: 'view', toggle: { id: VIEW_TOGGLE, icon: inXR ? 'monitor' : 'vr', label }, title: label, open: false, items: [] };
}

/**
 * The Edit panel (its id still 'tools'), like grid-game-threejs's Control menu (windowed in the
 * top-right corner; in XR on the right controller): three dropdowns, the tool in
 * use, the model Add Object makes and the material it makes it of.
 * `state`: { toolsOpen, tool, model, material, clip (what Copy took, if anything), dropdowns,
 * imported ([{ id, label }]: the models imported, see imports.js), inXR, groups }. Model is a group:
 * Import… first, then the dropdowns Polyhedral, Curved and Imported (each imported model with an X
 * (`remove`) to take it away), each reading "Name: Model" while the model chosen is one of its.
 * A choice's `remove`: { id, title }, a button at its right end.
 */
const BUSY = 'Held back while the load is heavy (Physics → Load): fewer liquids, sand, cloth, soft bodies or gases, or lower detail, frees it';

/**
 * Edit → Material's contents, for the Edit panel (`prefix` '') or the Object menu (its own ids, so its
 * picks apply to the object): Random, then a dropdown for each kind, simplest first (the one holding
 * `current`: "Kind: Material"). The kinds switched off in Physics can't be chosen; nor, while the load's
 * heavy, the non-rigid ones (reddish, `warn`).
 */
export function materialList(state, current, prefix = '') {
  const material = MATERIAL_CHOICES.find((m) => m.value === current) ?? MATERIAL_CHOICES[0];
  const throttled = state.throttled ?? [];
  const materialChoice = ({ material: m, ...choice }) => {
    if (!m) return choice;
    if (!isAllowed(m, state.allowed)) return { ...choice, disabled: true, title: `Physics → ${ALLOW.find((a) => a.kind === materialKind(m)).label} is off` };
    if (throttled.includes(materialKind(m))) return { ...choice, disabled: true, warn: true, title: BUSY };
    return choice;
  };
  return [
    { id: `${prefix}${MATERIAL_RANDOM}`, label: 'Random', icon: 'material', title: 'A solid or liquid at random, each time' },
    ...MATERIAL_LISTS.map(({ id, name, icon }) => {
      const choices = MATERIAL_CHOICES.filter((c) => c.material && materialListOf(c.material) === id).map(materialChoice);
      const mine = choices.some((c) => c.value === material.value);
      // (every one held back, or the one chosen: the kind's button reddish too)
      const warn = choices.some((c) => c.warn) && (choices.every((c) => c.warn || c.disabled) || (mine && choices.find((c) => c.value === material.value)?.warn));
      return { id: `${prefix}${id}`, label: mine ? `${name}: ${material.label}` : name, icon, ...(warn && { warn: true, title: BUSY }), dropdown: dropdown(state, `${prefix}${id}`, choices, material.value) };
    }),
  ];
}

export function toolsPanel(state) {
  const tool = TOOLS.find((t) => t.value === state.tool) ?? TOOLS[0];
  const imported = (state.imported ?? []).map((m) => ({ value: m.id, label: m.label, icon: m.icon ? `shape:${m.id}` : 'imported', // (its outline: see silhouette.js)
    remove: { id: `${UNIMPORT_PREFIX}${m.id}`, title: `Remove ${m.label} from the list (and the cache)` } }));
  const lists = {
    modelPolyhedral: MODELS.filter((m) => !CURVED.includes(m.value)),
    modelCurved: MODELS.filter((m) => CURVED.includes(m.value)),
    modelImported: imported,
  };
  const model = [...MODELS, ...imported].find((m) => m.value === state.model) ?? MODELS[0];
  const modelItems = [
    { id: IMPORT_MODEL, label: 'Import…', icon: 'import', title: state.inXR ? 'Leave XR to choose a file' : 'Choose a 3D file (glTF / GLB, OBJ, STL, PLY or FBX) to add to Imported', disabled: state.inXR },
    ...MODEL_LISTS.map(({ id, name, icon }) => {
      const choices = lists[id];
      const mine = choices.some((m) => m.value === model.value);
      if (!choices.length) return { id, label: name, icon, disabled: true, title: 'Import a model first' };
      return { id, label: mine ? `${name}: ${model.label}` : name, icon, dropdown: dropdown(state, id, choices, model.value) };
    }),
  ];
  const material = MATERIAL_CHOICES.find((m) => m.value === state.material) ?? MATERIAL_CHOICES[0];
  const throttled = state.throttled ?? [];
  const busy = BUSY;
  const materialItems = materialList(state, state.material);
  // (Paste: nothing to paste until something's copied; a non-rigid one held back while the load's heavy)
  const clipHeld = state.clip && state.clip.material !== 'random' && throttled.includes(materialKind(materialById(state.clip.material)));
  const tools = TOOLS.map((t) =>
    t.value !== 'paste' ? t : !state.clip ? { ...t, disabled: true, title: 'Copy an object first' } : clipHeld ? { ...t, disabled: true, warn: true, title: busy } : t,
  );
  const items = [
    // (side by side; nothing to undo or redo: disabled)
    { id: 'undo', label: 'Undo', icon: 'undo', half: true, disabled: !state.canUndo, title: state.canUndo ? 'The scene back as it was before the last action (Ctrl+Z)' : 'Nothing to undo yet' },
    { id: 'redo', label: 'Redo', icon: 'redo', half: true, disabled: !state.canRedo, title: state.canRedo ? 'The action undone, done again (Ctrl+Y)' : 'Nothing to redo' },
    { id: 'tool', label: `Tool: ${tool.label}`, icon: tool.icon, dropdown: dropdown(state, 'tool', tools, state.tool) },
    // (the Color tool's: its colour, and a swatch opening the browser's colour picker)
    ...(state.tool === 'color'
      ? [
          {
            id: 'paintColor',
            label: `Color: ${(state.paintColor ?? PAINT_COLOR).toUpperCase()}`,
            icon: 'palette',
            color: { value: state.paintColor ?? PAINT_COLOR },
            title: state.inXR ? 'Leave XR to choose a colour' : 'The colour the Color tool paints objects',
          },
        ]
      : []),
    {
      id: 'model',
      label: `Model: ${model.label}`,
      icon: model.icon,
      group: { open: (state.groups ?? []).includes('model'), items: modelItems },
      title: 'What Add Object makes. Picking one takes up Add Object',
    },
    {
      id: 'material',
      label: `Material: ${material.label}`,
      icon: 'material',
      group: { open: (state.groups ?? []).includes('material'), items: materialItems },
      title: 'What Add Object makes things of',
    },
  ];
  return {
    id: 'tools',
    toggle: { id: TOOLS_TOGGLE, icon: 'edit', label: state.toolsOpen ? 'Hide edit' : 'Show edit' },
    title: 'Edit',
    open: state.toolsOpen,
    items,
    labels: [
      ...TOOLS.map((t) => `Tool: ${t.label}`),
      'Color: #WWWWWW',
      ...MODELS.map((m) => `Model: ${m.label}`),
      ...MODEL_LISTS.slice(0, 2).flatMap(({ id, name }) => [name, ...lists[id].map((m) => `${name}: ${m.label}`)]),
      ...MATERIAL_CHOICES.map((m) => `Material: ${m.label}`),
      ...MATERIAL_LISTS.flatMap(({ id, name }) => [name, ...MATERIAL_CHOICES.filter((c) => c.material && materialListOf(c.material) === id).map((c) => `${name}: ${c.label}`)]),
    ],
  };
}

/** Options → Background, in list order (passthrough last). */
export const BACKGROUNDS = ['solid', 'skybox', 'passthrough'];
const BACKGROUND_LABELS = { solid: 'Solid', skybox: 'Skybox', passthrough: 'Passthrough (XR Only)' };

/** The Vite + React starter's page colour, used for the Solid background. */
export const SOLID_BACKGROUND = '#242424';

/**
 * Options → View, in list order. Normal and the 3D views are windowed; the
 * rest are XR sessions. Phones get the phone views, headsets the HMD one.
 */
export const VIEWS = ['normal', 'sbs', 'sbsFull', 'hmd', 'phoneAR', 'phoneViewer'];
export const XR_VIEWS = ['hmd', 'phoneAR', 'phoneViewer'];
/** The windowed stereo views (see SideBySide.jsx): 3D Depth and 3D Convergence set their eyes. */
export const SCREEN_STEREO_VIEWS = ['sbs', 'sbsFull'];
const VIEW_LABELS = {
  normal: 'Normal',
  sbs: '3D: SBS (Half)',
  sbsFull: '3D: SBS (Full)',
  hmd: 'XR: HMD Stereo',
  phoneAR: 'XR: Phone AR',
  phoneViewer: 'XR: Phone Viewer',
};
const VIEW_ICONS = { normal: 'monitor', sbs: 'monitorSbs', sbsFull: 'monitorSbsFull', hmd: 'vr', phoneAR: 'phone', phoneViewer: 'phoneViewer' };

/**
 * The views this device can show. `env`: { phone, headset, xrSupported }.
 * A headset browser's own window can't show 3D: SBS usefully, so not there.
 */
export function availableViews(env) {
  return VIEWS.filter((view) => {
    if (SCREEN_STEREO_VIEWS.includes(view)) return !env.headset;
    if (view === 'hmd') return !env.phone && env.xrSupported;
    if (view === 'phoneAR' || view === 'phoneViewer') return env.phone;
    return true;
  });
}

/**
 * A label's setting name and its value, split at the first ": ". The panels
 * draw the name on the left and the value against the right edge.
 */
export function splitLabel(label) {
  const at = label.indexOf(': ');
  return at < 0 ? { name: label, value: '' } : { name: label.slice(0, at), value: label.slice(at + 2) };
}

export const PICK_PREFIX = 'pick:';

/** Physics → Physics Rate: simulation steps a second (more: steadier stacks and cloth, faster things caught, slower). */
export const PHYSICS_RATE = Object.freeze({ min: 30, max: 240, step: 30, default: 60 });
/** Physics → Grain Detail: how many grains a pour of liquid or sand has, a multiplier (for those made from now on). */
export const GRAIN_DETAIL = Object.freeze({ min: 0.25, max: 2, step: 0.25, default: 1 });
/** Physics → Cloth Detail: how fine a cloth's mesh is, a multiplier (for those made from now on). */
export const CLOTH_DETAIL = Object.freeze({ min: 0.25, max: 2, step: 0.25, default: 1 });
/** Display → Liquid Surface Detail: the metaballs' grid, cells a side. */
export const LIQUID_DETAIL = Object.freeze({ min: 24, max: 80, step: 8, default: 56 });

/** Accessibility → Volume: the sounds, 0 (off) to 100% (as grid-game-threejs's Sounds). */
export const VOLUME = Object.freeze({ min: 0, max: 1, step: 0.1, default: 1 });
/** Accessibility → Vibration: every buzz's strength, 0 (off) to 200% (above 100%: stronger, up to the controller's most; as in grid-game-threejs). */
export const VIBRATION = Object.freeze({ min: 0, max: 2, step: 0.1, default: 1 });
/** Controls → Gyro Sensitivity: how far the view turns for a turn of the controller (as archery-threejs's and earth-threejs's). */
export const GYRO_SENSITIVITY = Object.freeze({ min: 0.25, max: 3, step: 0.25, default: 1 });

/** Accessibility → Text Size: a multiplier on the panels' text and icons, 75% to 200% (as in grid-game-threejs). */
export const TEXT_SIZE = Object.freeze({ min: 0.75, max: 2, step: 0.25, default: 1 });

/** `value` within `spec` ({ min, max, step, default }), snapped to its steps. */
export function snapToSlider(spec, value) {
  const n = value == null || value === '' ? NaN : Number(value); // (nothing saved: the default, not 0)
  const v = Math.min(spec.max, Math.max(spec.min, Number.isFinite(n) ? n : spec.default));
  return +(Math.round(v / spec.step) * spec.step).toFixed(4);
}

const SLIDE_PREFIX = 'slide:';
const SLIDE_END_PREFIX = 'slideEnd:';
/** The id a slider sends to set `value`: "slide:<id>=<value>" (a pointer's press or drag, the gaze's stare). */
export const slideId = (id, value) => `${SLIDE_PREFIX}${id}=${value}`;
/** A "slide:<id>=<value>" id's { id, value }, or null for any other id. */
export function parseSlide(slide) {
  if (!slide?.startsWith(SLIDE_PREFIX)) return null;
  const [id, value] = slide.slice(SLIDE_PREFIX.length).split('=');
  return { id, value: Number(value) };
}
/** The id a slider sends when it's let go ("slideEnd:<id>"), and back: the slider's id, or null. */
export const slideEndId = (id) => `${SLIDE_END_PREFIX}${id}`;
export const parseSlideEnd = (id) => (id?.startsWith(SLIDE_END_PREFIX) ? id.slice(SLIDE_END_PREFIX.length) : null);

/** Display → 3D Depth: the eyes' separation, a share of the usual 64 mm, 0 (flat) to 200%. */
export const STEREO_DEPTH = Object.freeze({ min: 0, max: 2, step: 0.1, default: 1 });

/**
 * Display → 3D Convergence: how far away, in metres, things sit at the
 * screen's depth; nearer ones come out of it, farther ones go behind.
 */
export const STEREO_CONVERGENCE = Object.freeze({ min: 0.5, max: 20, step: 0.5, default: 10 });

const percent = (v) => `${Math.round(v * 100)}%`;
const metres = (v) => `${v.toFixed(1)} m`;

/**
 * A dropdown: the button shows the current choice, and when it is open
 * (in `state.dropdowns`), lists every choice beneath it. `choices`:
 * [{ value, label, icon?, disabled?, title? }]. Choosing one sends "pick:<id>:<index>".
 */
function dropdown(state, id, choices, current) {
  return {
    open: state.dropdowns.includes(id),
    options: choices.map((choice, i) => ({ ...choice, id: `${PICK_PREFIX}${id}:${i}`, selected: choice.value === current })),
  };
}

/**
 * What can be focused in `panel` (for the thumbsticks: see Grab.jsx), top to
 * bottom as drawn: its toggle button, and open, its items, the settings of
 * its open groups and the choices of its open dropdowns, each { id, parent
 * (the open group or dropdown it's in, or null), slider? }. Disabled ones are skipped.
 */
/**
 * The Object menu (transformMenu.js: the Transform menu, its first name), for object `body` (its def): its close
 * button, then Grab, Scale and Rotate (each shows the frame's handles for it; Grab and Rotate not while it isn't
 * Movable), Movable (Off: locked where it is; solid ones only), Gravity, Color (the colour picker, for it),
 * Material (Edit → Material's contents, picking one makes it of that) and Delete. `state`: App's, for the
 * Material list (which kinds are allowed, held back, the open dropdowns and groups).
 */
export function transformPanel(state, body) {
  const gravity = body.gravity !== false;
  const movable = body.movable !== false;
  const solid = !materialById(body.material)?.simulation; // (a liquid, sand, cloth or soft body can't be locked)
  const locked = movable ? {} : { disabled: true, title: 'Movable is off: it is locked where it is' };
  const material = MATERIAL_CHOICES.find((m) => m.value === body.material) ?? MATERIAL_CHOICES[0];
  const colorTitle = state.inXR ? 'Leave XR to choose a colour' : 'Its colour, from the colour picker';
  const items = materialList(state, body.material, TRANSFORM_MATERIAL_PREFIX);
  return {
    id: 'transform',
    toggle: { id: TRANSFORM.close, icon: 'remove', label: 'Close' },
    title: 'Object',
    open: true,
    labels: [
      'Grab', 'Scale', 'Rotate', 'Color', 'Gravity: On', 'Gravity: Off', 'Movable: On', 'Movable: Off', 'Attach', 'Detach', 'Copy/Paste', 'Delete', // (its width the same, whatever it shows)
      ...MATERIAL_CHOICES.map((m) => `Material: ${m.label}`),
      ...MATERIAL_LISTS.flatMap(({ id, name }) => [name, ...MATERIAL_CHOICES.filter((c) => c.material && materialListOf(c.material) === id).map((c) => `${name}: ${c.label}`)]),
    ],
    items: [
      { id: TRANSFORM.grab, label: 'Grab', icon: 'grab', title: 'Arrowheads on its axes: drag one to move it along that axis (G)', ...locked },
      { id: TRANSFORM.scale, label: 'Scale', icon: 'scale', title: 'Cubes on its axes: drag one to stretch it along that axis (S)' },
      { id: TRANSFORM.rotate, label: 'Rotate', icon: 'rotate', title: 'Arcs about its axes: drag an arrowhead to turn it about that axis (R)', ...locked },
      { id: TRANSFORM.color, label: 'Color', icon: 'palette', color: { value: body.color ?? materialById(body.material)?.look.color ?? '#ffffff' }, disabled: state.inXR, title: colorTitle },
      {
        id: TRANSFORM.material,
        label: `Material: ${material.label}`,
        icon: 'material',
        group: { open: (state.groups ?? []).includes(TRANSFORM.material), items },
        title: 'Make it of another material, where it is',
      },
      { id: TRANSFORM.gravity, label: `Gravity: ${gravity ? 'On' : 'Off'}`, icon: gravity ? 'gravity' : 'gravityOff', title: 'Whether it falls (Off: it floats where it is put)' },
      {
        id: TRANSFORM.movable,
        label: `Movable: ${movable ? 'On' : 'Off'}`,
        icon: movable ? 'movable' : 'fixed',
        ...(solid ? { title: 'Whether it can move (Off: locked where it is, as the platform is: nothing moves it, nor can it be picked up)' } : { disabled: true, title: 'Solid objects only' }),
      },
      {
        id: TRANSFORM.attach,
        label: 'Attach',
        icon: 'attach',
        ...(!solid || body.fluid
          ? { disabled: true, title: 'Solid objects only' }
          : !movable
            ? locked
            : state.inXR
              ? { disabled: true, title: 'Leave XR to attach' }
              : { title: 'Join it to the nearest object within 5 cm: A, Enter or a click on that one (outlined grey) joins them; B or Esc, not' }),
      },
      {
        id: TRANSFORM.detach,
        label: 'Detach',
        icon: 'detach',
        ...(state.attached ? { title: 'Undo its attachments: it and every object it is attached to come apart' } : { disabled: true, title: 'Not attached to anything' }),
      },
      { id: TRANSFORM.copy, label: 'Copy/Paste', icon: 'copy', title: 'Copy it, and take up Paste to put copies down' },
      { id: TRANSFORM.delete, label: 'Delete', icon: 'delete', title: 'Take it out of the scene' },
    ],
  };
}

export function focusables(panel) {
  const out = [{ id: panel.toggle.id, parent: null }];
  if (!panel.open) return out;
  const walk = (items, parent) => {
    for (const item of items) {
      if (item.disabled || item.readout) continue;
      out.push({ id: item.id, parent, slider: item.slider });
      if (item.dropdown?.open)
        for (const option of item.dropdown.options) {
          if (!option.disabled) out.push({ id: option.id, parent: item.id });
          if (option.remove) out.push({ id: option.remove.id, parent: item.id }); // (its X, after it)
        }
      if (item.group?.open) walk(item.group.items, item.id);
    }
  };
  walk(panel.items, null);
  return out;
}

/** Every setting in `items`, the ones inside groups included. */
export function settingItems(items) {
  return items.flatMap((item) => (item.group ? item.group.items : [item]));
}

/** The dropdown choice a "pick:<id>:<index>" id names, from `items`: { id, value } or null. */
export function pickedChoice(items, pickId) {
  const rest = pickId.slice(PICK_PREFIX.length);
  const id = rest.slice(0, rest.lastIndexOf(':')); // (at the last colon: an id may hold colons, the Object menu's do)
  const index = rest.slice(rest.lastIndexOf(':') + 1);
  const option = settingItems(items).find((item) => item.id === id)?.dropdown?.options[Number(index)];
  return option && !option.disabled ? { id, value: option.value } : null;
}

/**
 * Items: the groups File, Physics, Controls, Display and Accessibility, { id, label, icon, group: { open, items } },
 * which, when open (in `state.groups`), list their settings beneath, indented like
 * a dropdown's choices. Settings: { id, label ("Name: Value", see splitLabel),
 * icon, disabled?, title?, dropdown?, slider?, half? }. `half`: drawn half as wide, two to a row with the
 * next half one (Physics' Allow toggles). `slider`: { min, max, step, value }. `dropdown`: { open, options: [{ id,
 * label, value, selected, icon?, disabled?, title? }] }, drawn with a chevron at the
 * far right and, when open, its options beneath. `env`: { passthroughAvailable,
 * views (available), phone, checking }.
 */
export function menuItems(state, env) {
  const settings = settingsById(state, env);
  const group = (id, label, icon, ids) => ({
    id,
    label,
    icon,
    group: { open: state.groups.includes(id), items: ids.map((setting) => settings[setting]) },
  });
  // Controls: the gyro's settings, then a drawing of what the input last touched does (controlsGuide.js)
  const input = env.input ?? 'mk';
  const controls = group('controls', `Controls: ${INPUT_NAMES[input]}`, 'controls', ['gyroTurning', 'gyroSensitivity', 'findGyro']);
  if (controls.group.open) controls.group.guide = controlsGuide(input, CONTROLS);
  return [
    group('file', 'File', 'file', ['new', 'save', 'open']),
    group('physics', 'Physics', 'physics', ['load', 'gravity', 'simulation', 'globalAxes', 'physicsRate', 'grainDetail', 'clothDetail', ...ALLOW.map((a) => a.id), 'reset']),
    controls,
    group('display', 'Display', 'display', ['view', 'stereoDepth', 'stereoConvergence', 'background', 'grid', 'collisionMesh', 'reflections', 'refraction', 'shadows', 'glowLights', 'surfaceDetail', 'liquidSurfaces', 'liquidDetail', 'particles', 'vsync', 'xrResolution']),
    group('accessibility', 'Accessibility', 'accessibility', ['volume', 'vibration', 'textSize', 'controllerGuide']),
  ];
}

function settingsById(state, env) {
  const xrMissing = !env.views.some((view) => XR_VIEWS.includes(view));
  const screenStereo = SCREEN_STEREO_VIEWS.includes(state.view);
  const inXRView = XR_VIEWS.includes(state.view);
  const gyro = env.gyro ?? {}; // { supported (WebHID), name (the connected pad, or null), status }
  const noWebHID = "This browser can't read a gamepad's gyro (it needs WebHID: Chrome or Edge on a computer)";
  const perf = env.perf ?? { load: 0, heavy: false, cpuMs: 0, frameMs: 0, budgetMs: 1000 / 60 };
  const items = [
    // --- Physics: the load, a readout (perf.js): the page's work per frame against the frame's time; reddish while heavy ---
    {
      id: 'load',
      label: `Load: ${percent(Math.min(perf.load, 9.99))}`,
      icon: 'load',
      readout: true,
      ...(perf.heavy && { warn: true }),
      title: `Each frame's work ${perf.cpuMs.toFixed(1)} ms of its ${perf.budgetMs.toFixed(1)} ms (${Math.round(1000 / Math.max(1, perf.frameMs))} frames a second).${
        perf.heavy ? ' Heavy: new liquids, sand, cloth, soft bodies and gases are held back until it eases' : ' Over 70% for a second, new liquids, sand, cloth, soft bodies and gases are held back'
      }`,
    },
    // --- Controls: a gamepad's gyro turns and tilts the view, beside the right stick (gyro.js; as earth-threejs) ---
    {
      id: 'gyroTurning',
      label: `Gyro Turning: ${gyro.name ? (state.gyroTurning ? 'On' : 'Off') : 'No Gyro Found'}`,
      icon: state.gyroTurning && gyro.name ? 'gyroOn' : 'gyroOff',
      disabled: !gyro.name || inXRView,
      title: inXRView
        ? 'Not in XR: the headset turns you there'
        : gyro.name
          ? 'Turning the controller turns the view (left / right) and tilts it (up / down), as well as the right stick; the reticle aims with it'
          : gyro.supported
            ? 'No gyro found in a gamepad: Find Gyro Controller picks one (a PlayStation, PS4-style or Switch Pro controller; not one in Xbox mode)'
            : noWebHID,
    },
    {
      id: 'gyroSensitivity',
      label: `Gyro Sensitivity: ${percent(state.gyroSensitivity)}`,
      icon: 'gyroOn',
      slider: { ...GYRO_SENSITIVITY, value: state.gyroSensitivity },
      disabled: !gyro.name || inXRView,
      title: gyro.name ? 'How far the view turns for a turn of the controller (100%: as far)' : 'No gyro found in a gamepad',
    },
    {
      id: 'findGyro',
      label: gyro.name ? `Gyro Controller: ${gyro.name}` : gyro.status ? `Find Gyro Controller: ${gyro.status}` : 'Find Gyro Controller',
      icon: 'gyroOn',
      disabled: !gyro.supported || inXRView,
      title: gyro.supported
        ? "Browsers don't pass a gamepad's gyro on: click here and pick the controller (PlayStation 4 or 5, Switch Pro) to read it directly. Once picked, it's found again by itself"
        : noWebHID,
    },
    {
      id: 'stereoDepth',
      label: `3D Depth: ${percent(state.stereoDepth)}`,
      icon: 'stereoDepth',
      slider: { ...STEREO_DEPTH, value: state.stereoDepth },
      disabled: !screenStereo,
      title: screenStereo ? 'How far apart the eyes are: more for stronger 3D, 0% for flat' : 'Needs a 3D View Mode',
    },
    {
      id: 'stereoConvergence',
      label: `3D Convergence: ${metres(state.stereoConvergence)}`,
      icon: 'stereoConvergence',
      slider: { ...STEREO_CONVERGENCE, value: state.stereoConvergence },
      disabled: !screenStereo,
      title: screenStereo
        ? "The distance that sits at the screen's depth: nearer comes out of the screen, farther goes behind it"
        : 'Needs a 3D View Mode',
    },
    {
      id: 'background',
      label: `Background: ${BACKGROUND_LABELS[state.background]}`,
      icon: state.background,
      dropdown: dropdown(
        state,
        'background',
        BACKGROUNDS.map((b) => {
          const unavailable = b === 'passthrough' && !env.passthroughAvailable;
          return {
            value: b,
            label: BACKGROUND_LABELS[b],
            icon: b, // (as the field shows it)
            disabled: unavailable,
            title: unavailable ? 'Passthrough needs an XR headset or a phone camera' : undefined,
          };
        }),
        state.background,
      ),
    },
    {
      id: 'view',
      label: `View Mode: ${VIEW_LABELS[state.view]}`,
      icon: VIEW_ICONS[state.view],
      // every view, the ones this device can't show disabled
      dropdown: dropdown(
        state,
        'view',
        VIEWS.map((view) => {
          const unavailable = !env.views.includes(view);
          return {
            value: view,
            label: VIEW_LABELS[view],
            icon: VIEW_ICONS[view],
            disabled: unavailable,
            title: unavailable ? viewUnavailableReason(view, env) : undefined,
          };
        }),
        state.view,
      ),
      title: xrMissing && !env.checking ? "WebXR isn't available here. Open the page in a headset browser over HTTPS for XR." : undefined,
    },
    { id: 'gravity', label: `Gravity: ${state.gravity ? 'On' : 'Off'}`, icon: state.gravity ? 'gravity' : 'gravityOff', title: 'Off: objects float where they are let go' },
    { id: 'simulation', label: `Simulation: ${state.paused ? 'Paused' : 'Running'}`, icon: state.paused ? 'pause' : 'play' },
    {
      id: 'globalAxes',
      label: `Transform Axes: ${state.globalAxes ? 'Global' : 'Local'}`,
      icon: state.globalAxes ? 'axesGlobal' : 'axesLocal',
      title: 'The axes Grab, Scale and Rotate work along. Local: the object\'s own, turning with it. Global: the world\'s, fixed (Shift+A, the gamepad\'s Select)',
    },
    ...ALLOW.map(({ id, kind, label, icon }) => {
      const on = state.allowed?.[kind] !== false;
      return { id, label: `${label}: ${on ? 'On' : 'Off'}`, icon: on ? icon : `${icon}Off`, title: ALLOW_TITLES[kind], half: true };
    }),
    { id: 'new', label: 'New Scene', icon: 'newScene', title: 'Clear the disc: every object gone (Physics → Reset Objects brings back ten objects)' },
    { id: 'save', label: 'Save Scene (.glb)', icon: 'save', title: 'Download the scene as glTF, which Blender imports (File → Import → glTF 2.0)' },
    { id: 'open', label: 'Open Scene (.glb)', icon: 'open', title: 'Load a scene saved here, or one from Blender that kept its custom properties' },
    {
      id: 'volume',
      label: `Volume: ${state.volume > 0 ? percent(state.volume) : 'Off'}`,
      icon: state.volume > 0 ? 'soundOn' : 'soundOff',
      slider: { ...VOLUME, value: state.volume },
      title: 'Objects striking and sliding on each other, sounding like what they are made of (M: mute)',
    },
    {
      id: 'vibration',
      label: `Vibration: ${state.vibration > 0 ? percent(state.vibration) : 'Off'}`,
      icon: state.vibration > 0 ? 'vibrationOn' : 'vibrationOff',
      slider: { ...VIBRATION, value: state.vibration },
      title: "The controllers' buzz: touching, picking up and striking things (above 100%: stronger)",
    },
    {
      id: 'physicsRate',
      label: `Physics Rate: ${state.physicsRate} Hz`,
      icon: 'play',
      slider: { ...PHYSICS_RATE, value: state.physicsRate },
      title: 'Simulation steps a second: more holds stacks and cloth steadier and catches fast things, but costs more',
    },
    {
      id: 'grainDetail',
      label: `Grain Detail: ${percent(state.grainDetail)}`,
      icon: 'liquidOff',
      slider: { ...GRAIN_DETAIL, value: state.grainDetail },
      title: 'How many grains a pour of liquid or sand is made of (finer and slower above 100%), for those made from now on',
    },
    {
      id: 'clothDetail',
      label: `Cloth Detail: ${percent(state.clothDetail)}`,
      icon: 'detailOn',
      slider: { ...CLOTH_DETAIL, value: state.clothDetail },
      title: "How fine a cloth's mesh is (finer folds, slower above 100%), for those made from now on",
    },
    { id: 'reset', label: 'Reset Objects', icon: 'rotate', title: 'Ten objects dropped onto the disc again, each a shape at random; the objects made are cleared' },
    {
      id: 'reflections',
      label: `Reflections: ${state.reflections ? 'On' : 'Off'}`,
      icon: state.reflections ? 'reflectionsOn' : 'reflectionsOff',
      title: 'On: objects mirror their surroundings, metals most. Off: lit by the lights alone (faster)',
    },
    {
      id: 'grid',
      label: `Show Grid: ${state.grid ? 'On' : 'Off'}`,
      icon: state.grid ? 'gridOn' : 'gridOff',
      title: 'Thin grey lines every 10 cm through the space over the disc, up to 2 m: to judge sizes and distances',
    },
    {
      id: 'collisionMesh',
      label: `Show Collision Mesh: ${state.collisionMesh ? 'On' : 'Off'}`,
      icon: state.collisionMesh ? 'collisionOn' : 'collisionOff',
      title: 'Each object\'s collider, the shape it bumps with, in purple lines: dashed where its surface hides them',
    },
    // the effects that cost the most, each to be turned down where frames run short (in XR most of all)
    {
      id: 'refraction',
      label: `Refraction: ${state.refraction ? 'On' : 'Off'}`,
      icon: state.refraction ? 'refractionOn' : 'refractionOff',
      title: 'On: glass, water, ice and the like bend what is seen through them, by their index of refraction (not in XR). Off: plainly see-through (faster)',
    },
    {
      id: 'shadows',
      label: `Shadows: ${state.shadows ? 'On' : 'Off'}`,
      icon: state.shadows ? 'shadowsOn' : 'shadowsOff',
      title: "The sun's shadows (faster off)",
    },
    {
      id: 'glowLights',
      label: `Glow Lights: ${state.glowLights ? 'On' : 'Off'}`,
      icon: state.glowLights ? 'glowOn' : 'glowOff',
      title: 'Glowing things (lava, fire, kryptonite...) light what is around them. Off: they still glow (faster)',
    },
    {
      id: 'surfaceDetail',
      label: `Surface Detail: ${state.surfaceDetail ? 'On' : 'Off'}`,
      icon: state.surfaceDetail ? 'detailOn' : 'detailOff',
      title: "The materials' bumps and patches of shine (grain, hammering, cracks...). Off: smooth (faster)",
    },
    {
      id: 'liquidSurfaces',
      label: `Liquid Surfaces: ${state.liquidSurfaces ? 'Smooth' : 'Droplets'}`,
      icon: state.liquidSurfaces ? 'liquidOn' : 'liquidOff',
      title: 'Smooth: a liquid drawn as one surface round its droplets (metaballs). Droplets: each drawn as a drop (faster)',
    },
    {
      id: 'liquidDetail',
      label: `Liquid Surface Detail: ${state.liquidDetail}`,
      icon: 'liquidOn',
      slider: { ...LIQUID_DETAIL, value: state.liquidDetail },
      title: "How fine a liquid's smooth surface is: its grid's cells a side (fewer: faster)",
    },
    {
      id: 'particles',
      label: `Particles: ${state.particles === 'low' ? 'Low' : 'High'}`,
      icon: state.particles === 'low' ? 'particlesLow' : 'particlesHigh',
      title: 'How much smoke, steam, fire, fog, sparks and dust (Low: about a third)',
    },
    {
      id: 'vsync',
      label: `VSync: ${state.vsync ? 'On' : 'Off'}`,
      icon: state.vsync ? 'vsyncOn' : 'vsyncOff',
      title: 'On: a frame per display refresh. Off: frames as fast as they can be drawn (not in XR)',
    },
    {
      id: 'xrResolution',
      // (fixed when an XR session starts: changed during one, the session starts again when the slider's let go)
      label: `XR Resolution: ${percent(state.xrResolution)}${state.xrResolutionActive != null && state.xrResolution !== state.xrResolutionActive ? ' (on release)' : ''}`,
      icon: 'xrResolution',
      slider: { ...XR_RESOLUTION, value: state.xrResolution },
      disabled: !inXRView,
      title: inXRView ? "The headset's resolution: lower draws faster" : 'Needs an XR View Mode',
    },
    {
      id: 'textSize',
      label: `Text Size: ${percent(state.textSize)}`,
      icon: 'textSize',
      slider: { ...TEXT_SIZE, value: state.textSize },
    },
    {
      id: 'controllerGuide',
      label: `XR Control Guides: ${state.controllerGuide ? 'On' : 'Off'}`,
      icon: state.controllerGuide ? 'controllerGuideOn' : 'controllerGuideOff',
      title: "In XR, labels beside the controllers' buttons saying what they do",
    },
  ];
  return Object.fromEntries(items.map((item) => [item.id, item]));
}

/** Why this device can't show `view` (see availableViews). */
function viewUnavailableReason(view, env) {
  if (SCREEN_STEREO_VIEWS.includes(view)) return `A headset's browser can't show ${VIEW_LABELS[view]}`;
  if (view === 'phoneAR' || view === 'phoneViewer') return 'Needs a phone';
  if (env.phone) return 'Needs a headset';
  return env.checking ? 'Checking for WebXR…' : "WebXR isn't available here. Open the page in a headset browser over HTTPS for XR.";
}

/**
 * Every label the settings can show in this environment, so both panels can
 * size themselves to the widest one and not change width as values change.
 * (The groups' labels are short, so they don't set it; the panels also fit
 * the dropdowns' choices, two to a row.)
 */
function labelSets(env) {
  const labels = new Set();
  const sliderNames = new Set(); // (a slider's row is its label and a track)
  const halfNames = new Set(); // (two to a row: the panel fits two of the widest side by side)
  const backgrounds = BACKGROUNDS.filter((b) => b !== 'passthrough' || env.passthroughAvailable);
  for (const flag of [false, true])
    for (const background of backgrounds)
      for (const view of env.views)
        for (const item of Object.values(settingsById({ physicsRate: 60, grainDetail: 1, clothDetail: 1, liquidDetail: 56, gravity: flag, paused: flag, grid: flag, collisionMesh: flag, reflections: flag, refraction: flag, shadows: flag, glowLights: flag, surfaceDetail: flag, liquidSurfaces: flag, particles: flag ? 'high' : 'low', volume: 1, vibration: 1, background, view, dropdowns: [], textSize: 1, controllerGuide: flag, vsync: flag, xrResolution: 1, xrResolutionActive: null, stereoDepth: 1, stereoConvergence: 10, gyroTurning: flag, gyroSensitivity: 1, globalAxes: flag }, env))) {
          labels.add(item.label);
          if (item.slider) sliderNames.add(splitLabel(item.label).name);
          if (item.half) halfNames.add(splitLabel(item.label).name);
        }
  // the sliders' widest values, and XR Control Guides both ways
  labels.add(`Text Size: ${percent(TEXT_SIZE.max)}`);
  labels.add(`Volume: ${percent(VOLUME.max)}`);
  labels.add(`Physics Rate: ${PHYSICS_RATE.max} Hz`);
  labels.add(`Grain Detail: ${percent(GRAIN_DETAIL.max)}`);
  labels.add(`Cloth Detail: ${percent(CLOTH_DETAIL.max)}`);
  labels.add(`Liquid Surface Detail: ${LIQUID_DETAIL.max}`);
  labels.add(`Vibration: ${percent(VIBRATION.max)}`);
  labels.add(`XR Resolution: ${percent(XR_RESOLUTION.max)} (on release)`);
  labels.add(`3D Depth: ${percent(STEREO_DEPTH.max)}`);
  labels.add(`3D Convergence: ${metres(STEREO_CONVERGENCE.max)}`);
  for (const flag of [false, true]) {
    for (const a of ALLOW) labels.add(`${a.label}: ${flag ? 'On' : 'Off'}`);
    labels.add(`XR Control Guides: ${flag ? 'On' : 'Off'}`);
    labels.add(`VSync: ${flag ? 'On' : 'Off'}`);
  }
  for (const name of Object.values(INPUT_NAMES)) labels.add(`Controls: ${name}`);
  labels.add('Load: 999%');
  // the gyro's, whatever's connected
  labels.add('Gyro Turning: No Gyro Found');
  labels.add(`Gyro Sensitivity: ${percent(GYRO_SENSITIVITY.max)}`);
  labels.add('Find Gyro Controller: No Gyro in It');
  labels.add('Gyro Controller: PS4-Style Controller');
  return { labels: [...labels], sliderNames: [...sliderNames], halfNames: [...halfNames] };
}

export const possibleLabels = (env) => labelSets(env).labels;
/** The names of the sliders among possibleLabels: the windowed panel sizes their rows with a track. */
export const possibleSliderNames = (env) => labelSets(env).sliderNames;
/** The names of the half-width settings among possibleLabels: the panels fit two of them to a row. */
export const possibleHalfNames = (env) => labelSets(env).halfNames;

/** `items` with each run of half-width ones (see menuItems) gathered in pairs: each entry an item, or { pair: [item, item?] }. */
export function pairHalves(items) {
  const out = [];
  for (const item of items) {
    const last = out[out.length - 1];
    if (item.half && last?.pair && last.pair.length < 2) last.pair.push(item);
    else out.push(item.half ? { pair: [item] } : item);
  }
  return out;
}
