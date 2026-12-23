// Raycasts against big meshes through a bounding-volume tree (three-mesh-bvh)
// instead of testing every triangle: the reticle, the pad's aim and the mouse's
// hover each cast a ray every frame, and against a 100k-triangle model that was
// about 5 ms a ray (the Load maxing out as soon as such a model was on screen).
//
// Only for meshes of BIG_TRIANGLES or more whose geometry holds still: a tree
// is built the second time the same geometry is hit unchanged, and dropped if
// it changes after (cloth, soft bodies and the liquids' surfaces move their
// vertices every frame, so they keep the plain test). `indirect` leaves the
// geometry's index as it is (other code reads its triangle order).
import * as THREE from 'three';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';

const BIG_TRIANGLES = 2000;
const plain = THREE.Mesh.prototype.raycast;
const seen = new WeakMap(); // geometry → { seen, built }: stamps (not in userData, which clones share)

/** A stamp that changes whenever the geometry's vertices or index do. */
const stampOf = (g) => `${g.attributes.position.version}/${g.index?.version ?? -1}/${g.attributes.position.count}`;

THREE.Mesh.prototype.raycast = function raycast(raycaster, hits) {
  const g = this.geometry;
  const pos = g?.attributes?.position;
  const triangles = pos ? (g.index ? g.index.count : pos.count) / 3 : 0;
  if (triangles < BIG_TRIANGLES || this.isInstancedMesh || this.isSkinnedMesh || this.morphTargetInfluences?.length) return plain.call(this, raycaster, hits);
  const stamp = stampOf(g);
  let s = seen.get(g);
  if (!s) seen.set(g, (s = {}));
  if (g.boundsTree && s.built !== stamp) g.boundsTree = null; // (it changed: the tree is stale)
  if (!g.boundsTree) {
    if (s.seen !== stamp) {
      s.seen = stamp; // (seen once; built if it's the same next time)
      return plain.call(this, raycaster, hits);
    }
    g.boundsTree = new MeshBVH(g, { indirect: true });
    s.built = stamp;
  }
  return acceleratedRaycast.call(this, raycaster, hits);
};
