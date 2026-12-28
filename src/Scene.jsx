import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal, useFrame, useLoader, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { IfInSessionMode, XROrigin, useXR } from '@react-three/xr';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { CameraBackground, CardboardRig } from './Cardboard.jsx';
import { GazeReticle } from './Gaze.jsx';
import { ControllerGuide } from './ControllerGuide.jsx';
import { XRPanel } from './XRMenuPanel.jsx';
import { Probes, useControllerGrips } from './Grab.jsx';
import { PICK_PREFIX, SCALE_RESET, SCREEN_STEREO_VIEWS, SOLID_BACKGROUND, TOOLS, TOOLS_TOGGLE, TOOL_PREFIX, VIEW_ICONS, scaleLabel } from './menu.js';
import { FramePacing } from './FramePacing.jsx';
import { Physics, useRapier } from '@react-three/rapier';
import { AirDrag, BounceThreshold, Bubbles, ContactSounds, GlowLights, Holds, MaterialLabels, Particles, SandboxBodies, aboveFloor, flashLocked, isFlashing, makeBody, particles, setLookQuality, transformMatrix, withMade } from './Physics.jsx';
import { SHAPES, colliderEdgesOf, restingPosition, shapeOf, shapedShape, wireAt, wireOf } from './shapes.js';
import { surfaceNow } from './Cloth.jsx';
import { AxisGizmo, Stretcher, axisLock, gizmoMode, modeLabel } from './Gizmo.jsx';
import { TRANSFORM, closeTransformMenu, getTransformMenu, openTransformMenu, transformActions } from './transformMenu.js';
import { materialById, materialKind, randomMaterial } from './materials.js';
import { Fluids } from './Fluids.jsx';
import { grainMeshes, pourCentre, pours, resizedPour } from './grains.js';
import { PhoneStereoCameraFeed, PhoneStereoXR } from './PhoneStereo.jsx';
import { SideBySide, sbsEyes } from './SideBySide.jsx';
import { StandIns } from './StandIns.jsx';
import { HeadCamera, unleaned } from './HeadCamera.jsx';
import { GamepadControls, focusMenu, look, orbitAbout, orbitMode, placeSize, selectedCentre, turnHeld } from './Gamepad.jsx';
import { Reticle } from './Reticle.jsx';
import { CameraBounds, cameraBounds } from './CameraBounds.jsx';
import { cameraPanelOpen } from './menuFocus.js';
import { getLastInput } from './controlsGuide.js';
import { record } from './history.js';
import { playTick } from './sound.js';
import { getPicker } from './ColorPicker.jsx';
import { AttachMode, Attachments, attach, attachTarget, attachingId, startAttach, stopAttach, useAttaching } from './Attach.jsx';
import { drawHeaderLabel, headerIcons } from './headerLabel.js';
import { getTheme, subscribeTheme, ui } from './theme.js';

const BASE = import.meta.env.BASE_URL;

const SKY_URL = `${BASE}img/skybox.jpg`;

/** Renders `fallback` if a child throws, e.g. a texture that failed to download. */
class AssetBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error) {
    console.warn('[physics-sandbox] asset failed to load, continuing without it:', error.message);
  }
  render() {
    return this.state.failed ? this.props.fallback ?? null : this.props.children;
  }
}

// The windowed view looks at the disc from a little way off, a bit above;
// in XR you start just off its edge, facing its centre, real size: the disc's
// top is the floor you stand on
const LOOK_AT = [0, 0.15, 0];
const XR_START = [0, 0, 1.5];
// the window's camera, as App.jsx's Canvas starts it
const WINDOW_START = [0, 1.1, 1.9];
const WINDOW_FOV = 60;
const ENVIRONMENT_INTENSITY = 0.5; // the studio's light on the objects, besides the sun's (fuller, it washes them out)
const SKY_REFLECTION = 4; // how much brighter the sky is in reflections than behind (the stars are dim)
const SKY_ENVIRONMENT_INTENSITY = 0.7; // the sky's (and its lights') light on the objects
const GRAVITY = [0, -9.81, 0];
const NO_GRAVITY = [0, 0, 0];
// Without controllers (gaze, phones) the XR panel stands at waist height,
// tilted up toward the viewer, and travels with the player (with them, it
// docks on a controller: see Grab.jsx)
const MENU_HOME = { position: [0, 0.95, -0.75], rotation: [-0.55, 0, 0] };
// a phone's stereo view is blurrier and smaller than a headset's: a bigger panel stays readable
const PHONE_STEREO_MENU_SCALE = 1.5;

function Sky({ passthrough }) {
  const texture = useLoader(THREE.TextureLoader, SKY_URL);
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  // passthrough only exists inside an AR session; elsewhere keep the sky
  const hidden = useXR((s) => passthrough && s.mode === 'immersive-ar');

  useEffect(() => {
    if (hidden) return;
    texture.mapping = THREE.EquirectangularReflectionMapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = gl.capabilities.getMaxAnisotropy();
    scene.background = texture;
    return () => {
      if (scene.background === texture) scene.background = null;
    };
  }, [texture, scene, gl, hidden]);

  return null;
}

const _eye = new THREE.Vector3();

/**
 * The solid colour as a sphere around the viewer. In an AR session three.js
 * clears to transparent whatever scene.background says (so passthrough shows),
 * so there the colour has to be drawn, like the skybox is.
 */
