import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { createTouchBallMaterial, touchBallTime } from './touchBall.js';
import { getLastInput } from './controlsGuide.js';

// The select reticle, windowed: the XR probes' touch ball (touchBall.js) on the first surface
// (an object or the disc) straight ahead of the mouse, or of the middle of the screen when the
// gamepad was the input last touched; off every surface (the sky), FAR away along that line. It keeps
// one size on screen however far that is, and shows through what's in front of it. A ring round it
// in the hovered objects' outline blue (OUTLINE_BLUE), RING.px wide, shows over an object the tool
// could take, the ball brightened too; on anything else, none. Over
// the scene it stands in for the mouse's own arrow (hidden meanwhile); over a panel, the arrow is
// back. It also keeps the touch balls' ripples moving (touchBallTime), in XR too.

const SIZE = 0.012; // its radius, per metre away (about 20 px across, in the window's 60° view)
const FAR = 2; // m: where it sits on nothing
const RING = { px: 3, idle: new THREE.Color('#5aa0ff'), idleAlpha: 0, on: new THREE.Color('#5aa0ff'), onAlpha: 1 };

/** The ring: a camera-facing disc drawn as a band between radius 1 and `outer` (its units the ball's radius). */
function ringMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { outer: { value: 1.3 }, color: { value: RING.idle.clone() }, alpha: { value: RING.idleAlpha } },
    vertexShader: /* glsl */ `
      varying vec2 vXY;
      void main() {
        vXY = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float outer;
      uniform vec3 color;
      uniform float alpha;
      varying vec2 vXY;
      void main() {
        float r = length(vXY);
        float w = fwidth(r);
        float a = smoothstep(1.0 - w, 1.0, r) * (1.0 - smoothstep(outer - w, outer, r));
        if (a <= 0.0) discard;
        gl_FragColor = vec4(color, a * alpha);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

/**
 * `show`: a tool that picks objects is in hand, windowed; `surfaces()`: what it lands on (the platform among them).
 * `targetable(mesh)`: whether the tool could take the object it's on. `aimed` (a ref): set each frame to
 * that mesh when it could (else null). `tint`: a colour (#rrggbb) to glow in instead of its blue (the
 * Color tool's colour, Delete's red), or none.
 */
export function Reticle({ show, surfaces, targetable = () => true, aimed, tint = null }) {
  const { camera, pointer, gl, size } = useThree();
  const mesh = useRef(null);
  const ring = useRef(null);
  const ringLook = useMemo(ringMaterial, []);
  useEffect(() => () => ringLook.dispose(), [ringLook]);
  const inside = useRef(false); // (the mouse over the canvas, not a panel)
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const material = useMemo(() => {
    const m = createTouchBallMaterial(1); // (a unit ball, scaled: its ripples as on a 2 cm probe, a centimetre round)
    m.depthTest = false;
    return m;
  }, []);
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => {
    const el = gl.domElement;
    const enter = () => (inside.current = true);
    const leave = () => (inside.current = false);
    el.addEventListener('pointerenter', enter);
    el.addEventListener('pointermove', enter);
    el.addEventListener('pointerleave', leave);
    return () => {
      el.removeEventListener('pointerenter', enter);
      el.removeEventListener('pointermove', enter);
      el.removeEventListener('pointerleave', leave);
      el.style.cursor = '';
    };
  }, [gl]);

  useFrame((_, dt) => {
    touchBallTime.value += dt;
    const m = mesh.current;
    const r = ring.current;
    if (!m || !r) return;
    const pad = getLastInput() === 'pad';
    const on = show && (pad || inside.current);
    let hit = null;
    if (on) {
      camera.updateMatrixWorld(); // (turned this frame, by the gyro or a stick: its matrix is otherwise last frame's till it's drawn)
      raycaster.setFromCamera(pad ? _centre : pointer, camera);
      hit = raycaster.intersectObjects(surfaces(), false)[0] ?? null;
    }
    const target = hit && targetable(hit.object) ? hit.object : null;
    m.visible = r.visible = on;
    if (aimed) aimed.current = target;
    // (the mouse's arrow hidden while the reticle stands in for it)
    const cursor = on && !pad ? 'none' : '';
    if (gl.domElement.style.cursor !== cursor) gl.domElement.style.cursor = cursor;
    if (!on) return;
    const distance = hit ? hit.distance : FAR;
    if (hit) m.position.copy(hit.point);
    else m.position.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, FAR);
    m.scale.setScalar(distance * SIZE);
    // the ring: round it, facing the eye, RING.px wide on screen
    r.position.copy(m.position);
    r.quaternion.copy(camera.quaternion);
    r.scale.copy(m.scale);
    const perPx = camera.isPerspectiveCamera ? (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, size.height) : 0;
    ringLook.uniforms.outer.value = 1 + (RING.px * perPx) / SIZE;
    ringLook.uniforms.color.value.copy(target ? RING.on : RING.idle);
    ringLook.uniforms.alpha.value = target ? RING.onAlpha : RING.idleAlpha;
    material.uniforms.uHot.value = target ? 1 : 0;
    material.uniforms.uTinted.value = tint ? 1 : 0;
    if (tint) material.uniforms.uTint.value.set(tint);
  });
  return (
    <>
      <mesh ref={mesh} material={material} visible={false} renderOrder={7} raycast={() => null}>
        <sphereGeometry args={[1, 24, 16]} />
      </mesh>
      <mesh ref={ring} material={ringLook} visible={false} renderOrder={8} raycast={() => null} frustumCulled={false}>
        <circleGeometry args={[1.6, 48]} />
      </mesh>
    </>
  );
}

const _centre = new THREE.Vector2(0, 0);
