// Options menu model shared by the windowed panel (DOM) and the XR panel
// (drawn on a canvas): five groups, File, Physics, Controls, Display and Accessibility, each
// opening a list of setting buttons beneath it, each "Name: Value". A
// dropdown opens a list of choices beneath it (a chevron on its right); a
// slider sets a value along its track; the rest toggle when pressed.

import { XR_RESOLUTION } from './xrResolution.js';
import { MATERIALS, isAllowed, materialKind } from './materials.js';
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
 * The tools, in the Tools dropdown: Select picks objects up; Copy takes an
 * object (its shape, material and size), Paste makes another like it, Delete
 * takes one away; each shape (see shapes.js) makes one where you click.
 */
export const TOOLS = [
  { value: 'select', label: 'Select', icon: 'select' },
  { value: 'copy', label: 'Copy', icon: 'copy' },
  { value: 'paste', label: 'Paste', icon: 'paste' },
  { value: 'delete', label: 'Delete', icon: 'delete' },
  ...Object.values(SHAPES).map((s) => ({ value: s.id, label: s.label, icon: s.id === 'cube' ? 'shape' : s.id === 'sphere' ? 'sphere' : `shape:${s.id}` })),
];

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
 * top-right corner; in XR on the right controller): two dropdowns, the tool in
 * use and the material the shape tools make things of.
 * `state`: { toolsOpen, tool, material, clip (what Copy took, if anything), dropdowns }.
 */
