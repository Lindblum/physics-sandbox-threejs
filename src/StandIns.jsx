import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

// Stand-ins: three's refraction (a transmissive material: Glass, Ice) shows only the opaque things behind it; it draws
// them into a picture of the scene first, and bends that. Translucent objects (Flubber, Honey, Water, …: their looks
// marked `userData.standIn`, see lookMaterial) are left out of it, so they vanished behind glass. Each gets a solid
// twin here, a child sharing its geometry (and so its shape as it wobbles, squashes or flows), in its colour, that's
// opaque, so it's in that picture, and draws nothing anywhere else (the screen, shadows, reflections, rays).

const SCAN_EVERY = 0.25; // s: how often the scene's looked through for translucent meshes come or gone
const KEY = '__standIn';

/** Whether `renderer` is drawing three's refraction picture now: its own target, multisampled with mipmaps. */
function inRefractionPass(renderer) {
  const target = renderer.getRenderTarget();
  return Boolean(target && target.samples >= 4 && target.texture.generateMipmaps); // (no other target here is both)
}

function standInFor(mesh) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.4 });
  const twin = mesh.isInstancedMesh ? new THREE.InstancedMesh(mesh.geometry, material, mesh.instanceMatrix.count) : new THREE.Mesh(mesh.geometry, material);
  if (mesh.isInstancedMesh) twin.instanceMatrix = mesh.instanceMatrix; // (the same grains, where they are)
  twin.name = 'standIn';
  twin.castShadow = twin.receiveShadow = false;
  twin.frustumCulled = false; // (its owner's bounds can lag its shape: a liquid's, a cloth's)
  twin.raycast = () => {}; // (never picked, aimed at or outlined)
  twin.userData.standInFor = mesh;
  twin.onBeforeRender = (renderer) => {
    // drawn only into the refraction picture: elsewhere it writes neither colour nor depth
    const on = inRefractionPass(renderer);
    material.colorWrite = on;
    material.depthWrite = on;
    if (mesh.isInstancedMesh) twin.count = mesh.count;
    const look = mesh.material;
    if (look?.color) material.color.copy(look.color).multiplyScalar(1 / (look.userData.colorScale || 1));
  };
  return twin;
}

/** Keeps a stand-in on every translucent mesh in the scene, and takes them away as meshes go or change material. */
export function StandIns() {
  const scene = useThree((s) => s.scene);
  useEffect(
    () => () => {
      const twins = [];
      scene.traverse((o) => o.userData.standInFor && twins.push(o));
      for (const twin of twins) {
        twin.removeFromParent();
        twin.material.dispose();
        delete twin.userData.standInFor[KEY];
      }
    },
    [scene],
  );
  const since = useRef(SCAN_EVERY);
  useFrame((_, dt) => {
    since.current += dt;
    if (since.current < SCAN_EVERY) return;
    since.current = 0;
    const meshes = [];
    scene.traverse((o) => {
      if (o.isMesh && !o.userData.standInFor) meshes.push(o);
    });
    for (const mesh of meshes) {
      const wants = !Array.isArray(mesh.material) && mesh.material?.userData?.standIn === true && mesh.visible;
      const twin = mesh[KEY];
      if (wants && twin?.geometry !== mesh.geometry) {
        if (twin) {
          twin.removeFromParent();
          twin.material.dispose();
        }
        mesh[KEY] = standInFor(mesh);
        mesh.add(mesh[KEY]);
      } else if (!wants && twin) {
        twin.removeFromParent();
        twin.material.dispose();
        delete mesh[KEY];
      }
    }
  });
  return null;
}
