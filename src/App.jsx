import Well from './Well.jsx';
import { LINK_PREFIX, openLink } from './about.js';
import { attachingId } from './Attach.jsx';
import { Fragment, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Canvas, addAfterEffect, addEffect } from '@react-three/fiber';
import { XR, createXRStore, useXRSessionModeSupported } from '@react-three/xr';
import Scene from './Scene.jsx';
import { useTheme } from './useTheme.js';
import Icon from './Icon.jsx';
import { headerIcons, shownOrbit } from './headerLabel.js';
import { getLastInput, subscribeLastInput, watchXRInput } from './controlsGuide.js';
import { phoneARSessionInit } from './PhoneStereo.jsx';
import { XR_RESOLUTION, setXRViewportScale } from './xrResolution.js';
import { CardboardOverlay, canUseCardboard, enterCardboard, exitCardboard } from './Cardboard.jsx';
import { platformBody, startingBodies, withNewId } from './Physics.jsx';
import { captureScene, getHistory, record, redo, setupHistory, subscribeHistory, undo } from './history.js';
import { openScene, saveScene } from './sceneFile.js';
import { initSound, playPauseChime, playTick, setVolume, wakeSoundInXR } from './sound.js';
import { useViewKeys } from './viewKeys.js';
import { gyroName, gyroSupported, requestGyro, restoreGyro, subscribeGyro } from './gyro.js';
import { focusMenu, gyroUse, orbitMode } from './Gamepad.jsx';
import CameraPanel from './eye/CameraPanel.jsx';
import HeadGuide from './eye/HeadGuide.jsx';
import { ALLOW_CAMERAS, CAMERA_DEFAULTS, CAMERA_SLIDERS, CAMERA_TOGGLES } from './eye/options.js';
import { AUTO, choosePad, useGamepads } from './gamepads.js';
import { useCameraTracking } from './eye/useCameraTracking.js';
import { axisSpace, modeLabel } from './Gizmo.jsx';
import { getMenuFocus, setMenuFocus, subscribeMenuFocus } from './menuFocus.js';
import { getPicker, ColorPicker, cancelPicker, openPicker } from './ColorPicker.jsx';
import { TRANSFORM, TRANSFORM_MATERIAL_PREFIX, TRANSFORM_PREFIX, closeTransformMenu, getTransformMenu, subscribeTransformMenu, transformActions } from './transformMenu.js';
import { PERFORMANCE_TOGGLE, getPerf, perfFrameEnd, perfFrameStart, performancePanel, setPerf, subscribePerf, watchPerf } from './perf.js';
import { Stopped, rememberError, takeLastError } from './Recovery.jsx';
import { setVibration } from './grip.js';
import { isAllowed, materialById, materialKind } from './materials.js';
import { importModel, loadImports, pickModelFile, removeImport } from './imports.js';
import {
  ALLOW,
  MENU_TOGGLE,
  PICK_PREFIX,
  MATERIAL_CHOICES,
  SCALE_RESET,
  scaleLabel,
  TOOLS,
  TOOL_PREFIX,
  FLOW_ROOT,
  ADD_OBJECT,
  allItems,
  flowLabels,
  listOf,
  toolRefused,
  MODELS,
  IMPORT_MODEL,
  PAINT_COLOR,
  parseColor,
  colorId,
  MODEL_LISTS,
  MATERIAL_LISTS,
  MATERIAL_RANDOM,
  UNIMPORT_PREFIX,
  THROTTLED_KINDS,
  TOOLS_TOGGLE,
  VIEW_TOGGLE,
  TEXT_SIZE,
  STEREO_CONVERGENCE,
  STEREO_DEPTH,
  SCREEN_STEREO_VIEWS,
  splitLabel,
  XR_VIEWS,
  availableViews,
  menuItems,
  optionsPanel,
  parseSlide,
  parseSlideEnd,
  pickedChoice,
  possibleLabels,
  possibleHalfNames,
  pairHalves,
  possibleSliderNames,
  settingItems,
  transformPanel,
  slideEndId,
  slideId,
  snapToSlider,
  VIBRATION,
  GYRO_SENSITIVITY,
  VOLUME,
  CLOTH_DETAIL,
  GRAIN_DETAIL,
  LIQUID_DETAIL,
  PHYSICS_RATE,
  toolsPanel,
  viewPanel,
  VIEW_ICONS,
} from './menu.js';
import { isToggle, switchState, toggleProps } from './toggle.js';

// How the display settings work:
//   Background (Solid / Skybox / Passthrough): what is behind the disc. Changes live.
//   View: picks from the views this device supports (see menu.js):
//     Normal and 3D: SBS (Half, for 3D TVs; Full, for phone viewers like
//     Cardboard) are windowed; 3D Depth and 3D Convergence set their eyes.
//     The XR views start a session, only from a tap, as browsers require.
//
// XR: HMD Stereo (headsets) starts an AR session where supported (so every
// background, passthrough included, can be switched live), otherwise VR.
// XR: Phone AR / Phone Viewer start one AR session (tracked by ARCore) that
// the app draws as one view, or two lens-corrected eyes for a phone viewer;
// switching between the two is live. Phones without AR get a view steered by
// the motion sensors instead, with the rear camera for passthrough.

// kept as a reference: the store reads it whenever a session starts
const xrOptions = {
  // controllers and hands get ray / touch pointers by default; the grips pick
  // up objects and panels themselves (see Grab.jsx), so no grab pointers on the controllers
  // (minDistance 0: the default 0.2 m is divided by the player's scale, so with the scene enlarged
  // the ray passed through anything within reach: at 2.5:1, over a metre)
  controller: { grabPointer: false, rayPointer: { minDistance: 0 } },
  frameRate: 'high',
  // headset emulator on localhost during development only
  emulate: import.meta.env.DEV ? 'metaQuest3' : false,
  foveation: 0.5,
  frameBufferScaling: undefined, // Options → Display → XR Resolution, set as each session starts (see enterXR)
};
const store = createXRStore(xrOptions);
// (development only: the store, for driving XR sessions from tests and the console)
if (import.meta.env.DEV) window.__xrStore = store;

/**
 * The phone AR session: the library's defaults plus raw camera access, for
 * passthrough in stereo, and the store's DOM overlay, for the menu in Phone AR.
 */
function enterPhoneAR() {
  xrOptions.customSessionInit = phoneARSessionInit(store.getState().domOverlayRoot);
  try {
    return store.enterAR(); // session options are built synchronously here
  } finally {
    xrOptions.customSessionInit = undefined;
  }
}

/**
 * Phones and tablets, whose WebXR shows a single view. Detected by the
 * device rather than by WebXR support: some phone browsers also report VR.
 */
function isPhone() {
  if (isHeadsetBrowser()) return false;
  return /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) && canUseCardboard();
}

/** A headset's own browser (Quest, Pico, Wolvic). */
function isHeadsetBrowser() {
  return /OculusBrowser|Quest|Pico|Wolvic/i.test(navigator.userAgent);
}

// `list` with `id` added, or taken out if it was there
/** `id` added to the list, or taken out if there; added, it closes the others at its level (`siblings`), to save the panel's height (threejs-ui). */
const toggleAlone = (id, siblings) => (list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list.filter((x) => !siblings.includes(x)), id]);

// Accessibility settings and XR Resolution are remembered in this browser
const TOOLS_KEY = 'physics-sandbox.tools';
const REFLECTIONS_KEY = 'physics-sandbox.reflections';
const EFFECTS_KEY = 'physics-sandbox.effects';
const DETAIL_KEY = 'physics-sandbox.detail';

/** The simulation's resolutions (Physics) and the liquids' surface's (Display), as last left. */
function loadDetail() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(DETAIL_KEY)) ?? {};
  } catch {
    // (the defaults)
  }
  return {
    physicsRate: snapToSlider(PHYSICS_RATE, saved.physicsRate),
    grainDetail: snapToSlider(GRAIN_DETAIL, saved.grainDetail),
    clothDetail: snapToSlider(CLOTH_DETAIL, saved.clothDetail),
    liquidDetail: snapToSlider(LIQUID_DETAIL, saved.liquidDetail),
  };
}

/**
 * Display's costly effects, as last left: { refraction, shadows, glowLights,
 * surfaceDetail, liquidSurfaces (metaballs), particles ('high' / 'low') }.
 * At first all on, but Refraction off in a headset (it draws the scene again).
 */
function loadEffects() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(EFFECTS_KEY)) ?? {};
  } catch {
    // (the defaults)
  }
  const flag = (key, fallback) => (typeof saved[key] === 'boolean' ? saved[key] : fallback);
  return {
    refraction: flag('refraction', !isHeadsetBrowser()),
    shadows: flag('shadows', true),
    glowLights: flag('glowLights', true),
    surfaceDetail: flag('surfaceDetail', true),
    liquidSurfaces: flag('liquidSurfaces', true),
    grid: flag('grid', false),
    collisionMesh: flag('collisionMesh', false),
    globalAxes: flag('globalAxes', false), // (Scene → Transform Axes: Global)
    particles: saved.particles === 'low' ? 'low' : 'high',
  };
}

function loadReflections() {
  try {
    return JSON.parse(localStorage.getItem(REFLECTIONS_KEY)) !== false;
  } catch {
    return true;
  }
}

const ACCESSIBILITY_KEY = 'physics-sandbox.accessibility';
const XR_RESOLUTION_KEY = 'physics-sandbox.xrResolution';
const VSYNC_KEY = 'physics-sandbox.vsync';
const ALLOW_KEY = 'physics-sandbox.allow';
const NONE = Object.freeze([]); // (no kinds held back)
const CONTROLS_KEY = 'physics-sandbox.controls'; // Controls → Orbit, Gyro Turning, Gyro Sensitivity, and the camera's (eye/options.js)

