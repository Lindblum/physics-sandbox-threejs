import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { getPerf } from './perf.js';

// What the objects reflect (the metals and the glassy ones most). With the skybox behind: the sky, brightened (the
// stars alone are too dark to mirror: metals and mercury would look black in it), with a studio's lights in it for
// highlights. With passthrough or a solid colour behind, the stars would look wrong: a neutral studio instead.
// Display → Reflections off: nothing (only the lights light them; faster).
//
// Reflections are live: a probe sees the scene itself (the objects, in their colours, and the disc) with that sky and
// studio round it, a face or two of its six a frame, and what it saw becomes what's reflected. A reflection is looked
// up by its direction alone, so it's only right for what stands where the probe looked from: seen from the middle of
// the disc, an object between the middle and a sphere is on the wrong side of the sphere, and the sphere mirrors
// itself. So each polished object (the nearest MAX_OWN) has a picture of its own, from its middle, itself left out.
// The rest (rough ones, liquids, cloth) share the one over the middle of the disc.
//
// (Still a picture from one point: right on a ball for things some way off, less so for what nearly touches it, and a
// flat face mirrors as if all were far away. Nothing polished mirrors itself.)
//
// Mirror (materials.csv, shader: mirror) reflects what's really there, at its own brightness: the backdrop as it's
// seen, no brightened sky nor studio lights. For checking the others by.

const SKY_URL = `${import.meta.env.BASE_URL}img/skybox.jpg`;
const PROBE = { size: 256, at: [0, 0.3, 0] }; // px a face; where the shared one looks from (m)
const SKY_REFLECTION = 4; // how much brighter the sky is in reflections than behind (the stars are dim)
const ENVIRONMENT_INTENSITY = 0.5; // the studio's light on the objects, besides the sun's (fuller, it washes them out)
const SKY_ENVIRONMENT_INTENSITY = 0.7; // the sky's (and its lights') light on the objects
const MAX_OWN = 8; // pictures of their own at once...
const MAX_OWN_XR = 4; // ...and in a headset
const SCAN_EVERY = 0.25; // s: how often it's looked through which objects have them
const KEEP = 0.8; // one that has a picture counts as this much nearer, so two as near don't swap back and forth

/** Whether an object of `material` mirrors sharply enough to want a picture of its own. */
function isPolished({ look }) {
  return (look.metalness >= 0.5 && look.roughness <= 0.4) || (look.transmission > 0 && look.roughness <= 0.1);
}
const isMirror = (material) => material.shader === 'mirror';

/** What's drawn over the scene rather than being in it (labels, outlines, the reticle): not reflected. */
function isOverlay(o) {
  if (o.isSprite || o.isLineSegments2) return true;
  return Boolean(o.material) && !Array.isArray(o.material) && o.material.depthTest === false;
}

const _eye = new THREE.Vector3();
const _at = new THREE.Vector3();

/** The middle of `mesh` as it is now, in the world. */
function middleOf(mesh, to) {
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  return to.copy(mesh.geometry.boundingSphere.center).applyMatrix4(mesh.matrixWorld);
}

/** Gives an object back the look it shares with the others of its material. */
function release(own) {
  if (own.mesh.material === own.look) own.mesh.material = own.base;
  own.look.dispose();
  own.out?.dispose();
}