function SolidDome() {
  const dome = useRef(null);
  useFrame(({ camera }) => dome.current?.position.copy(camera.getWorldPosition(_eye)));
  return (
    <mesh ref={dome} renderOrder={-1000} frustumCulled={false} raycast={() => null}>
      <sphereGeometry args={[100, 16, 8]} />
      <meshBasicMaterial color={SOLID_BACKGROUND} side={THREE.BackSide} depthTest={false} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/** Solid colour or the skybox; passthrough shows the skybox until an AR session hides it. */
function Backdrop({ background }) {
  const scene = useThree((s) => s.scene);
  const inAR = useXR((s) => s.mode === 'immersive-ar');
  const solid = background === 'solid';
  useEffect(() => {
    if (!solid || inAR) return;
    const color = new THREE.Color(SOLID_BACKGROUND);
    scene.background = color;
    return () => {
      if (scene.background === color) scene.background = null;
    };
  }, [solid, inAR, scene]);
  if (solid) return inAR ? <SolidDome /> : null;
  return (
    // own boundary so a slow or failed sky never holds back the objects
    <AssetBoundary>
      <Suspense fallback={null}>
        <Sky passthrough={background === 'passthrough'} />
      </Suspense>
    </AssetBoundary>
  );
}

/**
 * What the objects reflect (the metals and the glassy ones most). With the
 * skybox behind: the sky, brightened (the stars alone are too dark to mirror:
 * metals and mercury would look black in it), with a studio's lights in it for
 * highlights. With passthrough or a solid colour behind, the stars would look
 * wrong: a neutral studio instead. Display → Reflections off: nothing (only the
 * lights light them; faster).
 *
 * Reflections are live: a probe over the middle of the disc sees the scene
 * itself (the objects, in their colours, and the disc) with that sky and
 * studio round it, one of its six faces a frame, and what it saw becomes what
 * everything reflects. So polished metal and glass mirror what's around them.
 * (From one point: an object far from the middle sees things a little off.)
 */
const PROBE = { size: 128, at: [0, 0.3, 0] }; // px a face; where it looks from (m)

function Environment({ reflections, sky }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const base = useRef(null); // the sky and studio (a PMREM render target), round the live probe
  const probe = useMemo(() => {
    const target = new THREE.WebGLCubeRenderTarget(PROBE.size, { type: THREE.HalfFloatType });
    const camera = new THREE.CubeCamera(0.01, 100, target);
    camera.position.set(...PROBE.at);
    camera.updateMatrixWorld(true);
    return { target, camera, face: 0, pmrem: null, out: null, ready: false, compiling: false };
  }, []);
  useEffect(
    () => () => {
      if (probe.out && scene.environment === probe.out.texture) scene.environment = null;
      probe.target.dispose();
      probe.out?.dispose();
      probe.pmrem?.dispose();
      probe.out = probe.pmrem = null;
    },
    [probe, scene],
  );
  // one face of the probe a frame (all six at once would stall a frame); after the sixth, the reflections are what it saw
  useFrame(() => {
    if (!reflections || !base.current) return;
    const camera = probe.camera;
    if (camera.coordinateSystem !== gl.coordinateSystem) {
      camera.coordinateSystem = gl.coordinateSystem;
      camera.updateCoordinateSystem();
      camera.updateMatrixWorld(true);
    }
    const target0 = gl.getRenderTarget();
    const face0 = gl.getActiveCubeFace();
    const mip0 = gl.getActiveMipmapLevel();
    const xr0 = gl.xr.enabled;
    // the materials' shaders as the probe draws them (untoned, into its target) built first, in the background
    // (compileAsync: the GPU's driver compiles them in parallel), not all at once in its first face's draw (seconds' freeze)
    if (!probe.ready) {
      if (probe.compiling) return;
      probe.compiling = true;
      const target0 = gl.getRenderTarget();
      gl.setRenderTarget(probe.target, 0);
      const done = gl.compileAsync(scene, camera.children[0]);
      // (and the shader turning what it saw into reflections, set going now: ready by the time the sixth face is drawn;
      // built while a render target's set, as it's used, untoned and linear, or it's another shader)
      probe.pmrem ??= new THREE.PMREMGenerator(gl);
      probe.pmrem.compileCubemapShader();
      gl.setRenderTarget(target0);
      done.then(() => {
        probe.ready = true;
        probe.compiling = false;
      });
      return;
    }
    const { background, backgroundIntensity, backgroundBlurriness } = scene;
    // (round it, the sky and studio as reflected, not the dim stars behind)
    scene.background = base.current.texture;
    scene.backgroundIntensity = 1;
    scene.backgroundBlurriness = 0;
    gl.xr.enabled = false;
    gl.setRenderTarget(probe.target, probe.face);
    gl.render(scene, camera.children[probe.face]);
    gl.xr.enabled = xr0;
    gl.setRenderTarget(target0, face0, mip0);
    Object.assign(scene, { background, backgroundIntensity, backgroundBlurriness });
    probe.face = (probe.face + 1) % 6;
    if (probe.face) return;
    probe.pmrem ??= new THREE.PMREMGenerator(gl);
    probe.out = probe.pmrem.fromCubemap(probe.target.texture, probe.out);
    scene.environment = probe.out.texture;
  });
  // (made and disposed in the one effect: made in a memo, React's dev double run would dispose it and keep using it)
  useEffect(() => {
    if (!reflections) return;
    let target = null;
    let gone = false;
    const make = (texture) => {
      if (gone) return;
      const pmrem = new THREE.PMREMGenerator(gl);
      const room = new RoomEnvironment();
      if (texture) {
        // the studio's lights only, round the sky (not its walls and boxes)
        room.children.filter((o) => o.isMesh && !o.material.emissive?.getHex()).forEach((o) => {
          o.removeFromParent();
          o.material.dispose();
        });
        room.background = texture;
        room.backgroundIntensity = SKY_REFLECTION;
      }
      // (the probe's size: the reflections' map the same size before and after the probe's, or every material's shader is built again)
      target = pmrem.fromScene(room, 0.04, 0.1, 100, { size: PROBE.size });
      room.dispose();
      pmrem.dispose();
      texture?.dispose();
      base.current = target;
      probe.face = 0;
      scene.environment = target.texture; // (till the live probe has seen all round)
      scene.environmentIntensity = texture ? SKY_ENVIRONMENT_INTENSITY : ENVIRONMENT_INTENSITY;
    };
    if (sky)
      new THREE.TextureLoader().load(
        SKY_URL,
        (texture) => {
          texture.mapping = THREE.EquirectangularReflectionMapping;
          texture.colorSpace = THREE.SRGBColorSpace;
          make(texture);
        },
        undefined,
        () => make(null), // (no sky: the studio)
      );
    else make(null);
    return () => {
      gone = true;
      base.current = null;
      // (reflections off, or the sky changed: no reflections till they're made again)
      if (scene.environment && (scene.environment === target?.texture || scene.environment === probe.out?.texture)) scene.environment = null;
      target?.dispose();
    };
  }, [gl, scene, reflections, sky, probe]);
  return null;
}

/** A sun casting shadows onto the disc (Display → Shadows), and a soft fill from the sky. */
function Lights({ shadows }) {
  return (
    <>
      <hemisphereLight args={['#dfe8ff', '#3a3f4a', 0.6]} />
      <directionalLight
        position={[1.5, 4, 1]}
        intensity={2}
        castShadow={shadows}
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-1.5}
        shadow-camera-right={1.5}
        shadow-camera-top={1.5}
        shadow-camera-bottom={-1.5}
        shadow-camera-near={0.5}
        shadow-camera-far={10}
        shadow-bias={-0.0005}
      />
    </>
  );
}

/**
 * Out of XR: the window's view as it was. While presenting, three.js copies
 * the headset's pose and projection (and the player's size) onto the scene's
 * camera, and nothing puts them back, so the window would go on showing the
 * last of the headset's view (or nothing). The camera goes back to where it
 * starts, square, its projection the window's; the renderer to the window's size.
 */
function RestoreViewAfterXR() {
  const session = useXR((s) => s.session);
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const was = useRef(null);
  useEffect(() => {
    const ended = was.current && !session;
    was.current = session;
    if (!ended) return;
    camera.matrixAutoUpdate = true;
    camera.position.fromArray(WINDOW_START);
    camera.scale.set(1, 1, 1);
    camera.up.set(0, 1, 0);
    camera.lookAt(...LOOK_AT);
    if (camera.isPerspectiveCamera) {
      camera.fov = WINDOW_FOV;
      camera.aspect = size.width / size.height;
      camera.zoom = 1;
    }
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    gl.setSize(size.width, size.height, false);
    invalidate();
    // (and once the browser has settled back into the page: measured again)
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }, [session, camera, gl, size, invalidate]);
  return null;
}

/**
 * The mouse's hover, kept up with the scene: pointers are only checked again
 * when they move, so an object moving under a still mouse would leave its
 * label (and what a press takes) on the one that was there. Each frame, the
 * last pointer move is checked again. And the mouse leaving the 3D view
 * (onto a panel, say) points at nothing. `pointed`: pointer id -> object id.
 */
function HoverUpdate({ pointed }) {
  const events = useThree((s) => s.events);
  const gl = useThree((s) => s.gl);
  useFrame(() => {
    if (!gl.xr.isPresenting) events.update?.();
  });
  useEffect(() => {
    const canvas = gl.domElement;
    const leave = () => pointed.clear();
    canvas.addEventListener('pointerleave', leave);
    return () => canvas.removeEventListener('pointerleave', leave);
  }, [gl, pointed]);
  return null;
}

/** Gravity turned back on (or off): everything asleep wakes, to fall (or float). */
function WakeOnGravity({ gravity }) {
  const { world } = useRapier();
  useEffect(() => {
    world.forEachRigidBody((body) => body.wakeUp());
  }, [world, gravity]);
  return null;
}

const _yAxis = new THREE.Vector3(0, 1, 0);
const _hand = new THREE.Vector3();

/**
 * Left thumbstick moves (the way the left controller points), right thumbstick
 * turns smoothly about the head, except while that hand's grip holds something
 * (its stick is then the grip's) or, pressed in, it works the panels
 * (`menus`, `onSelect`, `onFocus`: see Grab.jsx). The grip buttons pick up the objects, or carry, dock and undock
 * the panels, or both in mid-air scale the scene (see Grab.jsx); the panels
 * travel with the player. `origin`: ref to the XR origin, whose scale is the
 * player's size (the scene scale's inverse); `onScale(scale)` hears it
 * change; `resetScale` changing puts it back to real size, where you stand.
 */
const _ctxAt = new THREE.Vector3();
const _ctxSide = new THREE.Vector3();
const _ctxObject = new THREE.Vector3();
const _ctxSideAt = new THREE.Vector3();
const _ctxView = new THREE.Matrix4();
const _ctxEye = new THREE.Vector3();
const _ctxScale = new THREE.Vector3();
const _ctxUp = new THREE.Vector3(0, 1, 0);
const CONTEXT_GAP_PX = 16; // windowed: the Transform menu this far right of the object's side
const CONTEXT_GAP_M = 0.06; // in XR: this far

/** The Transform menu, windowed (`.hud-context`, App.jsx), kept beside object `id` on screen: on its right, or its left near the edge. */
/**
 * Where object `id` is, into `out`, and how far it reaches from there (m), for the Transform menu
 * beside it: a solid's middle and radius, as resized; a soft body's, cloth's, grains' or liquid's
 * middle and its points' furthest from it. Null if it's gone.
 */
function objectSpot(registry, id, out) {
  const entry = id != null ? registry.get(id) : null;
  const body = entry?.body.current;
  if (body) {
    out.copy(body.translation());
    return (entry.shape.radius ?? 0.1) * (entry.measure?.size && entry.shape.size ? entry.measure.size / entry.shape.size : 1);
  }
  const pour = id != null ? pours.get(id) : null;
  if (!pour?.bodies.length) return null;
  pourCentre(id, out);
  let reach = 0.05;
  for (const b of pour.bodies) {
    const p = b.translation();
    reach = Math.max(reach, Math.hypot(p.x - out.x, p.y - out.y, p.z - out.z));
  }
  return reach;
}

// the windowed menu's speech bubble: its panel and tail drawn as one shape (two, side by side, left a seam where they met)
const BUBBLE_TAIL = 10; // px the tail reaches out from the panel's side
const BUBBLE_HALF = 9; // px: half its base
const BUBBLE_RADIUS = 12; // px: the panel's corners (--ui-panel-radius)

/**
 * Menu `el`'s background, border and tail (side `side`, its tip `tailY` px down) as one outline: the path into
 * --bubble-clip (the shape, for its blur) and --bubble-bg (an SVG: filled, and outlined 1 px inside), redrawn
 * only when its size or tail change. styles.css draws them on its ::before, the panel's own left clear.
 */
function bubble(el, side, tailY) {
  const w = el.offsetWidth; // (its own px, not as drawn: in 3D: SBS (Half) a copy's squeezed to half its width)
  const h = el.offsetHeight;
  const key = `${ui.id}:${side}:${w.toFixed(2)}:${h.toFixed(2)}:${tailY.toFixed(1)}`;
  if (el.dataset.bubble === key) return;
  el.dataset.bubble = key;
  const t = BUBBLE_TAIL;
  const r = BUBBLE_RADIUS;
  const n = (v) => +v.toFixed(2);
  const [x0, x1] = side === 'left' ? [t, t + w] : [0, w]; // (the panel's sides, in the ::before's box, w + t wide)
  const tip = side === 'left' ? `V${n(tailY + BUBBLE_HALF)}L0 ${n(tailY)}L${x0} ${n(tailY - BUBBLE_HALF)}` : '';
  const tipRight = side === 'right' ? `V${n(tailY - BUBBLE_HALF)}L${n(x1 + t)} ${n(tailY)}L${n(x1)} ${n(tailY + BUBBLE_HALF)}` : '';
  const d =
    `M${x0 + r} 0H${n(x1 - r)}A${r} ${r} 0 0 1 ${n(x1)} ${r}${tipRight}V${n(h - r)}A${r} ${r} 0 0 1 ${n(x1 - r)} ${n(h)}` +
    `H${x0 + r}A${r} ${r} 0 0 1 ${x0} ${n(h - r)}${tip}V${r}A${r} ${r} 0 0 1 ${x0 + r} 0Z`;
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='${n(w + t)}' height='${n(h)}' viewBox='0 0 ${n(w + t)} ${n(h)}' preserveAspectRatio='none'>` +
    `<clipPath id='c'><path d='${d}'/></clipPath>` +
    `<path d='${d}' fill='${ui.panel}' stroke='${ui.border}' stroke-width='2' stroke-linejoin='round' clip-path='url(#c)'/></svg>`; // (--panel, --border: the stroke's inner half, 1 px)
  el.style.setProperty('--bubble-clip', `path('${d}')`);
  el.style.setProperty('--bubble-bg', `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
}

function TransformPlacement({ registry, id }) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  useFrame(() => {
    const reach = objectSpot(registry, id, _ctxObject);
    if (reach == null) return;
    // its side: as far right on screen as it reaches
    _ctxSideAt.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(reach).add(_ctxObject);
    for (const el of document.querySelectorAll('.hud-context')) {
      // 3D: SBS: a copy in each eye (App.jsx), placed by that eye's view, in its copy's own px (Half: the window's, squeezed; Full: half its width)
      const eye = el.closest('.sbs-eye');
      const eyes = sbsEyes.cameras;
      if (eye && eyes) {
        const i = [...eye.parentElement.children].indexOf(eye);
        place(el, eyes[i] ?? eyes[0], 0, 0, eye.offsetWidth, eye.offsetHeight);
      } else {
        const rect = gl.domElement.getBoundingClientRect();
        place(el, camera, rect.left, rect.top, rect.width, rect.height, window.innerWidth, window.innerHeight);
      }
    }
  });
  /** Menu `el` beside the object as `view` (a camera) shows it, in a box `width` × `height` at (`x0`, `y0`), kept within `right` × `bottom`. */
  const place = (el, view, x0, y0, width, height, right = width, bottom = height) => {
    _ctxView.copy(view.matrixWorld).invert().premultiply(view.projectionMatrix); // (an eye's matrixWorldInverse isn't kept up: worked out)
    _ctxAt.copy(_ctxObject).applyMatrix4(_ctxView);
    _ctxSide.copy(_ctxSideAt).applyMatrix4(_ctxView);
    const toScreen = (v) => [x0 + ((v.x + 1) / 2) * width, y0 + ((1 - v.y) / 2) * height];
    const [x, y] = toScreen(_ctxAt);
    const [sideX] = toScreen(_ctxSide);
    const r = Math.abs(sideX - x);
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left = x + r + CONTEXT_GAP_PX;
    const onLeft = left + w > right - 12; // (no room on its right: on its left)
    if (onLeft) left = x - r - CONTEXT_GAP_PX - w;
    left = Math.max(12, left);
    const top = THREE.MathUtils.clamp(y - h / 2, 12, Math.max(12, bottom - h - 12));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    // its speech bubble's tail (styles.css), on the side toward the object, level with it (kept off the corners)
    const side = onLeft ? 'right' : 'left';
    const tailY = THREE.MathUtils.clamp(y - top, 18, Math.max(18, h - 18));
    el.dataset.tail = side;
    el.style.setProperty('--tail-y', `${tailY}px`);
    bubble(el, side, tailY);
    el.style.visibility = _ctxAt.z < 1 ? 'visible' : 'hidden'; // (behind the camera: hidden)
  };
  return null;
}

