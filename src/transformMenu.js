// The Object menu (a context menu; Transform in the code, its first name): a panel beside the selected object (Grab,
// Scale, Rotate, its Movable and Gravity, Color, Material, Delete),
// opened by the mouse's right click on it, the gamepad's X, or the left XR controller's X, the
// controls' focus given it. Which object it's open for lives here (App renders it windowed, Scene in
// XR); what its choices do is Scene's (`transformActions.run`), as Scene holds the selection.

export const TRANSFORM_PREFIX = 'transform:';
export const TRANSFORM = {
  close: 'transform:close',
  grab: 'transform:grab',
  scale: 'transform:scale',
  rotate: 'transform:rotate',
  gravity: 'transform:gravity',
  movable: 'transform:movable',
  color: 'transform:color',
  material: 'transform:material',
  attach: 'transform:attach',
  detach: 'transform:detach',
  copy: 'transform:copy',
  delete: 'transform:delete',
};
/** The Transform menu's Material list's ids (its Random, its kinds' dropdowns): this, then Edit's id. */
export const TRANSFORM_MATERIAL_PREFIX = 'transform:mat:';

let openFor = null; // the object's id, or null (closed)
const listeners = new Set();
const emit = () => listeners.forEach((f) => f());

export const getTransformMenu = () => openFor;
export const subscribeTransformMenu = (f) => (listeners.add(f), () => listeners.delete(f));

/** The menu opened for object `id`. */
export function openTransformMenu(id) {
  if (openFor === id) return;
  openFor = id;
  emit();
}

/** The menu closed. */
export function closeTransformMenu() {
  if (openFor == null) return;
  openFor = null;
  emit();
}

/** What a choice does: Scene's, `run(id)`. */
export const transformActions = { run: null };