/** `registry`: the rigid objects by id (Physics.jsx). `sky`: the skybox is behind. */
export function Reflections({ reflections, sky, registry }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const base = useRef(null); // the sky and studio (a PMREM render target), round the live probes
  const probe = useMemo(() => {
    const target = new THREE.WebGLCubeRenderTarget(PROBE.size, { type: THREE.HalfFloatType });
    const camera = new THREE.CubeCamera(0.01, 250, target); // (far enough for the solid backdrop's dome)
    // owns: an object's id -> { mesh, material, base (its shared look), look (its own copy), out (its reflections, once seen) }
    // job: whose picture is being taken: null (the shared one's) or an id; face: the next of its six
    return { target, camera, face: 0, job: null, pmrem: null, out: null, ready: false, compiling: false, owns: new Map(), overlays: [], since: SCAN_EVERY };
  }, []);
  useEffect(
    () => () => {
      if (probe.out && scene.environment === probe.out.texture) scene.environment = null;
      for (const own of probe.owns.values()) release(own);
      probe.owns.clear();
      probe.target.dispose();
      probe.out?.dispose();
      probe.pmrem?.dispose();
      probe.out = probe.pmrem = null;
    },
    [probe, scene],
  );

  /** Which objects have pictures of their own: the Mirrors first, then the polished ones nearest the eyes. */
  const scan = (camera) => {
    const { owns } = probe;
    probe.overlays.length = 0;
    scene.traverse((o) => isOverlay(o) && probe.overlays.push(o));
    camera.getWorldPosition(_eye);
    const wanted = [];
    for (const [id, { mesh, material, def }] of registry) {
      if (!mesh.current || def.platform || !isPolished(material)) continue;
      const far = middleOf(mesh.current, _at).distanceTo(_eye) * (owns.has(id) ? KEEP : 1);
      wanted.push({ id, mesh: mesh.current, material, order: isMirror(material) ? far - 1000 : far });
    }
    wanted.sort((a, b) => a.order - b.order);
    wanted.length = Math.min(wanted.length, gl.xr.isPresenting ? MAX_OWN_XR : MAX_OWN);
    const kept = new Map(wanted.map((w) => [w.id, w]));
    for (const [id, own] of owns) {
      const w = kept.get(id);
      if (w?.mesh === own.mesh && w.material === own.material) continue;
      release(own);
      owns.delete(id);
    }
    for (const { id, mesh, material } of wanted) {
      if (owns.has(id) || mesh.material.userData.dither) continue; // (half there, about to be deleted: once it isn't)
      owns.set(id, { mesh, material, base: mesh.material, look: mesh.material.clone(), out: null });
    }
  };

  /** Each object with a picture wearing its own look; made again where it was painted, or Display's looks changed. */
  const dress = () => {
    for (const own of probe.owns.values()) {
      const { mesh } = own;
      if (mesh.material !== own.look && mesh.material !== own.base && !mesh.material.userData.dither) {
        own.look.dispose();
        own.base = mesh.material;
        own.look = own.base.clone();
      }
      if (!own.out) continue; // (nothing seen yet: the shared reflections till then)
      own.look.envMap = own.out.texture;
      own.look.envMapIntensity = isMirror(own.material) ? 1 : scene.environmentIntensity;
      if (mesh.material === own.base) mesh.material = own.look;
    }
  };

  /** The next picture to take, after `job`'s: the shared one, then each object's in turn. */
  const nextJob = (job) => {
    const ids = [null, ...probe.owns.keys()];
    return ids[(ids.indexOf(job) + 1) % ids.length];
  };

  /** One face of the current picture; after the sixth, what it saw becomes what's reflected. */
  const drawFace = () => {
    // (its object gone midway: on to the next)
    if (probe.job !== null && !probe.owns.has(probe.job)) {
      probe.job = nextJob(null);
      probe.face = 0;
    }
    const own = probe.job === null ? null : probe.owns.get(probe.job);
    const mirror = own && isMirror(own.material);
    const { camera } = probe;
    if (probe.face === 0) {
      // (all six from the one place, though it moves meanwhile)
      if (own) middleOf(own.mesh, camera.position);
      else camera.position.set(...PROBE.at);
      camera.updateMatrixWorld(true);
    }
    const hidden = [];
    const hide = (o) => {
      if (!o.visible) return;
      o.visible = false;
      hidden.push(o);
    };
    // (the solid backdrop's dome, in AR, is an overlay by its material, but it's what a Mirror sees)
    for (const o of probe.overlays) if (!mirror || o.material?.side !== THREE.BackSide) hide(o);
    if (own) hide(own.mesh);
    const { background, backgroundIntensity, backgroundBlurriness } = scene;
    // (round it, the sky and studio as reflected, not the dim stars behind)
    if (!mirror || !background) scene.background = base.current.texture;
    scene.backgroundIntensity = 1;
    scene.backgroundBlurriness = 0;
    const target0 = gl.getRenderTarget();
    const face0 = gl.getActiveCubeFace();
    const mip0 = gl.getActiveMipmapLevel();
    const xr0 = gl.xr.enabled;
    const shadows0 = gl.shadowMap.autoUpdate;
    gl.xr.enabled = false;
    gl.shadowMap.autoUpdate = false; // (the last frame's shadows, which have the hidden object's too)
    gl.setRenderTarget(probe.target, probe.face);
    gl.render(scene, camera.children[probe.face]);
    gl.shadowMap.autoUpdate = shadows0;
    gl.xr.enabled = xr0;
    gl.setRenderTarget(target0, face0, mip0);
    Object.assign(scene, { background, backgroundIntensity, backgroundBlurriness });
    for (const o of hidden) o.visible = true;
    probe.face = (probe.face + 1) % 6;
    if (probe.face) return;
    probe.pmrem ??= new THREE.PMREMGenerator(gl);
    if (own) own.out = probe.pmrem.fromCubemap(probe.target.texture, own.out);
    else {
      probe.out = probe.pmrem.fromCubemap(probe.target.texture, probe.out);
      scene.environment = probe.out.texture;
    }
    probe.job = nextJob(probe.job);
  };

  // a face or two a frame (all six of every picture at once would stall it)
  useFrame(({ camera: eyes }, dt) => {
    if (!reflections || !base.current) return;
    const { camera } = probe;
    if (camera.coordinateSystem !== gl.coordinateSystem) {
      camera.coordinateSystem = gl.coordinateSystem;
      camera.updateCoordinateSystem();
      camera.updateMatrixWorld(true);
    }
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
    probe.since += dt;
    if (probe.since >= SCAN_EVERY) {
      probe.since = 0;
      scan(eyes);
    }
    const faces = probe.owns.size && !gl.xr.isPresenting && !getPerf().heavy ? 2 : 1;
    for (let i = 0; i < faces; i++) drawFace();
    dress();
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
      probe.job = null;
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
      for (const own of probe.owns.values()) release(own);
      probe.owns.clear();
      if (scene.environment && (scene.environment === target?.texture || scene.environment === probe.out?.texture)) scene.environment = null;
      target?.dispose();
    };
  }, [gl, scene, reflections, sky, probe]);
  return null;
}