/** The Transform menu in XR (`groupRef`, an XRPanel's), kept beside object `id`: on its right as you see it, facing you. */
function TransformXRPlacement({ registry, id, groupRef }) {
  const gl = useThree((s) => s.gl);
  // its speech bubble's tail: a triangle from the panel's edge to just short of the object, the panel's slab colour
  const tail = useRef(null);
  const tailGeometry = useMemo(() => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3)), []);
  const theme = useSyncExternalStore(subscribeTheme, getTheme);
  const tailMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: ui.slab, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }), [theme]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => (tailGeometry.dispose(), tailMaterial.dispose()), [tailGeometry, tailMaterial]);
  useFrame(() => {
    const g = groupRef.current;
    const t = tail.current;
    if (t) t.visible = false;
    if (!g || !g.parent || !gl.xr.isPresenting) return;
    const reach = objectSpot(registry, id, _ctxAt);
    if (reach == null) return;
    gl.xr.getCamera().getWorldPosition(_ctxEye);
    _ctxMid.copy(_ctxAt); // (the object's middle, for the tail)
    _ctxSide.subVectors(_ctxAt, _ctxEye).cross(_ctxUp).normalize(); // (the way ahead × up: right)
    _ctxAt.addScaledVector(_ctxSide, reach + CONTEXT_GAP_M);
    g.parent.updateWorldMatrix(true, false);
    g.parent.getWorldScale(_ctxScale);
    g.scale.setScalar(1 / _ctxScale.x); // (life size, whatever the player's)
    g.position.copy(g.parent.worldToLocal(_ctxAt.clone()));
    _ctxEye.y = _ctxAt.y; // (upright, turned to you)
    g.lookAt(_ctxEye);
    // its left edge there, its middle level with the object (the panel's bounds: see XRMenuPanel.jsx)
    const b = g.userData.bounds;
    if (b) {
      g.translateX(-b.left * g.scale.x);
      g.translateY(-((b.top + b.bottom) / 2) * g.scale.x);
    }
    // the tail: its base on the panel's left edge, level with the object (life size), its tip TAIL_SHORT_M short of the object's side
    if (t?.parent) {
      const pos = tailGeometry.attributes.position;
      const tip = _ctxTip.copy(_ctxMid).addScaledVector(_ctxSide, reach + TAIL_SHORT_M);
      const corners = [_ctxAt.clone().addScaledVector(_ctxUp, TAIL_HALF_M), tip, _ctxAt.clone().addScaledVector(_ctxUp, -TAIL_HALF_M)];
      t.parent.updateWorldMatrix(true, false);
      corners.forEach((c, i) => {
        t.parent.worldToLocal(c);
        pos.setXYZ(i, c.x, c.y, c.z);
      });
      pos.needsUpdate = true;
      tailGeometry.computeBoundingSphere();
      t.visible = true;
    }
  });
  return <mesh ref={tail} geometry={tailGeometry} material={tailMaterial} visible={false} frustumCulled={false} renderOrder={-1} raycast={() => null} />;
}
const TAIL_HALF_M = 0.012; // the XR Transform menu's tail: half as tall where it leaves the panel...
const TAIL_SHORT_M = 0.012; // ...its tip this far from the object's side (the gap's rest: CONTEXT_GAP_M)
const _ctxMid = new THREE.Vector3();
const _ctxTip = new THREE.Vector3();

const LABEL_AHEAD = 0.3; // the Header Label in XR, by the chest: m before the head...
const LABEL_DOWN = 0.5; // ...m below the eyes...
const LABEL_FOLLOW = 4; // ...swinging round after the way the head faces, this much per second (archery-threejs's plaque)
const LABEL_SIZE = [0.3, 0.075]; // m, at most: the panel's as wide as its one line needs
const LABEL_PX = 2560; // canvas px a metre
const _lblHead = new THREE.Vector3();
const _lblDir = new THREE.Vector3();
const _lblScale = new THREE.Vector3();

/**
 * The Header Label in XR (headerLabel.js): the View Mode's icon (`view`), then what's in hand (the selected
 * object's transform mode, else tool `tool`), then the scene `scale` (a trigger on it: back to real size), on a small plaque low in front of the chest, turned to the eyes,
 * as archery-threejs's. Life size for the player (`origin`'s scale).
 */
function XRHeaderLabel({ origin, tool, view, scale, onSelect }) {
  const gl = useThree((s) => s.gl);
  const plaque = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(LABEL_PX * LABEL_SIZE[0]);
    canvas.height = Math.round(LABEL_PX * LABEL_SIZE[1]);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...LABEL_SIZE), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }));
    mesh.renderOrder = 10;
    const plaque = { canvas, texture, mesh, text: null, yaw: null, scaleAt: null }; // (scaleAt: where the scale is across it, [from, to], while it can be pressed)
    // a ray meets only the scale, and only off real size: the rest never stands in the way of what's behind
    mesh.raycast = (raycaster, hits) => {
      if (!plaque.scaleAt) return;
      const found = [];
      THREE.Mesh.prototype.raycast.call(mesh, raycaster, found);
      hits.push(...found.filter((h) => h.uv.x >= plaque.scaleAt[0] && h.uv.x <= plaque.scaleAt[1]));
    };
    return plaque;
  }, []);
  useEffect(
    () => () => {
      plaque.texture.dispose();
      plaque.mesh.geometry.dispose();
      plaque.mesh.material.dispose();
    },
    [plaque],
  );
  useFrame((_, delta) => {
    if (!gl.xr.isPresenting) return;
    const text = modeLabel() ?? tool;
    const icons = headerIcons({ view, input: getLastInput() }); // (Orbit and Gyro Turning are windowed only)
    const size = scaleLabel(scale);
    const key = `${ui.id}|${icons.join()}|${text}|${size}`;
    if (key !== plaque.text) {
      plaque.text = key;
      plaque.parts = drawHeaderLabel(plaque.canvas, { icons, parts: [text, size] }, () => (plaque.text = null)); // (an icon loaded: drawn again)
      plaque.texture.needsUpdate = true;
    }
    plaque.scaleAt = scale === 1 ? null : plaque.parts[1];
    const cam = gl.xr.getCamera();
    cam.getWorldPosition(_lblHead);
    cam.getWorldDirection(_lblDir);
    const yaw = Math.atan2(-_lblDir.x, -_lblDir.z);
    if (plaque.yaw == null) plaque.yaw = yaw;
    else plaque.yaw += Math.atan2(Math.sin(yaw - plaque.yaw), Math.cos(yaw - plaque.yaw)) * Math.min(1, delta * LABEL_FOLLOW);
    const k = origin.current ? origin.current.getWorldScale(_lblScale).x : 1;
    plaque.mesh.scale.setScalar(k);
    plaque.mesh.position.set(_lblHead.x - Math.sin(plaque.yaw) * LABEL_AHEAD * k, _lblHead.y - LABEL_DOWN * k, _lblHead.z - Math.cos(plaque.yaw) * LABEL_AHEAD * k);
    plaque.mesh.lookAt(_lblHead);
  });
  return (
    <primitive
      object={plaque.mesh}
      onPointerDown={(e) => e.stopPropagation()} // (not on to an object behind it)
      onClick={(e) => {
        e.stopPropagation();
        onSelect(SCALE_RESET);
      }}
    />
  );
}

function Player({ origin, panels, registry, holds, stretcher, onPick, textSize, homeScale, onScale, onResize, resetScale, placing, onPlace, surfaces, previews, menus, onSelect, onFocus, onTransform, children }) {
  const left = useRef(null);
  const right = useRef(null);
  const probes = useMemo(() => ({ left, right }), []);
  const gl = useThree((s) => s.gl);
  // (the sticks move and turn the player, or work the panels: see Grab.jsx)
  useControllerGrips({
    panels,
    origin,
    registry,
    holds,
    stretcher,
    onPick,
    probes,
    textSize,
    home: MENU_HOME,
    homeScale,
    onScale,
    onResize,
    placing,
    onPlace,
    surfaces,
    previews,
    menus,
    onSelect,
    onFocus,
    onTransform,
  });
  // back to real size: the floor the real floor again, your head where it was over it
  useEffect(() => {
    const o = origin.current;
    if (!resetScale || !o || o.scale.x === 1) return;
    const head = (gl.xr.isPresenting ? gl.xr.getCamera() : null)?.getWorldPosition(new THREE.Vector3());
    o.updateMatrixWorld();
    const tracked = head ? head.clone().applyMatrix4(o.matrixWorld.clone().invert()) : new THREE.Vector3();
    o.scale.setScalar(1);
    if (head) o.position.copy(head).sub(tracked.applyAxisAngle(_yAxis, o.rotation.y));
    o.position.y = 0;
    onScale(1);
  }, [resetScale]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <XROrigin ref={origin} position={XR_START}>
      <Probes probes={probes} />
      {children}
    </XROrigin>
  );
}

const DRAG = 'pointer'; // who holds an object dragged with Select (see Holds)
const CLICK_SLOP = 6; // px a click may move and still be one (more: orbiting the view)
const DRAG_RANGE = [0.2, 20]; // m: how near and far the mouse wheel brings a dragged object
const TURN_PER_PX = 0.01; // radians an object turns per pixel Select's right button drags it


/**
 * Which pointers work the tools: the mouse, a touch screen, controller rays
 * and their triggers. Not an XR grab or touch pointer: the grips and probes
 * pick objects up themselves (see Grab.jsx).
 */
const toolPointer = (e) => !e.internalPointer || e.pointerType === 'ray';

/** Whether material `id` (or 'random': rigid solids only) is of a kind `throttled` holds back (perf.js: while the load's heavy). */
const heldBack = (id, throttled = []) => id !== 'random' && throttled.includes(materialKind(materialById(id)));

/**
 * What Add Object (the model chosen) or Paste would make now: { shape, material
 * (an id, or 'random'), transform?, name? }, or null with another tool (or nothing copied),
 * or while its material's held back (`throttled`: no wireframe, nothing made).
 */
function placingSpec(tool, model, material, clip, throttled) {
  const spec = tool === 'add' ? { shape: SHAPES[model] ? model : 'cube', material } : tool === 'paste' ? clip : null;
  return spec && heldBack(spec.material, throttled) ? null : spec;
}

const _yaw = new THREE.Quaternion();

/** What Copy takes of object `def`, for Paste: { shape, material, transform?, color?, name }. */
const clipOf = (def) => ({
  shape: def.shape,
  material: def.material,
  ...(def.transform && { transform: def.transform }),
  ...(def.color && { color: def.color }),
  name: `${materialById(def.material).name} ${shapeOf(def.shape).label}`,
});

/**
 * Something `spec` describes, made at `position`, turned by `quaternion` (Physics.jsx makeBody; a liquid, sand or cloth a pour of grains).
 * `allowed`: Scene's Allow toggles, which Random keeps to.
 */
function made(spec, position, quaternion, allowed) {
  const id = spec.material === 'random' ? randomMaterial(allowed).id : spec.material;
  const rotation = new THREE.Euler().setFromQuaternion(quaternion);
  return makeBody(spec.shape, id, position.toArray(), [rotation.x, rotation.y, rotation.z], false, {
    ...(spec.transform && { transform: spec.transform }),
    ...(spec.color && { color: spec.color }),
    ...(materialById(id).simulation && { fluid: true }),
  });
}