/** Controls, as last left: { orbit ('user' | 'object'), gamepad, gyroTurning, gyroSensitivity, and CAMERA_DEFAULTS' }. */
function loadControls() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(CONTROLS_KEY)) ?? {};
  } catch {
    // (storage blocked or unreadable: the defaults)
  }
  const camera = { ...CAMERA_DEFAULTS, ...(typeof saved.camera === 'string' && { camera: saved.camera }) };
  for (const id of CAMERA_TOGGLES) camera[id] = saved[id] === true;
  for (const [id, spec] of Object.entries(CAMERA_SLIDERS)) camera[id] = snapToSlider(spec, saved[id]);
  return { orbit: saved.orbit === 'object' ? 'object' : 'user', gamepad: typeof saved.gamepad === 'string' ? saved.gamepad : AUTO, gyroTurning: saved.gyroTurning === true, gyroSensitivity: snapToSlider(GYRO_SENSITIVITY, saved.gyroSensitivity), ...camera };
}

/** Scene's Allow toggles, as last left: { soft, jiggle, fluid, cloth, grains, particle }, each on unless switched off. */
function loadAllowed() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(ALLOW_KEY)) ?? {};
  } catch {
    // (the defaults)
  }
  return Object.fromEntries(ALLOW.map(({ kind }) => [kind, saved[kind] !== false]));
}
/** `bodies` without those of a kind switched off. */
const allowedBodies = (bodies, allowed) => bodies.filter((b) => isAllowed(materialById(b.material), allowed));

function loadVSync() {
  try {
    return JSON.parse(localStorage.getItem(VSYNC_KEY)) !== false;
  } catch {
    return true;
  }
}

const STEREO_KEY = 'physics-sandbox.stereo';

/** Display → 3D Depth and 3D Convergence: { stereoDepth, stereoConvergence }. */
function loadStereo() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STEREO_KEY)) ?? {};
  } catch {
    // (storage blocked or unreadable: the defaults)
  }
  return {
    stereoDepth: snapToSlider(STEREO_DEPTH, saved.stereoDepth),
    stereoConvergence: snapToSlider(STEREO_CONVERGENCE, saved.stereoConvergence),
  };
}

function loadXRResolution() {
  try {
    return snapToSlider(XR_RESOLUTION, JSON.parse(localStorage.getItem(XR_RESOLUTION_KEY)));
  } catch {
    return XR_RESOLUTION.default;
  }
}

/** The Edit panel: { tool, model, material, open }, as last left, but the tool: Select, always, to begin with (a shape saved as the tool, from before Add Object: that shape its model). */
function loadTools() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(TOOLS_KEY)) ?? {};
  } catch {
    // (the defaults)
  }
  return {
    tool: 'select', // (the page always starts in Select)
    model: MODELS.some((m) => m.value === saved.model) || /^imported-/.test(saved.model ?? '') ? saved.model : MODELS.some((m) => m.value === saved.tool) ? saved.tool : MODELS[0].value,
    material: MATERIAL_CHOICES.some((m) => m.value === saved.material) ? saved.material : 'random',
    paintColor: /^#[0-9a-f]{6}$/.test(saved.paintColor ?? '') ? saved.paintColor : PAINT_COLOR,
    open: false, // (closed as the page starts: it's open only while it has the focus)
  };
}

function loadAccessibility() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(ACCESSIBILITY_KEY)) ?? {};
  } catch {
    // (storage blocked or unreadable: the defaults)
  }
  return {
    volume: snapToSlider(VOLUME, saved.volume),
    vibration: snapToSlider(VIBRATION, saved.vibration),
    textSize: snapToSlider(TEXT_SIZE, saved.textSize),
    controllerGuide: saved.controllerGuide === true,
  };
}