export function toolsPanel(state) {
  const tool = TOOLS.find((t) => t.value === state.tool) ?? TOOLS[0];
  const material = MATERIAL_CHOICES.find((m) => m.value === state.material) ?? MATERIAL_CHOICES[0];
  // (the kinds switched off in Physics can't be chosen)
  const materials = MATERIAL_CHOICES.map(({ material: m, ...choice }) => {
    if (!m || isAllowed(m, state.allowed)) return choice;
    const kind = ALLOW.find((a) => a.kind === materialKind(m));
    return { ...choice, disabled: true, title: `Physics → ${kind.label} is off` };
  });
  // (Paste: nothing to paste until something's copied)
  const tools = TOOLS.map((t) => (t.value === 'paste' && !state.clip ? { ...t, disabled: true, title: 'Copy an object first' } : t));
  const items = [
    { id: 'tool', label: `Tool: ${tool.label}`, icon: tool.icon, dropdown: dropdown(state, 'tool', tools, state.tool) },
    {
      id: 'material',
      label: `Material: ${material.label}`,
      icon: 'material',
      dropdown: dropdown(state, 'material', materials, material.value),
      title: 'What Cube and Sphere make things of',
    },
  ];
  return {
    id: 'tools',
    toggle: { id: TOOLS_TOGGLE, icon: 'edit', label: state.toolsOpen ? 'Hide edit' : 'Show edit' },
    title: 'Edit',
    open: state.toolsOpen,
    items,
    labels: [...TOOLS.map((t) => `Tool: ${t.label}`), ...MATERIAL_CHOICES.map((m) => `Material: ${m.label}`)],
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
export const CLOTH_DETAIL = Object.freeze({ min: 0.5, max: 2, step: 0.25, default: 1 });
/** Display → Liquid Surface Detail: the metaballs' grid, cells a side. */
export const LIQUID_DETAIL = Object.freeze({ min: 24, max: 80, step: 8, default: 56 });

/** Accessibility → Volume: the sounds, 0 (off) to 100% (as grid-game-threejs's Sounds). */
export const VOLUME = Object.freeze({ min: 0, max: 1, step: 0.1, default: 1 });
/** Accessibility → Vibration: every buzz's strength, 0 (off) to 200% (above 100%: stronger, up to the controller's most; as in grid-game-threejs). */
export const VIBRATION = Object.freeze({ min: 0, max: 2, step: 0.1, default: 1 });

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
export function focusables(panel) {
  const out = [{ id: panel.toggle.id, parent: null }];
  if (!panel.open) return out;
  const walk = (items, parent) => {
    for (const item of items) {
      if (item.disabled) continue;
      out.push({ id: item.id, parent, slider: item.slider });
      if (item.dropdown?.open) for (const option of item.dropdown.options) if (!option.disabled) out.push({ id: option.id, parent: item.id });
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
  const [id, index] = pickId.slice(PICK_PREFIX.length).split(':');
  const option = settingItems(items).find((item) => item.id === id)?.dropdown?.options[Number(index)];
  return option && !option.disabled ? { id, value: option.value } : null;
}

/**
 * Items: the groups File, Physics, Controls, Display and Accessibility, { id, label, icon, group: { open, items } },
 * which, when open (in `state.groups`), list their settings beneath, indented like
 * a dropdown's choices. Settings: { id, label ("Name: Value", see splitLabel),
 * icon, disabled?, title?, dropdown?, slider? }. `slider`: { min, max, step, value }. `dropdown`: { open, options: [{ id,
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
  // Controls: no settings, but a drawing of what the input last touched does (controlsGuide.js)
  const input = env.input ?? 'mk';
  const controlsOpen = state.groups.includes('controls');
  const controls = {
    id: 'controls',
    label: `Controls: ${INPUT_NAMES[input]}`,
    icon: 'controls',
    group: { open: controlsOpen, items: [], guide: controlsOpen ? controlsGuide(input, CONTROLS) : null },
  };
  return [
    group('file', 'File', 'file', ['new', 'save', 'open']),
    group('physics', 'Physics', 'physics', ['gravity', 'simulation', 'physicsRate', 'grainDetail', 'clothDetail', ...ALLOW.map((a) => a.id), 'reset']),
    controls,
    group('display', 'Display', 'display', ['view', 'stereoDepth', 'stereoConvergence', 'background', 'grid', 'reflections', 'refraction', 'shadows', 'glowLights', 'surfaceDetail', 'liquidSurfaces', 'liquidDetail', 'particles', 'vsync', 'xrResolution']),
    group('accessibility', 'Accessibility', 'accessibility', ['volume', 'vibration', 'textSize', 'controllerGuide']),
  ];
}

function settingsById(state, env) {
  const xrMissing = !env.views.some((view) => XR_VIEWS.includes(view));
  const screenStereo = SCREEN_STEREO_VIEWS.includes(state.view);
  const inXRView = XR_VIEWS.includes(state.view);
  const items = [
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
    ...ALLOW.map(({ id, kind, label, icon }) => {
      const on = state.allowed?.[kind] !== false;
      return { id, label: `${label}: ${on ? 'On' : 'Off'}`, icon: on ? icon : `${icon}Off`, title: ALLOW_TITLES[kind] };
    }),
    { id: 'new', label: 'New Scene', icon: 'newScene', title: 'Clear the disc: every object gone (Physics → Reset Objects brings back the ten cubes)' },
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
    { id: 'reset', label: 'Reset Objects', icon: 'rotate', title: 'The ten starting cubes dropped onto the disc again; the objects made are cleared' },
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
  const backgrounds = BACKGROUNDS.filter((b) => b !== 'passthrough' || env.passthroughAvailable);
  for (const flag of [false, true])
    for (const background of backgrounds)
      for (const view of env.views)
        for (const item of Object.values(settingsById({ physicsRate: 60, grainDetail: 1, clothDetail: 1, liquidDetail: 56, gravity: flag, paused: flag, grid: flag, reflections: flag, refraction: flag, shadows: flag, glowLights: flag, surfaceDetail: flag, liquidSurfaces: flag, particles: flag ? 'high' : 'low', volume: 1, vibration: 1, background, view, dropdowns: [], textSize: 1, controllerGuide: flag, vsync: flag, xrResolution: 1, xrResolutionActive: null, stereoDepth: 1, stereoConvergence: 10 }, env))) {
          labels.add(item.label);
          if (item.slider) sliderNames.add(splitLabel(item.label).name);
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
  return { labels: [...labels], sliderNames: [...sliderNames] };
}

export const possibleLabels = (env) => labelSets(env).labels;
/** The names of the sliders among possibleLabels: the windowed panel sizes their rows with a track. */
export const possibleSliderNames = (env) => labelSets(env).sliderNames;