/**
 * The tools on the objects and the disc. Select: press on an object to pick it
 * up; it follows the pointer at the distance it was taken from (the mouse
 * wheel moves it nearer or further), and let go it's thrown (a controller's
 * grip does the same with any tool; the mouse's middle button pans). Select's
 * press also selects it (`setSelected(id)`; a click on the disc, none): its
 * frame shows, to stretch it by (see Gizmo.jsx). Copy: a click on an
 * object takes it (`setClip`); Delete: takes it away. Add Object, and Paste:
 * a wireframe (`preview`, a ref) shows where one would go, resting on what the
 * mouse is over, and a click makes it there, of the Material chosen (or a
 * random one) or as copied; in XR the controllers place them, with their
 * triggers (see Grab.jsx). Any pointer over an object puts it in `pointed`
 * (pointer id -> object id), for its label. Returns [handlers(id) for an
 * object's mesh, handlers for the disc's, click(e, id) for the grains'].
 */
function useTools({ remove, tool, model, material, allowed, throttled, clip, setClip, registry, bodies, holds, setBodies, pointed, setSelected, preview, xrPlaces, paint, rematerial }) {
  const spec = placingSpec(tool, model, material, clip, throttled);
  const controls = useThree((s) => s.controls);
  const drag = useRef(null); // { id, pointerId, ray, distance, offset }, or turning: { id, pointerId, turn: true }
  const camera = useThree((s) => s.camera);

  useFrame(() => {
    const d = drag.current;
    if (!d) return;
    if (!holds.isHeld(d.id, DRAG)) {
      // a grip took it away
      drag.current = null;
      if (controls) controls.enabled = true;
      return;
    }
    if (!d.turn) holds.move(d.id, DRAG, d.ray.at(d.distance, _hand).add(d.offset));
  });

  const endDrag = (e) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    e.target?.releasePointerCapture?.(e.pointerId);
    holds.release(d.id, DRAG, d.turn); // (turned, it's let go still; moved, it's thrown)
    if (controls) controls.enabled = true;
  };

  /** Where a click at `e` would put what's being placed: resting on the face under it (turned square to the world). */
  const restingAt = (e) => {
    const normal = e.face ? e.face.normal.clone().transformDirection(e.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
    return restingPosition(spec.shape, spec.transform, e.point, normal);
  };

  // the mouse's wireframe: on the face it's over
  const showPreview = (e) => {
    const p = preview.current;
    if (!p) return;
    if (!spec || e.internalPointer || !e.point || drag.current) {
      p.visible = false;
      return;
    }
    p.matrix.compose(restingAt(e), _yaw.identity(), _one).multiply(transformMatrix(spec.transform));
    p.visible = true;
  };
  const hidePreview = (e) => {
    if (!e.internalPointer && preview.current) preview.current.visible = false;
  };

  /** A click (or a controller's trigger) on object `id` (null: the disc), with the tool in use. */
  const click = (e, id = null) => {
    // (an XR pointer's click has no `delta`: reading it throws; a trigger resizing an object isn't a click)
    if (tool === 'select' && toolPointer(e)) {
      if (id != null) {
        e.stopPropagation(); // (not on to the disc behind it)
        // (grains or cloth, or one not Movable, the platform: selected on the click, not a drag, which orbits; a rigid one
        // already was, on its press)
        if (pours.has(id) || (registry.get(id)?.def.movable === false && (e.internalPointer || (e.delta ?? 0) <= CLICK_SLOP))) setSelected(id);
      } else if (e.internalPointer || (e.delta ?? 0) <= CLICK_SLOP) setSelected(null); // (the disc: none selected)
    }
    if (!toolPointer(e) || (!e.internalPointer && (e.delta ?? 0) > CLICK_SLOP) || holds.resizing || tool === 'select') return;
    if (!spec || !e.point) return;
    // (in XR the triggers place them, at their wireframes)
    if (e.internalPointer && xrPlaces) return;
    e.stopPropagation();
    const body = made(spec, restingAt(e), _yaw.identity(), allowed);
    record();
    setBodies((list) => withMade(list, body));
  };

  const cursor = (value) => (document.body.style.cursor = value);
  const handlers = (id) => ({
    onPointerDown: (e) => {
      // attach mode: a click on B attaches the selected object to it (Attach.jsx)
      if (tool === 'select' && (e.button ?? 0) === 0 && attachingId() != null && id === attachTarget()) {
        e.stopPropagation();
        if (attach.now()) playTick();
        return;
      }
      // Select's left button (right: turns it), or a controller's trigger (the middle button pans)
      const button = e.button ?? 0;
      const turn = tool === 'select' && button === 2 && !e.internalPointer;
      if (!((tool === 'select' && button === 0) || turn)) return;
      if (!toolPointer(e) || drag.current || holds.resizing) return;
      if (e.intersections?.some((hit) => hit.object.userData.gizmo && hit.distance <= e.distance)) return; // (a stretching cube in front of it: that, not the object; see Gizmo.jsx. One behind it is hidden, so the object)
      e.stopPropagation();
      if (!holds.take(id, DRAG)) {
        // (Movable: Off: dragged past a click's slop, its outline flashes red; a click still selects it)
        if (registry.get(id)?.def.movable === false && e.nativeEvent) {
          const x0 = e.nativeEvent.clientX;
          const y0 = e.nativeEvent.clientY;
          const onMove = (m) => {
            if (Math.hypot(m.clientX - x0, m.clientY - y0) <= CLICK_SLOP) return;
            flashLocked(id);
            window.removeEventListener('pointermove', onMove);
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', () => window.removeEventListener('pointermove', onMove), { once: true });
        }
        return;
      }
      const position = registry.get(id).mesh.current.getWorldPosition(new THREE.Vector3());
      drag.current = turn
        ? { id, pointerId: e.pointerId, turn: true, x: e.nativeEvent?.clientX ?? 0, y: e.nativeEvent?.clientY ?? 0 }
        : { id, pointerId: e.pointerId, ray: e.ray.clone(), distance: e.distance, offset: position.clone().sub(e.point) };
      if (tool === 'select') setSelected(id);
      e.target?.setPointerCapture?.(e.pointerId);
      if (controls) controls.enabled = false;
      cursor('grabbing');
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (d?.turn && d.pointerId === e.pointerId && e.nativeEvent) {
        // turned as the view orbits: across, about the world's up; up and down, about the screen's across
        const { clientX: x, clientY: y } = e.nativeEvent;
        turnHeld(holds, d.id, DRAG, camera, (x - d.x) * TURN_PER_PX, (y - d.y) * TURN_PER_PX);
        d.x = x;
        d.y = y;
      } else if (d && d.pointerId === e.pointerId) d.ray.copy(e.ray); // (the camera moving re-runs hover with no pointerId: not a drag's)
      showPreview(e);
    },
    onPointerUp: (e) => {
      if (drag.current?.pointerId !== e.pointerId) return;
      endDrag(e);
      cursor('grab');
    },
    onPointerCancel: endDrag,
    onWheel: (e) => {
      const d = drag.current;
      if (!d || d.turn) return;
      e.stopPropagation();
      const deltaY = e.deltaY ?? e.nativeEvent?.deltaY ?? 0;
      d.distance = THREE.MathUtils.clamp(d.distance * Math.exp(deltaY * 0.001), ...DRAG_RANGE);
    },
    onClick: (e) => click(e, id),
    onPointerOver: (e) => {
      if (!toolPointer(e)) return;
      e.stopPropagation();
      pointed.set(e.pointerId, id);
      if (!e.internalPointer) cursor(tool !== 'select' ? 'copy' : registry.get(id)?.def.movable === false ? '' : 'grab'); // (locked: nothing to grab)
    },
    onPointerOut: (e) => {
      if (pointed.get(e.pointerId) === id) pointed.delete(e.pointerId);
      if (!e.internalPointer && !drag.current) cursor('');
      hidePreview(e);
    },
  });
  const disc = { onClick: (e) => click(e, null), onPointerMove: showPreview, onPointerOut: hidePreview };
  return [handlers, disc, click];
}

const _one = new THREE.Vector3(1, 1, 1);
// an unplaced model's wireframe: grey, its near side solid, its far side dashed (dashes in the shape's own metres, so they
// scale with it; wireAt measures them)
const WIRE_COLOR = '#5c5c5c';
const WIRE_DASH = { dash: 0.012, gap: 0.008 };
const _inverse = new THREE.Matrix4();

const _padRay = new THREE.Raycaster();
const _centre = new THREE.Vector2(0, 0);
/**
 * Add Object's and Paste's wireframe for the gamepad, windowed (`enabled`), while it was the input last
 * touched: resting on the first surface straight ahead of the middle of the screen (as the select
 * reticle), in `previewRef`. `placeRef.current` is set to a function that makes it there (A's), or null.
 */
function PadPreview({ enabled, spec: given, surfaces, previewRef, placeRef, onPlace }) {
  const camera = useThree((s) => s.camera);
  const was = useRef(false);
  useFrame(() => {
    const p = previewRef.current;
    const on = enabled && given && getLastInput() === 'pad';
    // (LT / RT's size: Gamepad.jsx's placeSize, on what it was made at)
    const k = placeSize.k;
    const spec = !given || Math.abs(k - 1) < 1e-4 ? given : { ...given, transform: [...(given.transform ? new THREE.Matrix3().fromArray(given.transform) : new THREE.Matrix3()).multiplyScalar(k).elements] };
    placeRef.current = null;
    if (!on) {
      if (was.current && p) p.visible = false; // (handed back to the mouse: hidden until it moves)
      was.current = false;
      return;
    }
    was.current = true;
    _padRay.setFromCamera(_centre, camera);
    const hit = _padRay.intersectObjects(surfaces(), false)[0];
    if (!p) return;
    if (!hit) {
      p.visible = false;
      return;
    }
    const normal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
    const position = restingPosition(spec.shape, spec.transform, hit.point, normal);
    p.matrix.compose(position, _yaw.identity(), _one).multiply(transformMatrix(spec.transform));
    p.visible = true;
    placeRef.current = () => onPlace(spec, position, new THREE.Quaternion());
  });
  return null;
}

/**
 * A wireframe of what `spec` would make (grey): its outline as seen from the eye and its edges of 121° or
 * sharper, solid on the near side, dashed on the far side (see wireAt), placed (its matrix) by whoever shows it.
 */
function Preview({ spec, previewRef }) {
  const near = useMemo(() => new THREE.BufferGeometry(), []);
  const far = useMemo(() => new THREE.BufferGeometry(), []);
  const lines = useMemo(() => ({ near: wideLines(WIRE_COLOR), far: wideLines(WIRE_COLOR, true) }), []);
  useEffect(
    () => () => {
      near.dispose();
      far.dispose();
      lines.near.dispose();
      lines.far.dispose();
    },
    [near, far, lines],
  );
  const size = useThree((s) => s.size);
  const shape = spec?.shape ?? 'cube';
  useFrame(({ camera }) => {
    const group = previewRef.current;
    if (!group?.visible) return;
    // the eye, in the shape's own frame (where it's put, turned and resized)
    group.updateWorldMatrix(true, false);
    camera.getWorldPosition(_eye).applyMatrix4(_inverse.copy(group.matrixWorld).invert());
    wireAt(near, shape, _eye);
    wireAt(far, shape, _eye, 'only');
    lines.near.update(near, _identity, size);
    lines.far.update(far, _identity, size);
  });
  return (
    <group ref={previewRef} matrixAutoUpdate={false} visible={false}>
      <primitive object={lines.near.line} visible />
      <primitive object={lines.far.line} visible />
    </group>
  );
}
const _identity = new THREE.Matrix4();

/** The object a mesh draws: { id, entry } for a rigid one (`registry`'s), { id, pour } for grains or cloth (pours'), else null. */
function objectOf(mesh, registry) {
  if (!mesh) return null;
  for (const [id, entry] of registry) if (entry.mesh.current === mesh) return { id, entry };
  const id = mesh.userData?.pourId;
  return id != null && pours.has(id) ? { id, pour: pours.get(id) } : null;
}

/**
 * Select's, Delete's and Color's object under the reticle (`aimed`, a mesh), not selected nor held: outlined.
 * A rigid one: its outline and its near side's edges of 121° or sharper (wireAt), where they can be seen. Grains or cloth (bending, so no edges to draw): a line
 * round them (each of their meshes drawn again a little fatter, from behind). Select's blue, to show it can
 * be selected; Delete's red (`warn`), the object dithered half away (every other pixel, a checkerboard), to
 * show it would go; Color's in its colour (`color`). Like every outline: OUTLINE.px wide, nothing of the far side.
 */
function HoverOutline({ registry, aimed, selected, holds, warn = false, color = null, platform = true }) {
  const geometry = useMemo(() => new THREE.BufferGeometry(), []);
  const size = useThree((s) => s.size);
  const hue = color ?? (warn ? DELETE_RED : OUTLINE_BLUE);
  const fat = useMemo(() => wideLines(hue), [warn, Boolean(color)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => fat.dispose(), [fat]);
  // grains' and cloth's: one fattened copy per mesh, in this outline's colour
  const rim = useMemo(() => rimMaterial(hue), [warn, Boolean(color)]); // eslint-disable-line react-hooks/exhaustive-deps
  const rims = useRef(new Map()); // a mesh -> its copy
  useEffect(() => {
    if (color) for (const m of [fat.line.material, rim]) m.color.set(color);
  }, [color, fat, rim]);
  const dithered = useRef(new Map()); // a mesh Delete dithers -> its own material
  const undither = (keep = new Set()) => {
    for (const [mesh, material] of dithered.current) {
      if (keep.has(mesh)) continue;
      if (mesh.material === ditherOf(material)) mesh.material = material;
      dithered.current.delete(mesh);
    }
  };
  const unrim = (keep = new Set()) => {
    for (const [mesh, copy] of rims.current) if (!keep.has(mesh) && copy.parent) copy.removeFromParent();
  };
  useEffect(
    () => () => {
      undither();
      unrim();
      rim.dispose();
      geometry.dispose();
    },
    [geometry, rim],
  );
  useFrame(({ camera }) => {
    const mesh = aimed.current;
    const object = objectOf(mesh, registry);
    const on = Boolean(object) && object.id !== selected && !holds.isHeld(object.id) && (platform || !object.entry?.def.platform);
    // what's drawn of it: a rigid one's mesh, or every mesh of its grains (their surface and the droplets)
    const meshes = new Set(on ? (object.entry ? [mesh] : object.pour.meshes().filter(Boolean)) : []);
    fat.line.visible = on && Boolean(object.entry);
    if (warn) {
      undither(meshes);
      for (const m of meshes) {
        if (Array.isArray(m.material)) continue;
        // (put back each frame: a re-render hands the mesh its own material again)
        if (!isDither(m.material)) dithered.current.set(m, m.material);
        if (dithered.current.has(m)) m.material = ditherOf(dithered.current.get(m));
      }
    }
    unrim(object?.pour ? meshes : new Set());
    if (!on) return;
    if (object.pour) {
      hangRims(rims.current, meshes, rim);
      return;
    }
    fat.line.material.color.set(isFlashing(object.id) ? LOCKED_RED : hue); // (Movable: Off, tried: a moment red)
    mesh.updateWorldMatrix(true, false);
    wireAt(geometry, object.entry.def.shape, camera.getWorldPosition(_eye).applyMatrix4(_inverse.copy(mesh.matrixWorld).invert()));
    fat.update(geometry, mesh.matrixWorld, size);
  });
  return <primitive object={fat.line} />;
}

/**
 * Lines OUTLINE.px wide on the screen (three's fat lines), in `color` (`dashed`, or not), drawn after every solid thing and a
 * hair nearer than the surface they lie on. `update(geometry, matrix, size)`: they're `geometry`'s segments
 * (wireAt's, its draw range), placed by `matrix`, for a window `size`.
 */
function wideLines(color, dashed = false) {
  const geometry = new LineSegmentsGeometry();
  const material = new LineMaterial({
    color,
    linewidth: OUTLINE.px,
    dashed,
    dashSize: WIRE_DASH.dash,
    gapSize: WIRE_DASH.gap,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const line = new LineSegments2(geometry, material);
  line.matrixAutoUpdate = false;
  line.visible = false;
  line.renderOrder = 5;
  line.frustumCulled = false;
  line.raycast = () => null;
  let buffer = null; // the segments' ends, kept and refilled (made again only when they outgrow it)
  let distances = null; // (dashed: how far along each end is, wireAt's lineDistance)
  return {
    line,
    update(from, matrix, size) {
      const n = from.drawRange.count; // (vertices: two a segment)
      const p = from.getAttribute('position').array;
      if (!buffer || buffer.array.length < n * 3) {
        geometry.dispose(); // (the old buffers off the GPU)
        buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(Math.max(n * 3 * 2, 600)), 6, 1);
        geometry.setAttribute('instanceStart', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
        geometry.setAttribute('instanceEnd', new THREE.InterleavedBufferAttribute(buffer, 3, 3));
        if (dashed) {
          distances = new THREE.InstancedInterleavedBuffer(new Float32Array(buffer.array.length / 3), 2, 1);
          geometry.setAttribute('instanceDistanceStart', new THREE.InterleavedBufferAttribute(distances, 1, 0));
          geometry.setAttribute('instanceDistanceEnd', new THREE.InterleavedBufferAttribute(distances, 1, 1));
        }
      }
      buffer.array.set(p.subarray(0, n * 3));
      buffer.needsUpdate = true;
      if (dashed) {
        distances.array.set(from.getAttribute('lineDistance').array.subarray(0, n));
        distances.needsUpdate = true;
      }
      geometry.instanceCount = n / 2;
      material.resolution.set(size.width, size.height);
      line.matrix.copy(matrix);
      line.matrixWorld.copy(matrix);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

const RIM_WIDTH = 0.004; // a grains' or cloth's outline: its share of the distance away (about 3 px in the window's 60° view)
/** The fattened copies' material: `color`, seen from behind, each corner pushed out along its normal by RIM_WIDTH of its distance. */
function rimMaterial(color) {
  const material = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec3 rimNormal = normal;
      #ifdef USE_INSTANCING
        rimNormal = mat3(instanceMatrix) * rimNormal;
      #endif
      mvPosition.xyz += normalize(normalMatrix * rimNormal) * (-mvPosition.z) * ${RIM_WIDTH.toFixed(4)};
      gl_Position = projectionMatrix * mvPosition;`,
    );
  };
  material.customProgramCacheKey = () => 'hover-rim';
  return material;
}
/** Each of `meshes` given its fattened copy (`rims`: mesh -> copy, kept), hung in it: in its frame, moved (and for droplets placed) as it is. */
function hangRims(rims, meshes, material) {
  for (const m of meshes) {
    let copy = rims.get(m);
    if (!copy) rims.set(m, (copy = rimOf(m, material)));
    if (copy.parent !== m) m.add(copy);
    copy.geometry = m.geometry;
    if (m.isInstancedMesh) copy.count = m.count;
  }
}

/** Selected grains or cloth (pour `id`): a solid yellow line round them, as a rigid one's outline (SelectedOutline). */
function SelectedRim({ id }) {
  const rims = useRef(new Map());
  const unhang = (keep = new Set()) => {
    for (const [mesh, copy] of rims.current) if (!keep.has(mesh) && copy.parent) copy.removeFromParent();
  };
  useEffect(() => () => unhang(), []); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(() => {
    const meshes = new Set(pours.get(id)?.meshes().filter(Boolean) ?? []);
    unhang(meshes);
    hangRims(rims.current, meshes, SELECTED_RIM);
  });
  return null;
}

/** A fattened copy of `mesh` (droplets: sharing where each is), to hang in it. */
function rimOf(mesh, material) {
  let copy;
  if (mesh.isInstancedMesh) {
    copy = new THREE.InstancedMesh(mesh.geometry, material, mesh.instanceMatrix.count);
    copy.instanceMatrix = mesh.instanceMatrix;
  } else copy = new THREE.Mesh(mesh.geometry, material);
  copy.frustumCulled = false;
  copy.raycast = () => null;
  return copy;
}
/** The outlines' blue (the hover tools' and Attach's target): the menus' focus ring's (styles.css, [data-pad-focus]). */
const OUTLINE_BLUE = '#5aa0ff';
/** The Delete tool's red: its hover outline, and the reticle. */
const DELETE_RED = '#ff4040';

const DITHERS = new WeakMap(); // an object's material -> its copy, dithered
/** `material`, every other pixel left out (a checkerboard on the screen): the object half there. */
function ditherOf(material) {
  if (!DITHERS.has(material)) {
    const copy = material.clone();
    const own = material.onBeforeCompile;
    copy.onBeforeCompile = (shader, renderer) => {
      own?.call(material, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace(
        'void main() {',
        'void main() {\n\tif (mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) < 0.5) discard;',
      );
    };
    const key = material.customProgramCacheKey?.() ?? '';
    copy.customProgramCacheKey = () => `${key}|dither`;
    copy.userData = { ...material.userData, dither: true };
    DITHERS.set(material, copy);
  }
  return DITHERS.get(material);
}
const isDither = (material) => Boolean(material?.userData?.dither);

const ZOOM_EASE = 12; // per second: how fast a wheel's zoom closes on where it's headed (most of it in ~0.2 s)

/**
 * The mouse wheel zooms smoothly: OrbitControls (three-stdlib's, through drei) jumps a step a
 * notch, its damping easing turning and panning but not zooming. So a wheel over the canvas is
 * caught first (on the window, capturing), its zoom kept back from the controls for that event
 * (enableZoom off till it's passed), and gathered; each frame the camera comes part of what's
 * left nearer or further from what it orbits, within the controls' distances. (Pinching on a
 * touch screen is as it was; a drag holding the wheel for itself turns the controls off: not zoomed.)
 */
function SmoothWheelZoom() {
  const controls = useThree((s) => s.controls);
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const pending = useRef(0); // the zoom still to come: log of the distance's scale
  useEffect(() => {
    if (!controls) return;
    const onWheel = (event) => {
      if (event.target !== gl.domElement || !controls.enabled) return;
      event.preventDefault();
      // (as OrbitControls' own step, 0.95^zoomSpeed a notch, a notch a hundred of deltaY, as a mouse's)
      pending.current += (event.deltaY / 100) * controls.zoomSpeed * -Math.log(0.95);
      controls.enableZoom = false;
      setTimeout(() => (controls.enableZoom = true)); // (once this event's been through the controls)
    };
    window.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => {
      window.removeEventListener('wheel', onWheel, { capture: true });
      pending.current = 0;
    };
  }, [controls, gl]);
  useFrame((_, dt) => {
    if (!controls || Math.abs(pending.current) < 1e-5) return;
    if (!controls.enabled) {
      pending.current = 0; // (a drag took over: the rest dropped)
      return;
    }
    const step = pending.current * (1 - Math.exp(-ZOOM_EASE * Math.min(dt, 0.1)));
    pending.current -= step;
    unleaned(camera, () => {
      _zoomOffset.subVectors(camera.position, controls.target);
      const distance = _zoomOffset.length();
      const to = THREE.MathUtils.clamp(distance * Math.exp(step), controls.minDistance, controls.maxDistance);
      if (to === distance) pending.current = 0; // (at its nearest or furthest: no more to come)
      camera.position.copy(controls.target).addScaledVector(_zoomOffset, to / distance);
      const pushed = cameraBounds.keepOut?.(camera.position);
      if (pushed && pushed.lengthSq() > 1e-10 && step < 0) pending.current = 0; // (zooming in against something: no further)
    });
  });
  return null;
}
const _zoomOffset = new THREE.Vector3();

const MOUSE_LOOK = Math.PI; // radians turned for a drag the canvas's height
/**
 * The mouse's right drag (off any object: one under it turns that), with Controls → Orbit: User, looks round as the gamepad's right stick
 * does: the view turned where it stands (the point looked at swung round the camera), not orbited round
 * what it looks at. Across: about the world's up; up / down: tipped, no further than straight up or down.
 * Inverted from the stick: dragging right turns left, dragging up looks down (the world pulled round with the mouse).
 * An object selected (`selected`, rigid in `registry` or a pour): the left drag, begun off any object (`pointed`: the
 * pointers over one), orbits the view round its middle, the camera and the point it looks at swung round it together
 * (dragging right swings the world right with it).
 */
const _pivot = new THREE.Vector3();

function MouseLook({ selected, registry, pointed }) {
  const sel = useRef();
  sel.current = { selected, registry };
  const controls = useThree((s) => s.controls);
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    if (!controls) return;
    const canvas = gl.domElement;
    let last = null; // the right drag
    let orbit = null; // the left drag, off any object
    const onDown = (e) => {
      if (e.button === 2) last = { x: e.clientX, y: e.clientY };
      if (e.button === 0 && !pointed.has(e.pointerId)) orbit = { x: e.clientX, y: e.clientY };
    };
    const onMove = (e) => {
      const k = MOUSE_LOOK / Math.max(1, canvas.clientHeight);
      if (orbit) {
        const dx = e.clientX - orbit.x;
        const dy = e.clientY - orbit.y;
        orbit = { x: e.clientX, y: e.clientY };
        const pivot = controls.enabled && (dx || dy) ? selectedCentre(sel.current.selected, sel.current.registry, _pivot) : null;
        if (pivot) {
          unleaned(camera, () => {
            orbitAbout(camera, controls, pivot, -dx * k, dy * k); // (the world dragged round it, as grabbed)
            controls.update();
          });
        }
      }
      if (!last) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      if (!controls.enabled || (!dx && !dy)) return; // (an object's being turned instead)
      unleaned(camera, () => {
        if (e.shiftKey !== orbitMode.on) {
          // Controls → Orbit: Object (or, User, with Shift; Object with Shift: looks): orbit round the selected object, or
          // the scene's origin with nothing selected
          const pivot = selectedCentre(sel.current.selected, sel.current.registry, _pivot) ?? _pivot.set(0, 0, 0);
          orbitAbout(camera, controls, pivot, -dx * k, dy * k);
        } else look(camera, controls, dx * k, dy * k); // (inverted: the scene dragged round, as grabbing it)
        controls.update();
      });
    };
    const onUp = (e) => {
      if (e.button === 2) last = null;
      if (e.button === 0) orbit = null;
    };
    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [controls, camera, gl, pointed]);
  return null;
}

const LOCKED_RED = '#ff4040'; // a Movable: Off object's outline, a moment, when something tries to move it
const OUTLINE = { color: '#ffd400', px: 3 }; // the selected object's outline: solid yellow, this many pixels wide

/**
 * The selected object (`id`) outlined in solid yellow: as every outline, its outline and its near side's edges
 * of 121° or sharper (wireAt), OUTLINE.px wide, where they can be seen. `bodies`: the list (its shape).
 */
function SelectedOutline({ registry, id, bodies }) {
  const geometry = useMemo(() => new THREE.BufferGeometry(), []);
  const fat = useMemo(() => wideLines(OUTLINE.color), []);
  useEffect(
    () => () => {
      geometry.dispose();
      fat.dispose();
    },
    [geometry, fat],
  );
  const size = useThree((s) => s.size);
  const shape = bodies.find((b) => b.id === id)?.shape;
  useFrame(({ camera }) => {
    const mesh = registry.get(id)?.mesh.current;
    fat.line.visible = Boolean(mesh && shape);
    if (!fat.line.visible) return;
    fat.line.material.color.set(isFlashing(id) ? LOCKED_RED : OUTLINE.color); // (Movable: Off, tried: a moment red)
    mesh.updateWorldMatrix(true, false);
    wireAt(geometry, shape, camera.getWorldPosition(_eye).applyMatrix4(_inverse.copy(mesh.matrixWorld).invert()));
    fat.update(geometry, mesh.matrixWorld, size);
  });
  return <primitive object={fat.line} />;
}
const SELECTED_RIM = rimMaterial(OUTLINE.color);

const COLLISION = { color: '#b45cff', dash: 0.006, gap: 0.004, nearer: 0.997 }; // Show Collision Mesh: purple; dashes in the shape's metres; drawn 0.3 % nearer the eye than it is

/** A line material for Show Collision Mesh, drawn a hair nearer the eye than its lines are (so they don't flicker against the surface they lie on). */
function collisionMaterial(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>\nmvPosition.xyz *= ${COLLISION.nearer.toFixed(4)};\ngl_Position = projectionMatrix * mvPosition;`,
    );
  };
  material.customProgramCacheKey = () => 'collision';
  return material;
}
// in sight: solid; behind a surface (the model's own, most often): dashed. (Transparent, so they're drawn after every solid thing.)
const COLLISION_SEEN = collisionMaterial(new THREE.LineBasicMaterial({ color: COLLISION.color, transparent: true, depthWrite: false }));
const COLLISION_HIDDEN = collisionMaterial(
  new THREE.LineDashedMaterial({ color: COLLISION.color, dashSize: COLLISION.dash, gapSize: COLLISION.gap, transparent: true, depthWrite: false, depthFunc: THREE.GreaterDepth }),
);

/**
 * Display → Show Collision Mesh: each object's collider (its convex pieces) as a purple wireframe in it, its
 * edges on the near side only (as Add Object's wireframe: sharp ones where a face of theirs looks toward the
 * eye, and the outline): solid where they can be seen, dashed where a surface (its own, mostly) hides them.
 */
function CollisionMesh({ registry }) {
  const shown = useRef(new Map()); // object id -> { geometry, seen, hidden, shape, mesh }
  useEffect(
    () => () => {
      for (const w of shown.current.values()) {
        w.seen.removeFromParent();
        w.hidden.removeFromParent();
        w.geometry.dispose();
      }
      shown.current.clear();
    },
    [],
  );
  useFrame(({ camera }) => {
    const wires = shown.current;
    for (const [id, w] of wires)
      if (!registry.has(id)) {
        w.seen.removeFromParent();
        w.hidden.removeFromParent();
        w.geometry.dispose();
        wires.delete(id);
      }
    camera.getWorldPosition(_eye);
    for (const [id, entry] of registry) {
      const mesh = entry.mesh.current;
      if (!mesh) continue;
      let w = wires.get(id);
      if (!w) {
        const geometry = new THREE.BufferGeometry();
        const line = (material) => {
          const l = new THREE.LineSegments(geometry, material);
          l.raycast = () => null;
          l.renderOrder = 6;
          l.frustumCulled = false;
          return l;
        };
        wires.set(id, (w = { geometry, seen: line(COLLISION_SEEN), hidden: line(COLLISION_HIDDEN) }));
      }
      if (w.seen.parent !== mesh) {
        mesh.add(w.seen, w.hidden); // (in the object's own frame: resized with it)
      }
      mesh.updateWorldMatrix(true, false);
      wireOf(w.geometry, colliderEdgesOf(entry.def.shape), _collisionEye.copy(_eye).applyMatrix4(_inverse.copy(mesh.matrixWorld).invert()));
    }
  });
  return null;
}
const _collisionEye = new THREE.Vector3();

const GRID = { step: 0.1, half: 1, height: 2 }; // m: Display → Show Grid: lines this far apart, over the floor (to each side), up to this high

/** Display → Show Grid: thin grey lines every 10 cm through the space over the disc (a cylinder as wide as it, 2 m high). */
function Grid() {
  const geometry = useMemo(() => {
    const points = [];
    const n = Math.round(GRID.half / GRID.step);
    const levels = Math.round(GRID.height / GRID.step);
    for (let i = -n; i <= n; i++) {
      const a = i * GRID.step;
      const reach = GRID.half; // (as far as the floor's edge)
      for (let k = 0; k <= levels; k++) {
        const y = k * GRID.step;
        points.push(-reach, y, a, reach, y, a); // along x
        points.push(a, y, -reach, a, y, reach); // along z
      }
      for (let j = -n; j <= n; j++) {
        const b = j * GRID.step;
        points.push(a, 0, b, a, GRID.height, b); // up
      }
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <lineSegments geometry={geometry} raycast={() => null}>
      <lineBasicMaterial color="#9aa0a8" transparent opacity={0.22} depthWrite={false} />
    </lineSegments>
  );
}

/**
 * `panels`: the panels' template (Options, the View panel where a headset can
 * be used, and Tools; see menu.js), `onSelect(id)` for their buttons.
 * `bodies` / `setBodies`: the objects (see Physics.jsx); `registry`: their bodies, by id.
 * `menuOverlay`: the page shows Options over the scene (Phone AR), so no panel in it.
 */
export default function Scene({ state, tracking, panels, onSelect, menuOverlay, phone, bodies, setBodies, registry, onScale, resetScale, setClip }) {
  const inSession = useXR((s) => s.mode === 'immersive-vr' || s.mode === 'immersive-ar');
  const inAR = useXR((s) => s.mode === 'immersive-ar');
  // a phone's AR session drawn as two lens-corrected eyes
  const phoneStereo = phone && inAR && state.stereo;
  // the 1-second stare is for hands-free use: controllers point and click instead
  const hasControllers = useXR((s) => s.inputSourceStates.some((input) => input.type === 'controller'));
  const immersive = inSession || state.handheld;
  // the motion-sensor view has no AR session: passthrough is the rear camera
  const cameraPassthrough = state.handheld && state.passthrough;
  const [cameraFailed, setCameraFailed] = useState(false);
  useEffect(() => setCameraFailed(false), [cameraPassthrough]);
  // Display's costly effects: the looks made again for Refraction and Surface Detail (before the objects render), and how many particles
  // (no refraction in XR: its pass draws into an empty target there, every frame)
  setLookQuality({ refraction: state.refraction && !inSession, surfaceDetail: state.surfaceDetail });
  particles.density = state.particles === 'low' ? 0.35 : 1;
  const discCollider = useRef(null); // (none now: the platform's an object; ContactSounds' old floor, left empty)
  const origin = useRef(null);
  const pointed = useMemo(() => new Map(), []);
  const viewScale = () => origin.current?.scale.x ?? 1;
  const holds = useMemo(() => new Holds(registry), [registry]);
  if (import.meta.env.DEV) window.__registry = registry; // (for tests)
  // an object resized with both hands keeps its new size (see Grab.jsx)
  const onResize = (id, transform) => record() || setBodies((list) => list.map((b) => (b.id === id ? { ...b, transform } : b)));
  // grains or cloth resized × k (the gamepad's triggers): made again at that size, where they are (see resizedPour)
  const onResizePour = (id, k) => record() || setBodies((list) => list.map((b) => (b.id === id ? resizedPour(b, k) : b)));
  // Add Object's and Paste's wireframes: the mouse's, and each controller's
  const mousePreview = useRef(null);
  const leftPreview = useRef(null);
  const rightPreview = useRef(null);
  const previews = useMemo(() => ({ left: leftPreview, right: rightPreview }), []);
  const spec = placingSpec(state.tool, state.model, state.material, state.clip, state.throttled);
  const placing = useRef(spec);
  placing.current = spec;
  const surfaces = () => [...[...registry.values()].map((e) => e.mesh.current), ...grainMeshes()].filter(Boolean); // (the platform among them; grains and cloth too)
  const onPlace = (what, position, quaternion) => {
    const body = made(what, position, quaternion, state.allowed);
    record();
    setBodies((list) => withMade(list, body));
  };
  const padPlace = useRef(null); // the gamepad's A: makes Add Object's (or Paste's) where its wireframe is (PadPreview)
  // the object Select picked last (its frame shows, to stretch it by)
  const [selected, setSelectedRaw] = useState(null);
  const attaching = useAttaching(); // attach mode's object (Attach.jsx), or null
  // the platform is never selected (a click on it is a click on the floor: none selected)
  const setSelected = useCallback((id) => setSelectedRaw(id != null && registry.get(id)?.def.platform ? null : id), [registry]);
  // (gone, by Delete, Undo or the like: none selected)
  useEffect(() => {
    if (selected != null && !bodies.some((b) => b.id === selected)) setSelected(null);
  }, [bodies, selected]);
  // another object selected (or none): its axis lock back to all (R3, Tab, X / Y / Z lock one again)
  useEffect(() => {
    axisLock.axis = null;
  }, [selected]);
  // attach mode left when its object's no longer the one selected, or gone, or another tool's taken up
  useEffect(() => {
    if (attaching != null && (attaching !== selected || state.tool !== 'select' || !bodies.some((b) => b.id === attaching))) stopAttach();
  }, [attaching, selected, state.tool, bodies]);
  // attach mode: Enter attaches (to the object outlined blue), Esc leaves it
  useEffect(() => {
    if (attaching == null) return;
    const onKey = (e) => {
      if (cameraPanelOpen() || (e.target instanceof Element && e.target.closest('input, textarea, select'))) return;
      if (e.key === 'Escape') stopAttach();
      else if (e.key === 'Enter' && attachTarget() != null) attach.now();
      else return;
      e.preventDefault();
      e.stopPropagation(); // (Esc: not Options too)
      playTick();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [attaching]);
  const aimed = useRef(null); // the object mesh the select reticle is on
  const stretcher = useMemo(() => new Stretcher(registry, holds), [registry, holds]);
  stretcher.onResize = onResize;
  stretcher.onResizePour = onResizePour;
  // the Delete tool on object `id`: taken away (undoably)
  const remove = (id) => record() || setBodies((list) => list.filter((b) => b.id !== id));
  // the Color tool on object `id`: painted the colour chosen (its look's colour that one)
  // Ctrl+C: the selected object (or, none, the one under the reticle) copied; Ctrl+X: copied and taken away; Ctrl+V: Paste
  // taken up, to put the copy down (⌘ on a Mac). Copying keeps the tool in hand (the Copy tool takes up Paste).
  const keys = useRef();
  keys.current = { selected, state, bodies, remove, setClip, onSelect, immersive };
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.repeat || e.target.closest?.('input, select, textarea')) return;
      if (e.code !== 'KeyC' && e.code !== 'KeyX' && e.code !== 'KeyV') return;
      const { selected, state, bodies, remove, setClip, onSelect, immersive } = keys.current;
      if (immersive) return;
      if (e.code === 'KeyV') {
        e.preventDefault();
        if (state.clip) onSelect(`${TOOL_PREFIX}paste`); // (held back while the load's heavy: refused)
        return;
      }
      let id = selected != null && (registry.has(selected) || pours.has(selected)) ? selected : null;
      if (id == null && aimed.current) {
        for (const [key, entry] of registry) if (entry.mesh.current === aimed.current) id = key;
        id ??= aimed.current.userData.pourId ?? null;
      }
      const def = id != null && (registry.get(id)?.def ?? bodies.find((b) => b.id === id));
      if (!def) return;
      e.preventDefault();
      setClip(clipOf(def), true);
      if (e.code === 'KeyX') {
        if (id === selected) setSelected(null);
        remove(id);
      }
      playTick();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [registry]);
  // the Transform context menu (transformMenu.js): opened for object `id` (rigid; Select taken up, it selected), its choices
  const openTransform = (id) => {
    if (id == null || !(registry.has(id) || pours.has(id)) || registry.get(id)?.def.platform) return false; // (not the platform) // (soft bodies, cloth, grains too: Gravity only, no frame)
    if (state.tool !== 'select') onSelect(`${TOOL_PREFIX}select`);
    setSelected(id);
    openTransformMenu(id);
    return true;
  };
  transformActions.run = (cmd, forId = null) => {
    const id = getTransformMenu() ?? forId;
    if (cmd.startsWith(`${TRANSFORM.color}=`)) return id != null && paint(id, cmd.slice(TRANSFORM.color.length + 1)); // (its Color's picker: OK)
    if (cmd === TRANSFORM.close || id == null) return closeTransformMenu();
    if (cmd.startsWith(`${TRANSFORM.material}=`)) {
      // a material from its Material: it made of that, where it is (as Set Material does); the menu closed
      const next = rematerial(id, cmd.slice(TRANSFORM.material.length + 1));
      closeTransformMenu();
      if (next) setSelected(next.id); // (made again, a new object: it selected, as the old one was)
      return;
    }
    if (cmd === TRANSFORM.attach) {
      // attach mode: its wiggling outline, the nearest object's, A / Enter / a click on that one to join them (Attach.jsx)
      closeTransformMenu();
      startAttach(id);
      return;
    }
    if (cmd === TRANSFORM.detach) {
      // its attachments undone, its partners' halves too (Attach.jsx); the menu closed, it still selected
      const def = registry.get(id)?.def ?? bodies.find((b) => b.id === id);
      const keys = new Set((def?.attach ?? []).map((h) => h.key));
      closeTransformMenu();
      if (!keys.size) return;
      record();
      setBodies((list) =>
        list.map((b) => {
          if (!b.attach?.some((h) => keys.has(h.key))) return b;
          const rest = b.attach.filter((h) => !keys.has(h.key));
          const { attach: _, ...others } = b;
          return rest.length ? { ...others, attach: rest } : others;
        }),
      );
      return;
    }
    if (cmd === TRANSFORM.copy) {
      // copied (as the Copy tool would), the menu closed and Paste taken up, to put copies down
      const def = registry.get(id)?.def ?? bodies.find((b) => b.id === id);
      closeTransformMenu();
      if (def) setClip(clipOf(def));
      return;
    }
    if (cmd === TRANSFORM.delete) {
      closeTransformMenu();
      setSelected(null);
      return remove(id);
    }
    if (cmd === TRANSFORM.movable) {
      // Movable: Off locks it where it is (a fixed body: nothing moves it, nor can it be picked up); undoable; the menu stays
      record();
      const h = holds.map.get(id);
      if (h) holds.release(id, h.by, true);
      setBodies((list) => list.map((b) => (b.id !== id ? b : b.movable === false ? (({ movable, ...rest }) => rest)(b) : { ...b, movable: false }))); // eslint-disable-line no-unused-vars
      return;
    }
    if (cmd === TRANSFORM.gravity) {
      // its own gravity on / off (Physics.jsx: none, it floats), undoable; the menu stays, showing it
      record();
      setBodies((list) => list.map((b) => (b.id !== id ? b : b.gravity === false ? (({ gravity, ...rest }) => rest)(b) : { ...b, gravity: false }))); // eslint-disable-line no-unused-vars
      registry.get(id)?.body.current?.wakeUp();
      return;
    }
    // Grab, Scale, Rotate: the frame's handles for it (Gizmo.jsx), the menu closed
    gizmoMode.mode = { [TRANSFORM.grab]: 'grab', [TRANSFORM.scale]: 'scale', [TRANSFORM.rotate]: 'rotate' }[cmd] ?? null;
    if (gizmoMode.mode) axisLock.axis = null; // (a transform starts on all axes)
    closeTransformMenu();
  };
  // another object selected, none, or another tool: it closes
  useEffect(() => {
    const open = getTransformMenu();
    if (open != null && (open !== selected || state.tool !== 'select')) closeTransformMenu();
  }, [selected, state.tool]);
  // Select's left click on nothing (the sky; not a drag, which orbits): none selected (a click on the floor did that till the
  // platform became an object, which a click selects)
  const emptyClick = useRef();
  emptyClick.current = () => state.tool === 'select' && setSelected(null);
  const glForEmpty = useThree((s) => s.gl);
  useEffect(() => {
    if (immersive) return;
    const canvas = glForEmpty.domElement;
    let down = null;
    const onDown = (e) => {
      if (e.button === 0) down = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    const onUp = (e) => {
      if (e.button !== 0 || !down || down.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved <= CLICK_SLOP && !pointed.has(e.pointerId)) emptyClick.current();
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointerup', onUp);
    return () => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
    };
  }, [glForEmpty, immersive, pointed]);
  // the mouse's right click (not a drag: that orbits, or turns the object): the menu, for the object under it (or the one selected); neither: the Edit panel
  const rightClick = useRef();
  rightClick.current = { open: openTransform, selected, toolsOpen: state.toolsOpen, onSelect };
  const glForMenu = useThree((s) => s.gl);
  useEffect(() => {
    if (immersive) return;
    const canvas = glForMenu.domElement;
    let down = null;
    let wasOpen = false; // the Object menu or the Edit panel open as the button went down (a press outside closes it: App.jsx, Gamepad.jsx)
    const onFirst = (e) => {
      if (e.button === 2) wasOpen = getTransformMenu() != null || rightClick.current.toolsOpen; // (window, capture: before anything closes it)
    };
    const onDown = (e) => {
      if (e.button === 2) down = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e) => {
      if (e.button !== 2 || !down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > CLICK_SLOP) return;
      const { open, selected, onSelect } = rightClick.current;
      const on = pointed.get(e.pointerId);
      // (the menu open, a right click off any object only closes it: not opened again for the one selected)
      if (wasOpen && on == null) return;
      if (open(on ?? selected)) focusMenu('transform', TRANSFORM.close);
      else if (!wasOpen && !getPicker()) {
        focusMenu('tools', TOOLS_TOGGLE);
        onSelect(TOOLS_TOGGLE);
      }
    };
    const noMenu = (e) => e.preventDefault(); // (not the browser's own)
    window.addEventListener('pointerdown', onFirst, true);
    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    canvas.addEventListener('contextmenu', noMenu);
    return () => {
      window.removeEventListener('pointerdown', onFirst, true);
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('contextmenu', noMenu);
    };
  }, [glForMenu, immersive, pointed]);
  // E, as the gamepad's X: the selected object's Edit menu, or (nothing selected) the Edit panel, opened with the focus; either open, closed
  const editKey = useRef();
  editKey.current = { open: openTransform, selected, toolsOpen: state.toolsOpen, onSelect };
  useEffect(() => {
    if (immersive) return;
    const onKey = (e) => {
      if (e.code !== 'KeyE' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || getPicker()) return;
      if (e.target.closest?.('input, select, textarea')) return;
      e.preventDefault();
      const { open, selected, toolsOpen, onSelect } = editKey.current;
      if (getTransformMenu() != null) {
        closeTransformMenu();
        playTick();
      } else if (toolsOpen) onSelect(TOOLS_TOGGLE);
      else if (open(selected)) {
        focusMenu('transform', TRANSFORM.close);
        playTick();
      } else {
        focusMenu('tools', TOOLS_TOGGLE);
        onSelect(TOOLS_TOGGLE);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [immersive]);

  const paint = (id, color = state.paintColor) => record() || setBodies((list) => list.map((b) => (b.id === id ? { ...b, color } : b)));
  // Set Material: the object made again where it is, as it's turned, of the material chosen (or a random one):
  // its shape and size kept, its colour its new material's (a solid can become a liquid, sand or cloth, and back).
  // A soft body or cloth keeps the shape it's in now: its surface as it lies made a shape of its own (shapedShape),
  // so foam squashed and turned to iron stays squashed, rigid
  const rematerial = (id, chosen = state.material) => {
    const entry = registry.get(id);
    const def = entry?.def ?? bodies.find((b) => b.id === id);
    if (!def || (def.material === chosen && !def.color)) return; // (already of it)
    if (heldBack(chosen, state.throttled)) return; // (a non-rigid one, while the load's heavy)
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const body = entry?.body.current;
    if (body) {
      position.copy(body.translation());
      quaternion.copy(body.rotation());
    } else if (pours.has(id)) {
      pourCentre(id, position); // (grains or cloth: round their middle, as they were turned when made)
      quaternion.setFromEuler(new THREE.Euler(...def.rotation));
    } else return;
    let shapeId = def.shape;
    let transform = def.transform;
    const lying = surfaceNow(id);
    if (lying) {
      try {
        const { shape: shaped, centre } = shapedShape(lying, shapeOf(def.shape).label);
        [shapeId, transform] = [shaped.id, undefined]; // (its size and squash in the surface itself, as it lies: unturned)
        position.copy(centre);
        quaternion.identity();
      } catch (e) {
        console.warn('[physics-sandbox] could not keep its shape (made as it was made instead)', e);
      }
    }
    const shape = shapeOf(shapeId);
    aboveFloor(position, quaternion, shape.geometry, transformMatrix(transform)); // (a puddle made a solid again: not into the floor)
    const next = made({ shape: shapeId, material: chosen, ...(transform && { transform }) }, position, quaternion, state.allowed);
    if (def.gravity === false) next.gravity = false; // (its own gravity, Movable and being the platform kept: only its material changes)
    if (def.attach) next.attach = def.attach; // (and its attachments: found again by their keys)
    if (def.movable === false) next.movable = false;
    if (def.platform) next.platform = true;
    record();
    setBodies((list) => list.map((b) => (b.id === id ? next : b)));
    return next;
  };
  if (import.meta.env.DEV) window.__sandbox = { bodies, rematerial, registry, holds, gl: glForMenu }; // (for tests)
  const [handlers, , click] = useTools({
    remove,
    paint,
    rematerial,
    tool: state.tool,
    model: state.model,
    material: state.material,
    allowed: state.allowed,
    throttled: state.throttled,
    clip: state.clip,
    setClip,
    registry,
    bodies,
    holds,
    setBodies,
    pointed,
    setSelected,
    preview: mousePreview,
    xrPlaces: inSession && hasControllers,
  });
  const menuPanel = useRef(null);
  const viewPanel = useRef(null);
  const toolsPanel = useRef(null);
  const performanceRef = useRef(null);
  const transformPanelRef = useRef(null);
  const panelRefs = useMemo(() => ({ menu: menuPanel, view: viewPanel, tools: toolsPanel, performance: performanceRef, transform: transformPanelRef }), []);
  const { options, view, tools, transform, performance: performancePanel } = panels;
  // the panels' templates by dock key, for the sticks, and what they've lit in each
  const menus = useRef(null);
  menus.current = { menu: options, view, tools, performance: performancePanel, transform };
  const [stickFocus, setStickFocus] = useState({});
  return (
    <>
      {cameraPassthrough && !cameraFailed ? (
        <CameraBackground
          split={state.stereo}
          onError={(e) => {
            console.warn('[physics-sandbox] camera unavailable, showing the skybox instead:', e?.message ?? e);
            setCameraFailed(true);
          }}
        />
      ) : (
        <Backdrop background={state.background} />
      )}
      <FramePacing seeThrough={false} vsync={state.vsync} />
      <RestoreViewAfterXR />
      {SCREEN_STEREO_VIEWS.includes(state.view) && !immersive && (
        <SideBySide full={state.view === 'sbsFull'} depth={state.stereoDepth} convergence={state.stereoConvergence} />
      )}
      {phoneStereo && <PhoneStereoXR />}
      {phoneStereo && state.passthrough && (
        <PhoneStereoCameraFeed
          onUnavailable={(reason) =>
            console.warn(`[physics-sandbox] no per-eye camera image (${reason}); the browser's camera view shows behind instead`)
          }
        />
      )}
      <Environment reflections={state.reflections} sky={state.background !== 'solid' && !inAR} />
      <Lights shadows={state.shadows} />
      <Physics gravity={state.gravity ? GRAVITY : NO_GRAVITY} paused={state.simPaused} timeStep={1 / state.physicsRate}>
        <WakeOnGravity gravity={state.gravity} />
        <CameraBounds enabled={!inSession && !state.handheld} registry={registry} />
        <SandboxBodies bodies={bodies} setBodies={setBodies} registry={registry} holds={holds} handlers={handlers} />
        <Attachments registry={registry} />
        <AttachMode registry={registry} bodies={bodies} setBodies={setBodies} record={record} />
        <AirDrag registry={registry} />
        <Bubbles registry={registry} setBodies={setBodies} />
        <BounceThreshold registry={registry} />
        <ContactSounds registry={registry} disc={discCollider} holds={holds} onDeform={onResize} />
        <Fluids
          bodies={bodies}
          setBodies={setBodies}
          onClick={click}
          onTake={(id) => state.tool === 'select' && setSelected(id)}
          smooth={state.liquidSurfaces}
          resolution={state.liquidDetail}
          grainDetail={state.grainDetail}
          clothDetail={state.clothDetail}
          // (picked up by Select's left button, turned by its right; their labels, pointed at)
          grabs={(e) => !e.internalPointer && state.tool === 'select' && (e.button === 0 || e.button === 2)}
          pointed={pointed}
        />
      </Physics>
      <Particles registry={registry} />
      {state.glowLights && <GlowLights registry={registry} />}
      <MaterialLabels registry={registry} holds={holds} pointed={pointed} viewScale={viewScale} selected={state.tool === 'select' ? selected : null} textSize={state.textSize} />
      <AxisGizmo selected={state.tool === 'select' ? selected : null} stretcher={stretcher} viewScale={viewScale} />
      {state.tool === 'select' && selected != null && selected !== attaching && <SelectedOutline registry={registry} id={selected} bodies={bodies} />}
      {state.tool === 'select' && selected != null && !registry.has(selected) && <SelectedRim id={selected} />}
      {/* (mounted in XR too: it keeps the probes' ripples moving) */}
      {state.tool === 'select' && !immersive && <HoverOutline registry={registry} aimed={aimed} selected={selected} holds={holds} platform={false} />}
      {inSession && <XRHeaderLabel origin={origin} tool={(TOOLS.find((t) => t.value === state.tool) ?? TOOLS[0]).label} view={VIEW_ICONS[state.view] && state.view.startsWith('phone') ? VIEW_ICONS[state.view] : 'vr'} scale={state.sceneScale} onSelect={onSelect} />}
      {transform && !immersive && <TransformPlacement registry={registry} id={getTransformMenu()} />}
      {transform && inSession && <TransformXRPlacement registry={registry} id={getTransformMenu()} groupRef={transformPanelRef} />}
      <StandIns />
      <GamepadControls
        enabled={!inSession && !state.handheld}
        tool={state.tool}
        selected={selected}
        setSelected={setSelected}
        registry={registry}
        holds={holds}
        onResize={onResize}
        onResizePour={onResizePour}
        aimed={aimed}
        place={padPlace}
        options={options}
        tools={tools}
        onSelect={onSelect}
        onPaint={paint}
        onRematerial={rematerial}
        onDelete={(id) => {
          if (registry.get(id)?.def ?? bodies.find((b) => b.id === id)) remove(id);
        }}
        transform={transform}
        onTransform={(id) => openTransform(id) && focusMenu('transform', TRANSFORM.close)}
        onCopy={(id) => {
          const def = registry.get(id)?.def ?? bodies.find((b) => b.id === id);
          if (def) setClip(clipOf(def));
        }}
      />
      {/* (after GamepadControls: aimed where the gyro or stick turned the view this frame, not the last) */}
      <Reticle show={!immersive && state.tool === 'select'} surfaces={surfaces} targetable={(mesh) => !objectOf(mesh, registry)?.entry?.def.platform} aimed={aimed} tint={null} />
      <HoverUpdate pointed={pointed} />
      {state.grid && <Grid />}
      {state.collisionMesh && <CollisionMesh registry={registry} />}
      <Preview spec={spec} previewRef={mousePreview} />
      <PadPreview enabled={!inSession && !state.handheld} spec={spec} surfaces={surfaces} previewRef={mousePreview} placeRef={padPlace} onPlace={onPlace} />
      <Preview spec={spec} previewRef={leftPreview} />
      <Preview spec={spec} previewRef={rightPreview} />
      <Player
        origin={origin}
        onScale={onScale}
        onResize={onResize}
        resetScale={resetScale}
        placing={placing}
        onPlace={onPlace}
        surfaces={surfaces}
        previews={previews}
        menus={menus}
        onSelect={onSelect}
        onFocus={setStickFocus}
        onTransform={() => openTransform(selected)}
        panels={panelRefs}
        registry={registry}
        holds={holds}
        stretcher={stretcher}
        onPick={setSelected}
        textSize={state.textSize}
        homeScale={phone && state.stereo ? PHONE_STEREO_MENU_SCALE : 1}
      >
        {immersive && !menuOverlay && <XRPanel panel={options} onSelect={onSelect} groupRef={menuPanel} focusKey={stickFocus.menu} />}
        {inSession && view && <XRPanel panel={view} onSelect={onSelect} groupRef={viewPanel} focusKey={stickFocus.view} />}
        {inSession && <XRPanel panel={performancePanel} onSelect={onSelect} groupRef={performanceRef} focusKey={stickFocus.performance} />}
        {inSession && <XRPanel panel={tools} onSelect={onSelect} groupRef={toolsPanel} focusKey={stickFocus.tools} />}
        {inSession && transform && <XRPanel panel={transform} onSelect={onSelect} groupRef={transformPanelRef} focusKey={stickFocus.transform} />}
      </Player>
      {inSession && hasControllers && state.controllerGuide && <ControllerGuide textSize={state.textSize} />}
      {immersive && !hasControllers && <GazeReticle />}
      {state.handheld ? (
        <CardboardRig split={state.stereo} />
      ) : (
        <IfInSessionMode deny={['immersive-vr', 'immersive-ar']}>
          {/* (the middle button pans, the wheel zooms; the left and right are the tools') */}
          <OrbitControls makeDefault target={LOOK_AT} enableDamping minDistance={0.3} maxDistance={20} mouseButtons={{ LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: null }} />
          <SmoothWheelZoom />
          <MouseLook selected={selected} registry={registry} pointed={pointed} />
          <HeadCamera tracking={tracking} settings={state} enabled={!immersive} />
        </IfInSessionMode>
      )}
    </>
  );
}