function useViewerState() {
  // Scene's Allow toggles; a kind switched off is never in `bodies` (taken out however they come: made, pasted, opened, reset)
  const [allowed, setAllowed] = useState(loadAllowed);
  const allowedRef = useRef(allowed);
  allowedRef.current = allowed;
  const [bodies, setAllBodies] = useState(() => allowedBodies(startingBodies(), allowed)); // the objects (see Physics.jsx)
  const setBodies = useCallback((next) => setAllBodies((prev) => allowedBodies(typeof next === 'function' ? next(prev) : next, allowedRef.current)), []);
  useEffect(() => {
    setAllBodies((prev) => {
      const kept = allowedBodies(prev, allowed);
      return kept.length === prev.length ? prev : kept;
    });
    try {
      localStorage.setItem(ALLOW_KEY, JSON.stringify(allowed));
    } catch {
      // (not remembered)
    }
  }, [allowed]);
  const [gravity, setGravity] = useState(true);
  const [background, setBackground] = useState('skybox'); // 'solid' | 'skybox' | 'passthrough'
  const [screenView, setScreenView] = useState('normal'); // outside XR: 'normal' | 'sbs' | 'sbsFull'
  const [phoneStereo, setPhoneStereo] = useState(true); // phone XR: two lens-corrected eyes
  const [handheld, setHandheld] = useState(false); // the motion-sensor view is showing (phones without AR)
  const [paused, setPaused] = useState(false); // the simulation
  // a menu panel with the controls' focus (Options, the Edit panel, the Object menu) pauses it too; a soft chime each way
  const menuFocused = useSyncExternalStore(subscribeMenuFocus, getMenuFocus);
  const simPaused = paused || menuFocused;
  const wasPaused = useRef(simPaused);
  useEffect(() => {
    if (wasPaused.current === simPaused) return;
    wasPaused.current = simPaused;
    playPauseChime(simPaused);
  }, [simPaused]);
  const [keepXRPose, setKeepXRPose] = useState(false); // the XR session is starting again (XR Resolution)
  const [menuOpen, setMenuOpen] = useState(true); // shared by the windowed and XR panels
  const [tools, setTools] = useState(loadTools); // the Tools panel: { tool, material, open }, likewise
  const [reflections, setReflections] = useState(loadReflections); // Options → Display → Reflections
  useEffect(() => {
    try {
      localStorage.setItem(REFLECTIONS_KEY, JSON.stringify(reflections));
    } catch {
      // (not remembered)
    }
  }, [reflections]);
  const [effects, setEffects] = useState(loadEffects); // Options → Display's costly effects (see loadEffects)
  axisSpace.global = effects.globalAxes; // (read by the frame and the gamepad each frame)
  useEffect(() => {
    try {
      localStorage.setItem(EFFECTS_KEY, JSON.stringify(effects));
    } catch {
      // (not remembered)
    }
  }, [effects]);
  const [detail, setDetail] = useState(loadDetail); // Scene's and Display's resolutions (see loadDetail)
  useEffect(() => {
    try {
      localStorage.setItem(DETAIL_KEY, JSON.stringify(detail));
    } catch {
      // (not remembered)
    }
  }, [detail]);
  const [imported, setImported] = useState([]); // Model → Import's models, from the cache (imports.js): [{ id, label }]
  useEffect(() => {
    let live = true;
    loadImports().then((list) => {
      if (!live) return;
      setImported(list);
      // (a model remembered that's gone: the cube)
      setTools((t) => (/^imported-/.test(t.model) && !list.some((m) => m.id === t.model) ? { ...t, model: MODELS[0].value } : t));
    });
    return () => {
      live = false;
    };
  }, []);
  const [clip, setClip] = useState(null); // what the Copy tool took: { shape, material, transform?, fluid?, name }
  const [sceneScale, setSceneScale] = useState(1); // XR: both grips in mid-air scale it (see Grab.jsx)
  const [scaleReset, setScaleReset] = useState(0); // counts presses of the scale, each one back to real size
  useEffect(() => {
    try {
      localStorage.setItem(TOOLS_KEY, JSON.stringify(tools));
    } catch {
      // (not remembered)
    }
  }, [tools]);
  const [groups, setGroups] = useState([]); // the groups (Physics / Display / Accessibility) whose settings are open, likewise
  const [dropdowns, setDropdowns] = useState([]); // the dropdowns whose lists are open, likewise
  const [accessibility, setAccessibility] = useState(loadAccessibility); // { volume, vibration, textSize, controllerGuide }
  useEffect(() => setVolume(accessibility.volume), [accessibility.volume]);
  useEffect(() => setVibration(accessibility.vibration), [accessibility.vibration]);
  const [controls, setControls] = useState(loadControls); // { orbit, gyroTurning, gyroSensitivity }
  useEffect(() => {
    try {
      localStorage.setItem(CONTROLS_KEY, JSON.stringify(controls));
    } catch {
      // (not remembered)
    }
  }, [controls]);
  useEffect(() => {
    try {
      localStorage.setItem(ACCESSIBILITY_KEY, JSON.stringify(accessibility));
    } catch {
      // (not remembered)
    }
  }, [accessibility]);
  const [performanceOpen, setPerformanceOpen] = useState(false); // the Performance panel (perf.js): closed each time the page starts
  const [vsync, setVSync] = useState(loadVSync); // Options → Display → VSync (see FramePacing)
  useEffect(() => {
    try {
      localStorage.setItem(VSYNC_KEY, JSON.stringify(vsync));
    } catch {
      // (not remembered)
    }
  }, [vsync]);
  const [stereo, setStereo] = useState(loadStereo); // { stereoDepth, stereoConvergence }
  useEffect(() => {
    try {
      localStorage.setItem(STEREO_KEY, JSON.stringify(stereo));
    } catch {
      // (not remembered)
    }
  }, [stereo]);
  const [xrResolution, setXRResolution] = useState(loadXRResolution);
  const [xrResolutionActive, setXRResolutionActive] = useState(null); // the XR session's own (fixed when it starts), while in one
  useEffect(() => {
    try {
      localStorage.setItem(XR_RESOLUTION_KEY, JSON.stringify(xrResolution));
    } catch {
      // (not remembered)
    }
  }, [xrResolution]);
  // turned down during a session: shown at once, each eye drawn into less of the framebuffer
  useEffect(() => setXRViewportScale(xrResolution, xrResolutionActive), [xrResolution, xrResolutionActive]);
  // Text Size being dragged: only its label shows the new size, until it's let go (the panels
  // growing under the pointer as it moved would move the slider under it too)
  const [textSizeDragged, setTextSizeDragged] = useState(null);
  const dragged = useRef(null);
  const dragTextSize = (v) => setTextSizeDragged((dragged.current = snapToSlider(TEXT_SIZE, v)));
  const commitTextSize = () => {
    const v = dragged.current;
    if (v == null) return;
    dragged.current = null;
    setTextSizeDragged(null);
    setAccessibility((a) => ({ ...a, textSize: v }));
  };
  useEffect(() => {
    if (textSizeDragged == null) return;
    // (let go anywhere: the slider may not hear it)
    window.addEventListener('pointerup', commitTextSize);
    window.addEventListener('pointercancel', commitTextSize);
    return () => {
      window.removeEventListener('pointerup', commitTextSize);
      window.removeEventListener('pointercancel', commitTextSize);
    };
  }, [textSizeDragged != null]); // eslint-disable-line react-hooks/exhaustive-deps
  // Text Size: the windowed panel's text and icons (styles.css --text-scale)
  useEffect(() => {
    document.documentElement.style.setProperty('--text-scale', String(accessibility.textSize));
  }, [accessibility.textSize]);

  const actions = useMemo(
    () => ({
      setBodies,
      toggleGravity: () => setGravity((v) => !v),
      toggleAllowed: (kind) => setAllowed((a) => ({ ...a, [kind]: !a[kind] })),
      setGravity,
      setVolume: (v) => setAccessibility((a) => ({ ...a, volume: snapToSlider(VOLUME, v) })),
      setVibration: (v) => setAccessibility((a) => ({ ...a, vibration: snapToSlider(VIBRATION, v) })),
      toggleReflections: () => setReflections((v) => !v),
      setClip,
      setDetail: (id, value) => setDetail((d) => ({ ...d, [id]: snapToSlider({ physicsRate: PHYSICS_RATE, grainDetail: GRAIN_DETAIL, clothDetail: CLOTH_DETAIL, liquidDetail: LIQUID_DETAIL }[id], value) })),
      toggleEffect: (id) => setEffects((e) => ({ ...e, [id]: id === 'particles' ? (e.particles === 'low' ? 'high' : 'low') : !e[id] })),
      setSceneScale,
      resetScale: () => setScaleReset((n) => n + 1),
      setMaterial: (material) => setTools((t) => ({ ...t, material })),
      resetBodies: () => {
        record();
        setBodies(startingBodies());
      },
      setTool: (tool) => setTools((t) => ({ ...t, tool })),
      setPaintColor: (paintColor) => setTools((t) => ({ ...t, paintColor })),
      // (a model picked: Add Object, to make it)
      setModel: (model) => setTools((t) => ({ ...t, model, tool: 'add' })),
      // a model imported: in the list, and chosen to make
      addImported: (model) => {
        setImported((list) => [...list, model]);
        setTools((t) => ({ ...t, model: model.id, tool: 'add' }));
      },
      // an imported model removed: out of the list (the cube instead, if it was chosen)
      removeImported: (id) => {
        setImported((list) => list.filter((m) => m.id !== id));
        setTools((t) => (t.model === id ? { ...t, model: MODELS[0].value } : t));
      },
      // a panel opened or closed: every group and dropdown collapsed (Set Material then opens its Material)
      toggleTools: () => {
        setTools((t) => ({ ...t, open: !t.open }));
        setGroups([]);
        setDropdowns([]);
      },
      setBackground,
      setScreenView,
      setPhoneStereo,
      setHandheld,
      togglePause: () => setPaused((v) => !v),
      collapseAll: () => {
        setGroups([]);
        setDropdowns([]);
      },
      toggleMenu: () => {
        setMenuOpen((v) => !v);
        setGroups([]);
        setDropdowns([]);
      },
      // one group open at a time, and one dropdown in each: opening one closes the others beside it
      // (`items`: the panel's, to find them); a group closed takes its open dropdowns with it
      // (at any level: a group inside a group, the Edit panel's Add Object's Model and Material, beside its own siblings)
      toggleGroup: (id, items) => {
        const groups = (listOf(items, id) ?? items).filter((item) => item.group);
        setGroups(toggleAlone(id, groups.map((g) => g.id)));
        const hidden = settingItems(groups.filter((g) => g.id !== id)).map((item) => item.id);
        setDropdowns((list) => list.filter((x) => !hidden.includes(x)));
      },
      toggleDropdown: (id, items) => {
        const siblings = (listOf(items, id) ?? items).filter((item) => item.dropdown).map((item) => item.id);
        setDropdowns(toggleAlone(id, siblings));
      },
      closeDropdown: (id) => setDropdowns((list) => list.filter((x) => x !== id)),
      // the Edit panel's Material group open (the others shut), and in it only dropdown `list` (null: none)
      openMaterial: (list, items) => {
        const groups = items.filter((item) => item.group).map((g) => g.id);
        setGroups((open) => [...open.filter((x) => !groups.includes(x)), 'material']);
        const siblings = settingItems(items.filter((item) => item.group)).map((item) => item.id);
        setDropdowns((open) => [...open.filter((x) => !siblings.includes(x)), ...(list ? [list] : [])]);
      },
      dragTextSize,
      commitTextSize,
      toggleControllerGuide: () => setAccessibility((a) => ({ ...a, controllerGuide: !a.controllerGuide })),
      toggleOrbit: () => setControls((c) => ({ ...c, orbit: c.orbit === 'object' ? 'user' : 'object' })),
      setGamepad: (gamepad) => setControls((c) => ({ ...c, gamepad })),
      toggleGyroTurning: () => setControls((c) => ({ ...c, gyroTurning: !c.gyroTurning })),
      setCamera: (change) => setControls((c) => ({ ...c, ...change })), // (Camera Tracking's settings: eye/options.js)
      setGyroSensitivity: (v) => setControls((c) => ({ ...c, gyroSensitivity: snapToSlider(GYRO_SENSITIVITY, v) })),
      setXRResolution: (v) => setXRResolution(snapToSlider(XR_RESOLUTION, v)),
      togglePerformance: () => setPerformanceOpen((v) => !v), // (the other panels, and what they have open, left as they are)
      toggleVSync: () => setVSync((v) => !v),
      setStereoDepth: (v) => setStereo((s) => ({ ...s, stereoDepth: snapToSlider(STEREO_DEPTH, v) })),
      setStereoConvergence: (v) => setStereo((s) => ({ ...s, stereoConvergence: snapToSlider(STEREO_CONVERGENCE, v) })),
      setXRResolutionActive,
      setKeepXRPose,
    }),
    [],
  );

  const state = {
    bodies,
    gravity,
    allowed,
    tool: tools.tool,
    model: tools.model,
    imported,
    // (a material switched off in Physics: Random instead)
    material: tools.material === 'random' || isAllowed(materialById(tools.material), allowed) ? tools.material : 'random',
    toolsOpen: tools.open,
    paintColor: tools.paintColor,
    reflections,
    ...effects,
    ...detail,
    sceneScale,
    scaleReset,
    clip,
    background,
    passthrough: background === 'passthrough',
    screenView,
    stereo: phoneStereo,
    handheld,
    paused,
    simPaused, // (what the physics does: paused, or a menu focused)
    menuOpen,
    performanceOpen,
    groups,
    dropdowns,
    ...accessibility,
    ...controls,
    ...stereo,
    textSizeDragged,
    vsync,
    xrResolution,
    xrResolutionActive,
    keepXRPose,
  };
  return [state, actions];
}

/** `leaveTool`: a ref to what Esc does first: out of Add Object or Paste, back to Select (true if it did). */
function useKeyboard(actions, menuOpen, leaveTool) {
  const isOpen = useRef(menuOpen);
  isOpen.current = menuOpen;
  useEffect(() => {
    // Options opened with the focus, its button lit and the simulation paused, as a click or the gamepad's Start does
    // (windowed; closed, Gamepad.jsx's frame takes the focus away)
    const toggleOptions = () => {
      if (!isOpen.current && !getSessionActive()) focusMenu('options', MENU_TOGGLE);
      actions.toggleMenu();
    };
    const keymap = {
      // 1 to 5: the tools in order
      'Shift+KeyG': actions.toggleGravity, // (G alone: the selected object's Grab handles, Gizmo.jsx)
      'Shift+KeyA': () => actions.toggleEffect('globalAxes'), // Transform Axes: Local / Global
      KeyP: actions.togglePause,
      Enter: toggleOptions,
      NumpadEnter: toggleOptions,
      Escape: () => (!isOpen.current && leaveTool.current?.()) || toggleOptions(),
    };
    const onKey = (e) => {
      if (e.target.closest?.('input, select, textarea')) return;
      // Ctrl+Z: Undo; Ctrl+Y or Ctrl+Shift+Z: Redo (⌘ on a Mac); held, again and again
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyZ' || e.code === 'KeyY')) {
        e.preventDefault();
        if (e.code === 'KeyZ' && !e.shiftKey) undo();
        else redo();
        return;
      }
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; // (Alt + 2, 3, P: viewKeys.js)
      const action = (e.shiftKey && keymap[`Shift+${e.code}`]) || keymap[e.code];
      if (!action) return;
      e.preventDefault();
      action();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions, leaveTool]);
}

function useXRSupport() {
  const vr = useXRSessionModeSupported('immersive-vr');
  const ar = useXRSessionModeSupported('immersive-ar');
  return { vr, ar, checked: vr !== undefined || ar !== undefined };
}

