import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { createTouchBallMaterial, touchBallTime } from './touchBall.js';
import { getLastInput } from './controlsGuide.js';

// The select reticle, windowed: the XR probes' touch ball (touchBall.js) on the first surface
// (an object or the disc) straight ahead of the mouse, or of the middle of the screen when the
// gamepad was the input last touched. It keeps one size on screen however far that is, shows
// through what's in front of it, and brightens over an object. Over the scene it stands in for
// the mouse's own arrow (hidden meanwhile); off every surface (the sky), or over a panel, the
// arrow is back. It also keeps the touch balls' ripples moving (touchBallTime), in XR too.

const SIZE = 0.012; // its radius, per metre away (about 20 px across, in the window's 60° view)

/**
 * `show`: a tool that picks objects is in hand, windowed; `surfaces()`: what it lands on (the disc first).
 * `aimed` (a ref): set each frame to the mesh it's on (null: the disc, or nothing). `tint`: a colour
 * (#rrggbb) to glow in instead of its blue (the Color tool's colour, Delete's red), or none.
 */
export function Reticle({ show, surfaces, aimed, tint = null }) {
  const { camera, pointer, gl } = useThree();
  const mesh = useRef(null);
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
    if (!m) return;
    const pad = getLastInput() === 'pad';
    let hit = null;
    if (show && (pad || inside.current)) {
      raycaster.setFromCamera(pad ? _centre : pointer, camera);
      hit = raycaster.intersectObjects(surfaces(), false)[0] ?? null;
    }
    m.visible = Boolean(hit);
    if (aimed) aimed.current = hit && hit.object !== surfaces()[0] ? hit.object : null;
    // (the mouse's arrow hidden while the reticle stands in for it)
    const cursor = hit && !pad ? 'none' : '';
    if (gl.domElement.style.cursor !== cursor) gl.domElement.style.cursor = cursor;
    if (!hit) return;
    m.position.copy(hit.point);
    m.scale.setScalar(hit.distance * SIZE);
    material.uniforms.uHot.value = hit.object === surfaces()[0] ? 0 : 1;
    material.uniforms.uTinted.value = tint ? 1 : 0;
    if (tint) material.uniforms.uTint.value.set(tint);
  });
  return (
    <mesh ref={mesh} material={material} visible={false} renderOrder={7} raycast={() => null}>
      <sphereGeometry args={[1, 24, 16]} />
    </mesh>
  );
}

const _centre = new THREE.Vector2(0, 0);
