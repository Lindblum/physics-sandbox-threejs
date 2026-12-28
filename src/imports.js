// Edit → Model → Import: 3D files brought in from the user's disk. Each is kept
// in the browser's cache (IndexedDB, so it's still there next visit) and made a
// shape like the built-in ones (shapes.js): its meshes merged, centred, sized
// stood with its Z axis up (Z_UP, below), 15 cm across its farthest points (as the polyhedra), its collider their
// convex hull. Removed (the X on its choice), it leaves the list and the cache;
// objects already made of it stay until the page is reloaded.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { importedShape } from './shapes.js';
import { SILHOUETTE_VERSION, silhouetteIcon } from './silhouette.js';

/** The file types Import takes (the file picker's `accept`). */
export const IMPORT_ACCEPT = '.glb,.gltf,.obj,.stl,.ply,.fbx';

// The files whose Z axis is stood up along the scene's vertical (their front, -Y, then faces +Z). The others say which
// way is up themselves, and their loaders have it upright already: glTF is always Y up (Blender's Z, exported), FBX notes it.
const Z_UP = ['stl', 'obj', 'ply'];

const DB = 'physics-sandbox';
const STORE = 'imports';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(mode, fn) {
  const db = await openDB();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const result = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(result.result ?? result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** The file's name without its extension, for the Model dropdown. */
const labelOf = (name) => name.replace(/\.[^.]+$/, '') || name;

/** A loaded file's meshes as one triangle soup (positions only), in the file's own units. */
function mergedGeometry(object) {
  object.updateMatrixWorld(true);
  const points = [];
  const p = new THREE.Vector3();
  object.traverse((child) => {
    if (!child.isMesh || !child.geometry?.getAttribute('position')) return;
    const g = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry;
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(child.matrixWorld);
      points.push(p.x, p.y, p.z);
    }
    if (g !== child.geometry) g.dispose();
  });
  if (!points.length) throw new Error('It has no meshes');
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return geometry;
}

/** A file's bytes (`ext` its extension) parsed into one triangle soup. */
async function parse(bytes, ext) {
  if (ext === 'glb' || ext === 'gltf') {
    const gltf = await new Promise((resolve, reject) => new GLTFLoader().parse(bytes, '', resolve, reject));
    return mergedGeometry(gltf.scene);
  }
  if (ext === 'obj') return mergedGeometry(new OBJLoader().parse(new TextDecoder().decode(bytes)));
  if (ext === 'fbx') return mergedGeometry(new FBXLoader().parse(bytes, ''));
  const geometry = ext === 'stl' ? new STLLoader().parse(bytes) : new PLYLoader().parse(bytes);
  if (!geometry.getAttribute('position')) throw new Error('It has no meshes');
  const soup = geometry.index ? geometry.toNonIndexed() : geometry;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', soup.getAttribute('position'));
  return out;
}

/**
 * Record `{ id, name, ext, bytes, icon? }` made a shape (registered in SHAPES). Returns { id, label, icon }.
 * Its icon (its outline, silhouette.js) is made the first time and kept in the record (`fresh`: a new one).
 */
async function build(record) {
  const geometry = await parse(record.bytes, record.ext);
  if (Z_UP.includes(record.ext)) geometry.rotateX(-Math.PI / 2);
  const label = labelOf(record.name);
  const shape = importedShape(record.id, label, geometry);
  const kept = record.icon?.version === SILHOUETTE_VERSION ? record.icon.svg : undefined;
  let svg = kept;
  if (svg === undefined)
    try {
      svg = silhouetteIcon(shape.geometry, true);
    } catch (e) {
      console.warn(`[physics-sandbox] could not draw ${record.name}'s icon`, e);
      svg = null;
    }
  record.icon = { version: SILHOUETTE_VERSION, svg };
  shape.icon = svg ?? undefined; // (none: the Imported icon, see menu.js)
  return { id: record.id, label, icon: Boolean(svg), fresh: kept === undefined };
}

/** The models imported before, from the cache, each made a shape: [{ id, label }], oldest first. Ones that no longer load are skipped. */
export async function loadImports() {
  let records = [];
  try {
    records = await withStore('readonly', (store) => store.getAll());
  } catch (e) {
    console.warn('[physics-sandbox] could not read the imported models', e);
    return [];
  }
  records.sort((a, b) => a.added - b.added);
  const out = [];
  for (const record of records) {
    try {
      const model = await build(record);
      // (its icon made just now: kept with it, for next time)
      if (model.fresh) withStore('readwrite', (store) => store.put(record)).catch((e) => console.warn('[physics-sandbox] could not keep the icon', e));
      out.push(model);
    } catch (e) {
      console.warn(`[physics-sandbox] could not load the imported model ${record.name}`, e);
    }
  }
  return out;
}

/** `file` (from the file picker) made a shape and kept in the cache. Returns { id, label }; throws if it can't be read. */
export async function importModel(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (!IMPORT_ACCEPT.split(',').includes(`.${ext}`)) throw new Error(`.${ext} files aren't supported (${IMPORT_ACCEPT.replaceAll(',', ', ')})`);
  const record = { id: `imported-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: file.name, ext, bytes: await file.arrayBuffer(), added: Date.now() };
  const model = await build(record); // (before caching it: one that won't load isn't kept)
  try {
    await withStore('readwrite', (store) => store.put(record));
  } catch (e) {
    console.warn('[physics-sandbox] could not cache the imported model (it lasts until the page is reloaded)', e);
  }
  return model;
}

/** Imported model `id` taken out of the cache. */
export async function removeImport(id) {
  await withStore('readwrite', (store) => store.delete(id));
}

/** Asks for a 3D file with the browser's file picker; resolves to the File, or null if none was chosen. Call it from a press (a user gesture). */
export function pickModelFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = IMPORT_ACCEPT;
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}