const getSessionActive = () => store.getState().session != null;
const getSessionMode = () => store.getState().mode ?? null;
// the browser granted the session's DOM overlay (some don't)
const getDomOverlay = () => store.getState().session?.domOverlayState != null;

const describe = (e) => `${e?.name ?? 'Error'}${e?.message ? ` - ${e.message}` : ''}`;

/** "Name: Value": the name on the left, the value against the right edge; `toggle`: an On or Off as a switch (toggle.js). */
function Label({ text, toggle }) {
  const { name, value } = splitLabel(text);
  return (
    <span className="label">
      <span className="name">{value ? `${name}:` : name}</span>
      {value && (
        <span className="value" data-switch={toggle ? switchState(value) : undefined}>
          {value}
        </span>
      )}
    </span>
  );
}

/**
 * A `flow` panel's column widths, as CSS variables on its list (`ref`): --menu-col, its widest button as it would be
 * on its own, and --opt-col, its widest dropdown choice; its lists then fit as many of each across as their width
 * holds (styles.css `.menu-items.flow`). Measured from `measure`, an unseen copy of every label at its own width.
 */
function useFlowColumns(ref, measure, on) {
  useLayoutEffect(() => {
    const list = ref.current;
    const copy = measure.current;
    if (!on || !list || !copy) return;
    const update = () => {
      const buttons = copy.querySelector('.menu-measure-buttons');
      const choices = copy.querySelector('.menu-measure-choices');
      list.style.setProperty('--menu-col', `${Math.ceil(buttons?.offsetWidth ?? 0)}px`);
      list.style.setProperty('--opt-col', `${Math.ceil(choices?.offsetWidth ?? 0)}px`);
    };
    update();
    const watch = new ResizeObserver(update); // (Text Size changed, or the labels)
    watch.observe(copy.firstElementChild);
    return () => watch.disconnect();
  });
}

function MenuButtons({ items, labels, sliderNames = [], halfNames = [], onSelect, flow = false }) {
  const isHalf = (label) => halfNames.includes(splitLabel(label).name);
  const list = useRef(null);
  const measure = useRef(null);
  useFlowColumns(list, measure, flow);
  const choices = settingItems(items).flatMap((item) => (item.dropdown?.options ?? []).filter((option) => !option.remove));
  return (
    <div className={`menu-items${flow ? ' flow' : ''}`} ref={list} data-flow={flow ? FLOW_ROOT : undefined}>
      <MenuList items={items} onSelect={onSelect} />
      {flow && (
        // (unseen, out of the layout: every label and choice at its own width, for useFlowColumns)
        <div className="menu-measure" ref={measure} aria-hidden="true">
          <div className="menu-measure-in">
            <div className="menu-measure-buttons">
              {flowLabels(labels, items).filter((label) => !isHalf(label)).map((label) => (
                <div key={label} className="menu-btn">
                  <Icon name="shape" />
                  <Label text={label} toggle />
                  <Icon name="dropdown" />
                </div>
              ))}
            </div>
            <div className="menu-measure-choices">
              {choices.map((option) => (
                <div key={option.id} className="menu-option">
                  {option.icon && <Icon name={option.icon} />}
                  <span className="option-label">{option.label}</span>
                  <Icon name="check" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* invisible, zero-height copies of every possible label and dropdown
          choice, indented like the settings in a group: they set the panel's width */}
      <div className="menu-sizer menu-group" aria-hidden="true">
        {labels.filter((label) => !isHalf(label)).map((label) =>
          sliderNames.includes(splitLabel(label).name) ? (
            <div key={label} className="menu-btn menu-slider">
              <Icon name="shape" />
              <Label text={label} toggle />
              <input type="range" tabIndex={-1} />
            </div>
          ) : (
            <div key={label} className="menu-btn">
              <Icon name="shape" />
              <Label text={label} toggle />
              <Icon name="dropdown" />
            </div>
          ),
        )}
        {/* the half-width ones two to a row, so the panel fits two of the widest side by side */}
        <div className="menu-pair">
          {labels.filter(isHalf).map((label) => (
            <div key={label} className="menu-btn">
              <Icon name="shape" />
              <Label text={label} toggle />
            </div>
          ))}
        </div>
        <div className="menu-options">
          {/* (an imported model's name doesn't widen it: cut short instead) */}
          {settingItems(items).flatMap((item) =>
            (item.dropdown?.options ?? []).filter((option) => !option.remove).map((option) => (
              <div key={option.id} className="menu-option">
                {option.icon && <Icon name={option.icon} />}
                <span className="option-label">{option.label}</span>
                <Icon name="check" />
              </div>
            )),
          )}
        </div>
      </div>
    </div>
  );
}

/** Buttons, each followed when open by its group's settings or its dropdown's choices; half-width ones two to a row. */
function MenuList({ items, onSelect }) {
  return pairHalves(items).map((entry) =>
    entry.pair ? (
      <div key={entry.pair[0].id} className="menu-pair">
        {entry.pair.map((item) => menuEntry(item, onSelect))}
      </div>
    ) : (
      menuEntry(entry, onSelect)
    ),
  );
}

/** One button (and, open, its group's settings or its dropdown's choices). */
function menuEntry(item, onSelect) {
  const open = (item.group ?? item.dropdown)?.open;
  if (item.well) return <Well key={item.id} rows={item.well} links={item.links} />;
  if (item.color) {
    // a colour (as archery-threejs's): its value, and a swatch; pressed, it opens the colour picker (ColorPicker.jsx)
    return (
      <button key={item.id} type="button" className={`menu-btn menu-color${item.disabled ? ' disabled' : ''}`} disabled={item.disabled} title={item.title} data-menu-id={item.id} onClick={() => onSelect(item.id)}>
        <Icon name={item.icon} />
        <Label text={item.label} />
        <span className="menu-swatch" style={{ backgroundColor: item.color.value }} />
      </button>
    );
  }
  if (item.slider) {
    // a slider: its button's look, the track beneath the label when there's no room beside it
    const { min, max, step, value } = item.slider;
    return (
      <label key={item.id} className={`menu-btn menu-slider${item.disabled ? ' disabled' : ''}`} title={item.title} data-menu-id={item.id}>
        <Icon name={item.icon} />
        <Label text={item.label} />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={item.disabled}
          aria-label={splitLabel(item.label).name}
          onChange={(e) => onSelect(slideId(item.id, Number(e.target.value)))}
          onPointerUp={() => onSelect(slideEndId(item.id))}
          onKeyUp={() => onSelect(slideEndId(item.id))}
        />
      </label>
    );
  }
  return (
    <Fragment key={item.id}>
      <button
        className={`menu-btn${item.warn ? ' warn' : ''}`}
        data-menu-id={item.id}
        disabled={item.disabled}
        title={item.title}
        aria-expanded={item.group || item.dropdown ? open : undefined}
        {...toggleProps(item)}
        onClick={() => onSelect(item.id)}
      >
        <Icon name={item.icon} />
        <Label text={item.label} toggle={isToggle(item)} />
        {item.warn && <span className="menu-warning"><Icon name="warning" /></span>}
        {(item.group || item.dropdown) && <Icon name={open ? 'dropdownOpen' : 'dropdown'} />}
        {item.more && <Icon name="more" />}
      </button>
      {item.group?.open && (
        <div className="menu-group" data-flow={item.id}>
          <MenuList items={item.group.items} onSelect={onSelect} />
          {/* Controls: a drawing of what the input last touched does (controlsGuide.js) */}
          {item.group.guide && <div className="controls-guide" dangerouslySetInnerHTML={{ __html: item.group.guide.svg }} />}
        </div>
      )}
      {item.dropdown?.open && (
        <div className="menu-options" role="listbox" data-flow={item.id}>
          {item.dropdown.options.map((option) => {
            const button = (
              <button
                key={option.id}
                className={`menu-option${option.selected ? ' selected' : ''}${option.remove ? ' removable' : ''}${option.warn ? ' warn' : ''}`}
                role="option"
                data-menu-id={option.id}
                aria-selected={option.selected}
                disabled={option.disabled}
                title={option.title ?? (option.remove ? option.label : undefined)}
                onClick={() => onSelect(option.id)}
              >
                {option.icon && <Icon name={option.icon} />}
                <span className="option-label">{option.label}</span>
                {option.selected && <Icon name="check" />}
                {option.warn && <span className="menu-warning"><Icon name="warning" /></span>}
              </button>
            );
            if (!option.remove) return button;
            // an imported model: an X at its right end takes it away
            return (
              <div key={option.id} className="menu-choice">
                {button}
                <button className="menu-remove" data-menu-id={option.remove.id} title={option.remove.title} aria-label={option.remove.title} onClick={() => onSelect(option.remove.id)}>
                  <Icon name="remove" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </Fragment>
  );
}

/**
 * Calls `onOutside` for a click or tap outside `ref`'s element while
 * `active`. A drag (orbiting the view) isn't a click, so it leaves the
 * menu open. The click still reaches what was under it.
 */
function useClickOutside(ref, active, onOutside) {
  const latest = useRef(onOutside);
  latest.current = onOutside;
  useEffect(() => {
    if (!active) return;
    let down = null;
    const onDown = (e) => {
      // (the other panels, Tools, count as inside too)
      down = ref.current?.contains(e.target) || e.target.closest?.('.hud-stack') ? null : { x: e.clientX, y: e.clientY };
    };
    const onUp = (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) latest.current();
      down = null;
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointerup', onUp, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointerup', onUp, true);
    };
  }, [ref, active]);
}

/**
 * Page elements shown over a phone's AR session, in the store's DOM overlay
 * (the rest of the page is hidden while it runs). A tap on them stays with
 * them: it doesn't also select in the scene.
 */
function XROverlay({ children }) {
  const wrapper = useRef(null);
  useEffect(() => {
    const el = wrapper.current;
    const keep = (e) => e.preventDefault();
    el?.addEventListener('beforexrselect', keep);
    return () => el?.removeEventListener('beforexrselect', keep);
  }, []);
  const root = store.getState().domOverlayRoot;
  return root ? createPortal(<div ref={wrapper}>{children}</div>, root) : null;
}

/**
 * The windowed panels: draws the panels' template (menu.js optionsPanel,
 * viewPanel; see XRMenuPanel for XR), stacked in the top-left corner.
 * In 3D: SBS each eye gets its own copy in its half: in Half squeezed like
 * the scene, so the display stretches both back into one panel at screen
 * depth; in Full as it is, cut off at the half's edge.
 * `sbs`: null, 'half' or 'full'.
 * `resizable`: a handle at the bottom-right corner sets its width and the
 * height it may grow to (double-click it to fit the buttons again).
 * `panels`: the template's panels, Options first; `onSelect(id)` for their
 * buttons. A click outside them closes Options.
 */
/**
 * 3D: SBS draws each panel twice, a copy for each eye: scrolling either
 * copy's body (wheel, drag, keys, scrollbar) scrolls the other's to match,
 * so both eyes see the same. The copy last pointed at, touched or typed in
 * leads, and every frame the other is set to it: only ever one way, so the
 * two never pull against each other (as copying each scroll event both
 * ways did, its echo dragging a smooth or flung scroll back), and nothing
 * that scrolls one copy can leave the other behind.
 * `ref`: the element round both copies (.sbs-eyes).
 */
function useMirroredScroll(ref, active) {
  useEffect(() => {
    const root = ref.current;
    if (!active || !root) return;
    let leader = null; // the .sbs-eye last used; the first until then
    const onInput = (e) => {
      const eye = e.target instanceof Element && e.target.closest('.sbs-eye');
      if (eye) leader = eye;
    };
    const inputs = ['pointerdown', 'wheel', 'touchstart', 'keydown', 'focusin'];
    // (capture: seen before anything stops them)
    for (const type of inputs) root.addEventListener(type, onInput, { capture: true, passive: true });
    let frame;
    const sync = () => {
      const eyes = [...root.querySelectorAll('.sbs-eye')];
      const lead = eyes.includes(leader) ? leader : eyes[0];
      const bodies = lead ? [...lead.querySelectorAll('.hud-body')] : [];
      for (const eye of eyes) {
        if (eye === lead) continue;
        eye.querySelectorAll('.hud-body').forEach((body, i) => {
          const top = bodies[i]?.scrollTop;
          if (top != null && body.scrollTop !== top) body.scrollTop = top;
        });
      }
      frame = requestAnimationFrame(sync);
    };
    frame = requestAnimationFrame(sync);
    return () => {
      cancelAnimationFrame(frame);
      for (const type of inputs) root.removeEventListener(type, onInput, { capture: true });
    };
  }, [ref, active]);
}

const TWINS = ['button', '.menu-well a', '.hud-resize'].map((field) => `${field}:not(.menu-sizer *)`).join(', ');
/**
 * ...and what's lit in one eye's copy (pointed at, or focused by the keys; the gamepad's lights both itself: Gamepad.jsx) is lit in
 * the other's: `data-twin`, `hover` and / or `lit` (styles.css). Every panel's, the Object menu's and the Header Label's too.
 * Looked at each frame, as the panels are drawn anew.
 */
function useMirroredLight(active) {
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const look = () => {
      frame = requestAnimationFrame(look);
      for (const root of document.querySelectorAll('.sbs-eyes')) {
        const eyes = [...root.querySelectorAll('.sbs-eye')].map((eye) => [...eye.querySelectorAll(TWINS)]);
        if (eyes.length !== 2) continue;
        eyes.forEach((fields, k) => {
          fields.forEach((field, i) => {
            const twin = eyes[1 - k][i];
            const light = twin ? [twin.matches(':hover') && 'hover', twin.matches(':focus-visible') && 'lit'].filter(Boolean).join(' ') : '';
            if (light === (field.dataset.twin ?? '')) return;
            if (light) field.dataset.twin = light;
            else delete field.dataset.twin;
          });
        });
      }
    };
    look();
    return () => cancelAnimationFrame(frame); // (out of 3D: SBS, both copies go)
  }, [active]);
}

/** A panel's size, dragged to by its corner: { width, height } in px, or null (fitting its buttons); remembered by `id` (threejs-ui). */
function usePanelSize(id) {
  const key = `hudSize:${id}`;
  const [size, setSize] = useState(() => {
    try {
      const s = JSON.parse(localStorage.getItem(key));
      return s && Number.isFinite(s.width) && Number.isFinite(s.height) ? s : null;
    } catch {
      return null;
    }
  });
  const set = (s) => {
    setSize(s);
    try {
      if (s) localStorage.setItem(key, JSON.stringify(s));
      else localStorage.removeItem(key);
    } catch {
      // (storage full or blocked: kept till reload)
    }
  };
  return [size, set];
}

function Hud({ panels, right, onSelect, error, sbs, resizable }) {
  const panel = useRef(null);
  const [size, setSize] = usePanelSize('options');
  const [rightSize, setRightSize] = usePanelSize('tools');
  const [perfSize, setPerfSize] = usePanelSize('performance');
  useClickOutside(panel, panels[0].open, () => onSelect(MENU_TOGGLE));
  useMirroredScroll(panel, sbs);
  useMirroredLight(Boolean(sbs));
  const panelProps = { panels, onSelect, error, size: resizable ? size : null, onResize: resizable ? setSize : null, others: resizable ? { performance: { size: perfSize, onResize: setPerfSize } } : {} };
  // `right`: the Edit panel, in the top-right corner (resized by its bottom-left corner)
  const rightProps = right && { panels: right, onSelect, right: true, size: resizable ? rightSize : null, onResize: resizable ? setRightSize : null };
  if (!sbs)
    return (
      <>
        <HudPanel {...panelProps} panelRef={panel} />
        {rightProps && <HudPanel {...rightProps} />}
      </>
    );
  return (
    // one element around both copies: a click in either is inside the menu
    <div className={`sbs-eyes ${sbs}`} ref={panel}>
      {[0, 1].map((eye) => (
        <div key={eye} className="sbs-eye" aria-hidden={eye === 1 || undefined}>
          <HudPanel {...panelProps} stretch={sbs === 'half' ? 2 : 1} />
          {rightProps && <HudPanel {...rightProps} stretch={sbs === 'half' ? 2 : 1} />}
        </div>
      ))}
    </div>
  );
}

const HUD_MIN_WIDTH = 200;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const HUD_MIN_HEIGHT = 120;

/**
 * The bottom-right corner: dragging it resizes the panel. `stretch`: screen
 * px per panel px across, 2 for a copy squeezed into half the screen.
 */
function ResizeHandle({ stretch = 1, onResize, left = false }) {
  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const hud = handle.closest('.hud');
    const start = { x: e.clientX, y: e.clientY, width: hud.offsetWidth, height: hud.offsetHeight };
    handle.setPointerCapture(e.pointerId);
    const onMove = (m) =>
      onResize({
        // (the left corner, a panel on the right: wider as it's dragged left)
        width: clamp(start.width + (m.clientX - start.x) * stretch * (left ? -1 : 1), HUD_MIN_WIDTH, window.innerWidth - 24),
        height: clamp(start.height + m.clientY - start.y, HUD_MIN_HEIGHT, window.innerHeight - 24),
      });
    const onEnd = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onEnd);
      handle.removeEventListener('pointercancel', onEnd);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onEnd);
    handle.addEventListener('pointercancel', onEnd);
  };
  return <div className={`hud-resize${left ? ' left' : ''}`} onPointerDown={onPointerDown} onDoubleClick={() => onResize(null)} title="Resize (double-click to fit)" />;
}

/** The panels, top to bottom; `panelRef` on them together. The first (Options) takes `size` and `onResize`; Performance shows `error`, at its foot; `others`: { panel id: { size, onResize } }. */
function HudPanel({ others = {}, panelRef, panels, onSelect, error, size, onResize, stretch, right }) {
  return (
    <div className={`hud-stack${right ? ' hud-stack-right' : ''}`} ref={panelRef}>
      {panels.map((panel, i) => (
        <Panel
          key={panel.id}
          panel={panel}
          onSelect={onSelect}
          error={panel.id === 'performance' ? error : null}
          size={i === 0 ? size : others[panel.id]?.size}
          onResize={i === 0 ? onResize : others[panel.id]?.onResize}
          stretch={stretch}
          right={right}
        />
      ))}
    </div>
  );
}

/**
 * The Header Label (headerLabel.js), at the top in the middle: the mode icons (the View Mode, Orbit: User / Object, the input last touched,
 * Gyro Turning, Head Turning and Head Tracking while on), then what's in hand: the selected object's transform mode (Grab, Scale, Rotate:
 * Gizmo.jsx's, read each frame, as it isn't React state), else the tool. Orbit's icon flips while Shift's held with
 * the mouse and keyboard (Shift + right-drag: the other orbit mode). Last, the scene scale; pressed, back to real size.
 */
function HeaderLabel({ tool, view, scale, onSelect, sbs, tracking }) {
  const input = useSyncExternalStore(subscribeLastInput, getLastInput);
  const [mode, setMode] = useState(null);
  const [orbit, setOrbit] = useState(false);
  const [gyro, setGyro] = useState(false);
  useEffect(() => {
    let frame;
    const tick = () => {
      setMode(attachingId() != null ? 'Attach' : modeLabel()); // (attach mode: Attach.jsx)
      setOrbit(shownOrbit(orbitMode.on)); // (Controls → Orbit: Gamepad.jsx's orbitMode)
      setGyro(gyroUse.on);
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, []);
  const label = (
    <div className="header-label">
      <span className="header-icons">
        {headerIcons({ view: VIEW_ICONS[view], orbit, input, gyro, headTurning: tracking.headTurning, headTracking: tracking.headTracking }).map((name) => (
          <Icon key={name} name={name} />
        ))}
      </span>
      <span className="header-text">{mode ?? tool}</span>
      <span className="header-scale">
        {scale === 1 ? (
          <span title="Scene scale: real size">{scaleLabel(scale)}</span>
        ) : (
          <button type="button" onClick={() => onSelect(SCALE_RESET)} title="Scene scale. Press for real size">
            {scaleLabel(scale)}
          </button>
        )}
      </span>
    </div>
  );
  if (!sbs) return label;
  // 3D: SBS: one in each eye, at the top of its half
  return (
    <div className={`sbs-eyes ${sbs}`}>
      {[0, 1].map((eye) => (
        <div key={eye} className="sbs-eye" aria-hidden={eye === 1 || undefined}>
          {label}
        </div>
      ))}
    </div>
  );
}

/**
 * The Transform context menu, windowed: one panel beside the selected object (Scene.jsx places it each
 * frame, `.hud-context`). Escape or a press outside it closes it.
 */
function TransformMenu({ panel, onSelect, sbs }) {
  const [size, setSize] = usePanelSize('transform'); // (its bottom-right corner resizes it, remembered)
  useEffect(() => {
    const onDown = (e) => {
      if (!(e.target instanceof Element) || !e.target.closest('.hud-context, [data-panel="performance"]')) closeTransformMenu();
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation(); // (not Options too)
      closeTransformMenu();
      playTick();
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
  const menu = (
    <div className="hud-stack hud-context" style={{ visibility: 'hidden' }}>
      <Panel panel={panel} onSelect={onSelect} size={size} onResize={setSize} stretch={sbs === 'half' ? 2 : 1} />
    </div>
  );
  if (!sbs) return menu;
  // 3D: SBS: a copy in each eye, as the other panels (Scene.jsx's TransformPlacement places each by its eye's view)
  return (
    <div className={`sbs-eyes ${sbs}`}>
      {[0, 1].map((eye) => (
        <div key={eye} className="sbs-eye" aria-hidden={eye === 1 || undefined}>
          {menu}
        </div>
      ))}
    </div>
  );
}

/** One panel of the template: its toggle button, top left; open, its title beside it and its items beneath. */
function Panel({ panel, onSelect, error, size, onResize, stretch, right }) {
  const { toggle, open } = panel;
  // (a panel with items opens and closes; one without is just its button)
  const button = (
    <button
      className="collapse"
      data-menu-id={toggle.id}
      onClick={() => onSelect(toggle.id)}
      aria-label={toggle.label}
      aria-expanded={panel.items.length ? open : undefined}
      title={toggle.label}
    >
      <Icon name={toggle.icon} />
    </button>
  );
  // collapsed, the panel keeps only its button, which stays where it was
  if (!open) {
    return (
      <aside className="hud collapsed" data-panel={panel.id}>
        <header>{button}</header>
      </aside>
    );
  }
  return (
    <aside className="hud" data-panel={panel.id} style={size ? { '--hud-width': `${size.width}px`, '--hud-height': `${size.height}px` } : undefined}>
      <header>
        {button}
        <h1>{panel.title}</h1>
        {panel.corner && (
          <button className="corner" onClick={() => onSelect(panel.corner.id)} title={panel.corner.title}>
            {panel.corner.label}
          </button>
        )}
      </header>

      <div className="hud-body">
        {panel.status && <p className="stats">{panel.status}</p>}
        <MenuButtons items={panel.items} labels={panel.labels} sliderNames={panel.sliderNames} halfNames={panel.halfNames} onSelect={onSelect} flow={panel.flow} />
        {error && (
          <p className="note error" role="alert">
            {error}
          </p>
        )}
      </div>
      {onResize && <ResizeHandle stretch={stretch} onResize={onResize} left={right} />}
    </aside>
  );
}

export default function App() {
  const [viewerState, actions] = useViewerState();
  const [theme, setTheme] = useTheme('physics-sandbox'); // Options → Display → Theme
  const leaveTool = useRef(null);
  useKeyboard(actions, viewerState.menuOpen, leaveTool);
  useEffect(initSound, []);
  // the objects' Rapier bodies, by id (see Physics.jsx): where they are now, for saving
  const registry = useMemo(() => new Map(), []);
  // Undo / Redo: snapshots of the objects, taken as each action starts (see history.js)
  const bodiesNow = useRef(viewerState.bodies);
  bodiesNow.current = viewerState.bodies;
  useEffect(
    () =>
      setupHistory({
        capture: () => captureScene(bodiesNow.current, registry),
        restore: (snapshot) => actions.setBodies(snapshot.map(withNewId)), // (each made afresh where it was)
      }),
    [registry, actions],
  );
  const history = useSyncExternalStore(subscribeHistory, getHistory);

  const support = useXRSupport();
  const phone = useMemo(isPhone, []);
  const headset = useMemo(isHeadsetBrowser, []);
  const sessionActive = useSyncExternalStore(store.subscribe, getSessionActive);
  const input = useSyncExternalStore(subscribeLastInput, getLastInput); // (the input last touched: Options → Controls shows it)
  // Controls → Gyro Turning: the pad picked before is found again by itself; Gyro Controller picks one (gyro.js)
  const gyro = useSyncExternalStore(subscribeGyro, gyroName);
  const [gyroStatus, setGyroStatus] = useState(null);
  useEffect(() => {
    restoreGyro();
  }, []);
  // the mouse's arrow hidden while another input (a gamepad, the XR controllers) was last touched; moved, it's back
  useEffect(() => {
    document.documentElement.classList.toggle('no-cursor', input !== 'mk');
  }, [input]);
  const sessionMode = useSyncExternalStore(store.subscribe, getSessionMode);
  const domOverlay = useSyncExternalStore(store.subscribe, getDomOverlay);
  const inXR = sessionActive || viewerState.handheld;
  const xrSupported = Boolean(support.vr || support.ar);
  const views = useMemo(() => availableViews({ phone, headset, xrSupported }), [phone, headset, xrSupported]);
  // derived from the session, so the panel can never disagree with what is showing
  const view = inXR ? (phone ? (viewerState.stereo ? 'phoneViewer' : 'phoneAR') : 'hmd') : viewerState.screenView;
  // the frames measured (perf.js) for the Performance panel; heavy, the non-rigid kinds' materials have a warning icon
  useEffect(() => {
    const undo = [addEffect(perfFrameStart), addAfterEffect(perfFrameEnd)];
    return () => undo.forEach((f) => f());
  }, []);
  useEffect(() => setPerf({ vsync: viewerState.vsync }), [viewerState.vsync]);
  useEffect(() => watchPerf(viewerState.performanceOpen), [viewerState.performanceOpen]);
  const perf = useSyncExternalStore(subscribePerf, getPerf);
  const state = { ...viewerState, theme, view, ...history, throttled: perf.heavy ? THROTTLED_KINDS : NONE };
  const passthroughAvailable = Boolean(support.ar) || phone;
  // Phone AR's single view shows the windowed panel over the scene rather than
  // a panel in it: the motion-sensor view is the page itself, an AR session
  // needs its DOM overlay
  const menuOverlay = phone && inXR && !viewerState.stereo && (viewerState.handheld || domOverlay);
  // (what stopped the app last time, if anything: shown once, see Recovery.jsx)
  const [error, setError] = useState(takeLastError);
  const [sceneName, setSceneName] = useState(null); // the scene's: the file's it was saved to or loaded from, without its extension
  const [contextLost, setContextLost] = useState(false); // the graphics card dropped the scene (see Recovery.jsx)

  // into an XR view, straight from the tap, at XR Resolution; whether it started
  const enterXR = async (stereo) => {
    setError(null);
    let label = 'AR';
    xrOptions.frameBufferScaling = state.xrResolution;
    try {
      if (phone && support.ar) await enterPhoneAR();
      else if (phone) {
        enterCardboard({ landscape: stereo }).then((sensors) => {
          if (!sensors) console.warn('[physics-sandbox] motion sensor access denied; the view will not follow the phone');
        });
        actions.setHandheld(true);
      } else if (support.ar) await store.enterAR();
      else {
        label = 'VR';
        await store.enterVR();
      }
    } catch (e) {
      console.error(`[physics-sandbox] could not start ${label}`, e);
      setError(`Couldn't start ${label}: ${describe(e)}`);
      return false;
    }
    if (store.getState().session) actions.setXRResolutionActive(state.xrResolution);
    return true;
  };
  // the session ended: no resolution of its own
  useEffect(() => {
    if (!sessionActive) actions.setXRResolutionActive(null);
  }, [sessionActive, actions]);
  // in XR the controllers' presses wake the sound (the page gets no clicks there)
  useEffect(() => {
    const session = sessionActive && store.getState().session;
    return session ? wakeSoundInXR(session) : undefined;
  }, [sessionActive]);
  // ...and count as the input last touched (see controlsGuide.js)
  useEffect(() => {
    const session = sessionActive && store.getState().session;
    return session ? watchXRInput(session) : undefined;
  }, [sessionActive]);

  /**
   * XR Resolution let go at a new value during a session: the session ends
   * and starts again at it, the objects, the panels and where you stand kept.
   * If the browser won't start one without a fresh tap, the next tap or key
   * anywhere on the page goes back in.
   */
  const restartingXR = useRef(false);
  const [restartWanted, setRestartWanted] = useState(false);
  useEffect(() => {
    if (!restartWanted) return;
    setRestartWanted(false);
    restartXR();
  });
  const restartXR = async () => {
    const session = store.getState().session;
    if (!session || state.handheld || restartingXR.current || state.xrResolution === state.xrResolutionActive) return;
    restartingXR.current = true;
    actions.setKeepXRPose(true);
    try {
      const ended = new Promise((resolve) => session.addEventListener('end', resolve, { once: true }));
      session.end();
      await ended;
      if (await enterXR(state.stereo)) return;
      setError('XR Resolution changed: tap anywhere to go back into XR');
      const back = (e) => {
        window.removeEventListener('pointerup', back, true);
        window.removeEventListener('keydown', back, true);
        if (store.getState().session) return;
        e.preventDefault();
        e.stopPropagation();
        enterXR(state.stereo).finally(() => actions.setKeepXRPose(false));
      };
      window.addEventListener('pointerup', back, true);
      window.addEventListener('keydown', back, true);
    } finally {
      restartingXR.current = false;
      if (store.getState().session) actions.setKeepXRPose(false);
    }
  };
  // out of XR
  const exitXR = () => {
    if (state.handheld) {
      exitCardboard();
      actions.setHandheld(false);
    }
    store.getState().session?.end();
  };

  // the motion-sensor view: stereo wants landscape, mono can be held either way
  useEffect(() => {
    if (!state.handheld) return;
    if (state.stereo) screen.orientation?.lock?.('landscape').catch(() => {});
    else screen.orientation?.unlock?.();
  }, [state.handheld, state.stereo]);
  // leaving fullscreen (back gesture, Esc) also leaves the motion-sensor view
  useEffect(() => {
    if (!state.handheld) return;
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) actions.setHandheld(false);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, [state.handheld, actions]);

  // which XR path is running, shown on the panels
  const status = !inXR
    ? null
    : state.handheld
      ? `XR: motion sensors only (no walking), ${state.stereo ? 'stereo' : 'mono'}`
      : phone
        ? `XR: phone AR, tracked, ${state.stereo ? 'stereo' : 'mono'}`
        : `XR: headset ${sessionMode === 'immersive-ar' ? 'AR' : 'VR'}`;

  // Controls → Camera Tracking: the camera, its panel, home (eye/useCameraTracking.js; the view's: HeadCamera.jsx)
  const tracking = useCameraTracking({ app: 'physics-sandbox', settings: state, inXR });
  const gamepads = useGamepads(); // Controls → Gamepad's list
  const openCameraPanel = () => {
    if (state.menuOpen) actions.toggleMenu();
    closeTransformMenu();
    tracking.setOpen(true);
  };
  const cameraPanel = tracking.open && !inXR;
  useEffect(() => {
    if (!cameraPanel) return;
    setMenuFocus('camera', true); // (paused and dimmed, as with any menu)
    document.body.classList.add('menu-focus');
    return () => {
      setMenuFocus('camera', false);
      document.body.classList.remove('menu-focus');
    };
  }, [cameraPanel]);
  // Alt+C: Camera Tracking (Ctrl+C: Copy)
  const cameraKey = useRef(null);
  cameraKey.current = inXR || !state.camera || cameraPanel ? null : openCameraPanel;
  useEffect(() => {
    const onKey = (e) => {
      if (e.code !== 'KeyC' || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || e.defaultPrevented || e.target.closest?.('input:not([type="range"]), select, textarea')) return;
      if (!cameraKey.current || getPicker()) return;
      e.preventDefault();
      playTick();
      cameraKey.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const cameraTrouble = tracking.open ? null : tracking.error || tracking.cameraError; // (its panel, open, says it itself)
  // what's gone wrong, at the foot of the Performance panel (threejs-ui README, Errors): the app's own, then the camera's, one a line
  const menuError = [error, cameraTrouble && `Camera: ${cameraTrouble}`].filter(Boolean).join('\n') || null;
  const items = menuItems(state.textSizeDragged != null ? { ...state, textSize: state.textSizeDragged } : state, { inXR, passthroughAvailable, views, phone, input, checking: !support.checked && !phone, gyro: { supported: gyroSupported(), name: gyro, status: gyroStatus }, gamepads, cameras: tracking.cameras, cameraError: tracking.cameraError, sceneName });
  choosePad(state.gamepad);
  gyroUse.on = state.gyroTurning && Boolean(gyro) && !inXR; // (the gamepad's frame reads it, Gamepad.jsx)
  orbitMode.on = state.orbit === 'object'; // Controls → Orbit (the gamepad and the mouse read it: Gamepad.jsx, Scene.jsx)
  orbitMode.toggle = () => {
    orbitMode.on = !orbitMode.on; // (at once, for the frame before the menu's redrawn)
    actions.toggleOrbit();
  };
  gyroUse.sensitivity = state.gyroSensitivity;
  const tools = toolsPanel({ ...state, inXR });
  const pickerFor = useRef(null); // the colour picker opened by the Object menu's Color: that object's id (else the Color tool's)
  // the colour picker closes with the Color tool put down, or in XR
  useEffect(() => {
    if (state.tool !== 'color' || inXR) cancelPicker();
  }, [state.tool, inXR]);
  const onSelect = (id) => {
    const slide = parseSlide(id);
    // every button and choice clicks (as in grid-game-threejs); a slider's drag and release don't
    if (!slide && !parseSlideEnd(id) && !parseColor(id)) playTick();
    if (transform && allItems(transform.items).find((item) => item.id === id)?.group) actions.toggleGroup(id, transform.items); // (its Material)
    else if (transform && settingItems(transform.items).find((item) => item.id === id)?.dropdown) actions.toggleDropdown(id, transform.items);
    else if (transform && id.startsWith(PICK_PREFIX) && pickedChoice(transform.items, id)) {
      // a material picked in the Object menu's Material: the object made of it (Scene's)
      const choice = pickedChoice(transform.items, id);
      actions.closeDropdown(choice.id);
      transformActions.run?.(`${TRANSFORM.material}=${choice.value}`);
    } else if (id === `${TRANSFORM_MATERIAL_PREFIX}${MATERIAL_RANDOM}`) transformActions.run?.(`${TRANSFORM.material}=random`);
    else if (id === TRANSFORM.color) {
      // its Color: the colour picker, on its colour, painting it on OK (the menu closed meanwhile)
      if (inXR || !transform) return;
      pickerFor.current = transformFor;
      openPicker(transform.items.find((item) => item.id === id).color.value);
      closeTransformMenu();
    } else if (id.startsWith(TRANSFORM_PREFIX)) transformActions.run?.(id); // (the Object menu's: Scene's, which holds the selection)
    else if (slide) slideTo(slide.id, slide.value);
    else if (parseColor(id)?.id === 'paintColor') actions.setPaintColor(parseColor(id).value);
    else if (id === 'paintColor') !inXR && ((pickerFor.current = null), openPicker(state.paintColor));
    else if (parseSlideEnd(id) === 'textSize') actions.commitTextSize();
    else if (parseSlideEnd(id) === 'xrResolution') setRestartWanted(true); // (let go: the new resolution takes a new session)
    else if (id.startsWith(TOOL_PREFIX)) {
      // a tool taken up by name (Ctrl+V's Paste, the Object menu's Select), unless it can't be now
      const value = id.slice(TOOL_PREFIX.length);
      if (TOOLS.some((t) => t.value === value) && !toolRefused(state, value)) choose('tool', value);
    } else if (id.startsWith(PICK_PREFIX)) {
      // a choice from an open dropdown's list, which then closes
      const choice = pickedChoice(items, id) ?? pickedChoice(tools.items, id);
      if (!choice) return;
      if (choice.value === ALLOW_CAMERAS) {
        tracking.allow(); // (the browser's prompt; once allowed, the cameras come with their names, the list still open to choose from)
        return;
      }
      actions.closeDropdown(choice.id);
      choose(choice.id, choice.value);
    } else if (id === MENU_TOGGLE) actions.toggleMenu();
    else if (id === TOOLS_TOGGLE) actions.toggleTools();
    else if (id === PERFORMANCE_TOGGLE) actions.togglePerformance();
    else if (id === VIEW_TOGGLE) {
      if (inXR) exitXR();
      else selectView('hmd');
    }
    else if (items.find((item) => item.id === id)?.group) actions.toggleGroup(id, items);
    else if (allItems(tools.items).find((item) => item.id === id)?.group) {
      // (Add Object opened: Add Object taken up, to click where one goes; closed again, back to Select)
      if (id === ADD_OBJECT) actions.setTool(tools.items.find((item) => item.id === id).group.open ? 'select' : 'add');
      actions.toggleGroup(id, tools.items);
    }
    else if (id === IMPORT_MODEL) importFile();
    else if (id === MATERIAL_RANDOM) actions.setMaterial('random');
    else if (settingItems([...items, ...tools.items]).find((item) => item.id === id)?.dropdown) actions.toggleDropdown(id, [...items, ...tools.items]);
    else if (id.startsWith(LINK_PREFIX)) openLink(id);
    else if (id === 'gravity') actions.toggleGravity();
    else if (ALLOW.some((a) => a.id === id)) actions.toggleAllowed(ALLOW.find((a) => a.id === id).kind);
    else if (id === 'simulation') actions.togglePause();
    else if (id === 'reset') actions.resetBodies();
    else if (id === 'clear') {
      record();
      actions.setBodies(state.bodies.filter((b) => b.platform)); // (the platform kept as it is)
    }
    else if (id === 'undo') undo();
    else if (id === 'redo') redo();
    else if (id === 'new') {
      record();
      actions.setBodies([platformBody()]); // (empty but for the platform)
      setSceneName(null);
    }
    else if (id === 'save') {
      setError(null);
      saveScene({ bodies: state.bodies, registry, gravity: state.gravity, name: sceneName, ask: !inXR }).then(
        (name) => name && setSceneName(name),
        (e) => {
          console.error('[physics-sandbox] could not save the scene', e);
          setError(`Couldn't save the scene: ${describe(e)}`);
        },
      );
    }
    else if (id.startsWith(UNIMPORT_PREFIX)) {
      const model = id.slice(UNIMPORT_PREFIX.length);
      actions.removeImported(model);
      removeImport(model).catch((e) => console.warn('[physics-sandbox] could not take the model out of the cache', e));
    } else if (id === 'open')
      openScene().then(
        (scene) => {
          if (!scene) return;
          setError(null);
          record();
          actions.setBodies(scene.bodies.some((b) => b.platform) ? scene.bodies : [platformBody(), ...scene.bodies]); // (one saved before the platform was an object: given one)
          setSceneName(scene.name);
          if (scene.gravity !== undefined) actions.setGravity(scene.gravity);
        },
        (e) => {
          console.error('[physics-sandbox] could not open the scene', e);
          setError(`Couldn't open the scene: ${describe(e)}`);
        },
      );
    else if (id === 'controllerGuide') actions.toggleControllerGuide();
    else if (id === 'orbit') orbitMode.toggle();
    else if (id === 'gyroTurning') actions.toggleGyroTurning();
    else if (CAMERA_TOGGLES.includes(id)) actions.setCamera({ [id]: !state[id] });
    else if (id === 'calibrate') openCameraPanel();
    else if (id === 'findGyro') {
      // the browser's device chooser (it needs this press: a gamepad's can't open it)
      setGyroStatus(null);
      requestGyro()
        .then((found) => setGyroStatus(found === '' ? 'No Gyro in It' : null))
        .catch(() => setGyroStatus('Not Found'));
    }
    else if (id === 'vsync') actions.toggleVSync();
    else if (id === 'reflections') actions.toggleReflections();
    else if (['grid', 'collisionMesh', 'globalAxes', 'refraction', 'shadows', 'glowLights', 'surfaceDetail', 'liquidSurfaces', 'particles'].includes(id)) actions.toggleEffect(id);
    else if (id === SCALE_RESET) actions.resetScale();
  };
  const slideTo = (id, value) => {
    if (id === 'textSize') actions.dragTextSize(value);
    else if (id === 'volume') actions.setVolume(value);
    else if (id === 'vibration') actions.setVibration(value);
    else if (id === 'gyroSensitivity') actions.setGyroSensitivity(value);
    else if (['physicsRate', 'grainDetail', 'clothDetail', 'liquidDetail'].includes(id)) actions.setDetail(id, value);
    else if (id === 'xrResolution') actions.setXRResolution(value);
    else if (id === 'stereoDepth') actions.setStereoDepth(value);
    else if (id === 'stereoConvergence') actions.setStereoConvergence(value);
  };
  // Model → Import: the browser's file picker (from the press itself, which it needs), then the file made a model and cached
  const importFile = () =>
    pickModelFile()
      .then((file) => file && importModel(file))
      .then(
        (model) => {
          if (!model) return;
          setError(null);
          actions.addImported(model);
        },
        (e) => {
          console.error('[physics-sandbox] could not import the model', e);
          setError(`Couldn't import the model: ${describe(e)}`);
        },
      );
  // Esc, as the gamepad's B: out of Add Object or Paste, back to Select (Add Object's group, if open, closed with it)
  leaveTool.current = () => {
    if (state.tool === 'select') return false;
    onSelect(allItems(tools.items).find((item) => item.id === ADD_OBJECT)?.group?.open ? ADD_OBJECT : `${TOOL_PREFIX}select`);
    return true;
  };
  const choose = (id, value) => {
    if (id === 'tool') {
      actions.setTool(value);
    }
    else if (MODEL_LISTS.some((list) => list.id === id)) actions.setModel(value);
    else if (id === 'material' || MATERIAL_LISTS.some((list) => list.id === id)) actions.setMaterial(value);
    else if (id === 'theme') setTheme(value);
    else if (id === 'gamepad') actions.setGamepad(value);
    else if (id === 'camera') actions.setCamera({ camera: value });
    else if (id === 'background') actions.setBackground(value);
    else if (id === 'view') selectView(value);
  };
  const selectView = (next) => {
    if (next === view) return;
    const toXR = XR_VIEWS.includes(next);
    if (toXR) actions.setPhoneStereo(next === 'phoneViewer');
    if (toXR && !inXR) {
      // if the session fails to start, the panel shows Normal
      actions.setScreenView('normal');
      enterXR(next === 'phoneViewer');
    } else if (!toXR) {
      if (inXR) exitXR();
      actions.setScreenView(next);
    }
  };
  // Alt + 2: Normal; Alt + 3: 3D: SBS (Half); Alt + P: Performance
  useViewKeys({
    view,
    views: cameraPanel ? [] : views,
    pick: (next) => {
      playTick();
      selectView(next);
    },
    performance: () => {
      playTick();
      actions.togglePerformance();
    },
  });
  const labels = useMemo(() => possibleLabels({ passthroughAvailable, views }), [passthroughAvailable, views]);
  const sliderNames = useMemo(() => possibleSliderNames({ passthroughAvailable, views }), [passthroughAvailable, views]);
  const halfNames = useMemo(() => possibleHalfNames({ passthroughAvailable, views }), [passthroughAvailable, views]);
  // the panels' template, shared by the windowed and XR renderers; the View
  // panel only where a headset can be used
  // the Transform context menu, open for an object (transformMenu.js)
  const transformFor = useSyncExternalStore(subscribeTransformMenu, getTransformMenu);
  const transformOf = transformFor != null ? state.bodies.find((b) => b.id === transformFor) : null;
  // the Object menu opened: it, and every other panel, collapsed (its Material shut)
  useEffect(() => {
    if (transformFor != null) actions.collapseAll();
  }, [transformFor]); // eslint-disable-line react-hooks/exhaustive-deps
  // (attached to another object still there: Detach enabled)
  const attached = Boolean(transformOf?.attach?.some((h) => state.bodies.some((b) => b.id !== transformOf.id && b.attach?.some((x) => x.key === h.key))));
  const transform = transformOf ? transformPanel({ ...state, inXR, attached }, transformOf) : null;
  const panels = { options: optionsPanel({ open: state.menuOpen, status, items, labels, sliderNames, halfNames }), view: views.includes('hmd') ? viewPanel(inXR) : null, tools, transform, performance: performancePanel({ open: state.performanceOpen, perf }) };
  const leftPanels = [panels.options, panels.performance, ...(panels.view ? [panels.view] : [])];

  return (
    <>
      {/* (the gamepad last touched: a sheet over everything, so the browser takes the hidden arrow at once; it
          redraws the cursor only when the mouse moves or what's under it changes, not for the class alone) */}
      {input === 'pad' && !sessionMode && <div className="cursor-hider" />}
      {contextLost && <Stopped message="The graphics stopped (the browser dropped the 3D view's context)." />}
      <Canvas
        flat
        shadows
        dpr={[1, 2]}
        camera={{ position: [0, 0.5, 0], fov: 60, near: 0.02, far: 1000 }} // (Scene.jsx's WINDOW_START)
        onCreated={({ gl }) => {
          setPerf({ renderer: gl });
          gl.domElement.addEventListener('webglcontextlost', () => {
            console.error('[physics-sandbox] WebGL context lost');
            rememberError('the graphics context was lost');
            setContextLost(true);
          });
        }}
      >
        <XR store={store}>
          <Suspense fallback={null}>
            <Scene
              state={state}
              tracking={tracking}
              panels={panels}
              onSelect={onSelect}
              menuOverlay={menuOverlay}
              phone={phone}
              bodies={state.bodies}
              setBodies={actions.setBodies}
              registry={registry}
              onScale={actions.setSceneScale}
              setClip={(c, keep) => {
                // (copied: Paste taken up, to put it down; Ctrl+C / Ctrl+X keep the tool in hand)
                actions.setClip(c);
                if (!keep) actions.setTool('paste');
              }}
              resetScale={state.scaleReset}
            />
          </Suspense>
        </XR>
      </Canvas>
      {!inXR && <HeadGuide guide={tracking.guide} sbs={SCREEN_STEREO_VIEWS.includes(state.view) ? (state.view === 'sbsFull' ? 'full' : 'half') : null} />}
      {state.handheld ? (
        <>
          <CardboardOverlay split={state.stereo} onExit={exitXR} />
          {menuOverlay && <Hud panels={[panels.options, panels.performance]} onSelect={onSelect} error={menuError} />}
        </>
      ) : sessionActive ? (
        menuOverlay && (
          <XROverlay>
            <Hud panels={[panels.options, panels.performance]} right={[tools]} onSelect={onSelect} error={menuError} />
          </XROverlay>
        )
      ) : (
        <Hud panels={leftPanels} right={[tools]} onSelect={onSelect} error={menuError} sbs={SCREEN_STEREO_VIEWS.includes(state.view) ? (state.view === 'sbsFull' ? 'full' : 'half') : null} resizable />
      )}
      <ColorPicker onPick={(hex) => (pickerFor.current != null ? transformActions.run?.(`${TRANSFORM.color}=${hex}`, pickerFor.current) : onSelect(colorId('paintColor', hex)))} />
      {transform && !sessionActive && !state.handheld && <TransformMenu panel={transform} onSelect={onSelect} sbs={SCREEN_STEREO_VIEWS.includes(state.view) ? (state.view === 'sbsFull' ? 'full' : 'half') : null} />}
      {!sessionActive && !state.handheld && <HeaderLabel tool={(TOOLS.find((t) => t.value === state.tool) ?? TOOLS[0]).label} view={state.view} scale={state.sceneScale} onSelect={onSelect} tracking={tracking} sbs={SCREEN_STEREO_VIEWS.includes(state.view) ? (state.view === 'sbsFull' ? 'full' : 'half') : null} />}
      {cameraPanel && <CameraPanel key={state.camera} tracker={tracking.tracker} settings={state} onSetting={actions.setCamera} onClose={() => tracking.setOpen(false)} />}
    </>
  );
}
