import themeSvg from 'lineicons/assets/svgs/regular/colour-palette-3.svg?raw';
import themeLightSvg from 'lineicons/assets/svgs/regular/sun-1.svg?raw';
import themeDarkSvg from 'lineicons/assets/svgs/regular/moon-half-right-5.svg?raw';
import themeGreenSvg from 'lineicons/assets/svgs/regular/leaf-1.svg?raw';
import themePinkSvg from 'lineicons/assets/svgs/regular/heart.svg?raw';
import sun from 'lineicons/assets/svgs/regular/sun-1.svg?raw';
import gauge from 'lineicons/assets/svgs/regular/gauge-1.svg?raw';
import ban from 'lineicons/assets/svgs/regular/ban-2.svg?raw';
import globe from 'lineicons/assets/svgs/regular/globe-1.svg?raw';
import picture from 'lineicons/assets/svgs/regular/gallery.svg?raw';
import eye from 'lineicons/assets/svgs/regular/eye.svg?raw';
import gear from 'lineicons/assets/svgs/regular/gear-1.svg?raw';
import rotate from 'lineicons/assets/svgs/regular/refresh-circle-1-clockwise.svg?raw';
import eraser from 'lineicons/assets/svgs/regular/eraser-1.svg?raw';
import pause from 'lineicons/assets/svgs/regular/pause.svg?raw';
import diamond from 'lineicons/assets/svgs/regular/diamonds-1.svg?raw';
import chevronDown from 'lineicons/assets/svgs/regular/chevron-down.svg?raw';
import chevronUp from 'lineicons/assets/svgs/regular/chevron-up.svg?raw';
import check from 'lineicons/assets/svgs/regular/check.svg?raw';
import gamepad from 'lineicons/assets/svgs/regular/game-pad-modern-1.svg?raw';
import play from 'lineicons/assets/svgs/regular/play.svg?raw';
import selectCursor from 'lineicons/assets/svgs/regular/select-cursor-1.svg?raw';
import arrowDown from 'lineicons/assets/svgs/regular/arrow-downward.svg?raw';
import volume from 'lineicons/assets/svgs/regular/volume-high.svg?raw';
import volumeMute from 'lineicons/assets/svgs/regular/volume-mute.svg?raw';
import bulb from 'lineicons/assets/svgs/regular/bulb-2.svg?raw';
import clipboard from 'lineicons/assets/svgs/regular/clipboard.svg?raw';
import trash from 'lineicons/assets/svgs/regular/trash-3.svg?raw';
import paintBucket from 'lineicons/assets/svgs/regular/paint-bucket.svg?raw';
import palette from 'lineicons/assets/svgs/regular/colour-palette-3.svg?raw';
import plusCircle from 'lineicons/assets/svgs/regular/plus-circle.svg?raw';
import download from 'lineicons/assets/svgs/regular/download-1.svg?raw';
import boxClosed from 'lineicons/assets/svgs/regular/box-closed.svg?raw';
import locked from 'lineicons/assets/svgs/regular/locked-2.svg?raw';
import unlocked from 'lineicons/assets/svgs/regular/unlocked-2.svg?raw';
import arrowsAll from 'lineicons/assets/svgs/regular/arrow-all-direction.svg?raw';
import expandSquare from 'lineicons/assets/svgs/regular/expand-square-4.svg?raw';
import xmark from 'lineicons/assets/svgs/regular/xmark.svg?raw';
import layers from 'lineicons/assets/svgs/regular/layers-1.svg?raw';
import cloud from 'lineicons/assets/svgs/regular/cloud-2.svg?raw';
import waterDrop from 'lineicons/assets/svgs/regular/water-drop-1.svg?raw';
import shirt from 'lineicons/assets/svgs/regular/shirt-1.svg?raw';
import { SHAPES } from './shapes.js';
import mouse from 'lineicons/assets/svgs/regular/mouse-2.svg?raw';
import { orbitObject, orbitUser } from './orbitIcons.js';
import { cameraIcons } from './eye/icons.js';

// Lineicons ship with a fixed fill; recolour to follow the surrounding text
// and size to the font.
const recolour = (svg) =>
  svg
    .replace(/fill="#323544"/g, 'fill="currentColor"')
    .replace(/\swidth="\d+"\sheight="\d+"/, ' width="1.25em" height="1.25em" aria-hidden="true"');

// The free Lineicons set has no VR headset (its "oculus" icon is the brand
// wordmark) and no cube, so these are drawn to match: 24px grid, 1.5px
// rounded strokes.
const headset = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<path d="M5.5 7h13A2.5 2.5 0 0 1 21 9.5v5a2.5 2.5 0 0 1-2.5 2.5h-3.13a1.5 1.5 0 0 1-1.3-.76l-.77-1.35a1.5 1.5 0 0 0-2.6 0l-.77 1.35a1.5 1.5 0 0 1-1.3.76H5.5A2.5 2.5 0 0 1 3 14.5v-5A2.5 2.5 0 0 1 5.5 7Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
<path d="M3 11.5H1.75M21 11.5h1.25" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
</svg>`;

const cube = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<path d="M12 2.75 20.25 7.25v9.5L12 21.25 3.75 16.75v-9.5L12 2.75Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
<path d="M3.75 7.25 12 11.75l8.25-4.5M12 11.75v9.5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
</svg>`;

// Undo / Redo (the free Lineicons set has neither): an arrow curling back
// left (Undo) or on right (Redo), drawn to match: 24px grid, 1.5px strokes
const undo = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<path d="M4.75 9.25h10a4.75 4.75 0 0 1 0 9.5h-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M8.25 5.75 4.75 9.25l3.5 3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
const redo = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<path d="M19.25 9.25h-10a4.75 4.75 0 0 0 0 9.5h4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
<path d="m15.75 5.75 3.5 3.5-3.5 3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

// Sphere: a circle with an equator and a meridian
const sphere = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<circle cx="12" cy="12" r="9.25" stroke="currentColor" stroke-width="1.5"/>
<path d="M2.75 12c0 2.2 4.14 4 9.25 4s9.25-1.8 9.25-4M12 2.75c-2.2 0-4 4.14-4 9.25s1.8 9.25 4 9.25" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
</svg>`;

// Solid background: a filled rectangle, as in grid-game-threejs
const solid = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<rect x="2.75" y="5" width="18.5" height="14" rx="1.5" fill="currentColor" fill-opacity="0.35" stroke="currentColor" stroke-width="1.5"/>
</svg>`;

// Stereo: a pair of eyes (one-eye Mono is Lineicons' eye)
const eyes = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<path d="M1.75 12C3.5 9 9 9 10.75 12 9 15 3.5 15 1.75 12Z M13.25 12C15 9 20.5 9 22.25 12 20.5 15 15 15 13.25 12Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
<circle cx="6.25" cy="12" r="1.4" fill="currentColor"/>
<circle cx="17.75" cy="12" r="1.4" fill="currentColor"/>
</svg>`;

// View Mode icons, drawn to match: a screen, the screen split in two,
// the screen in rows, a phone, and a phone turned sideways in a viewer (two lenses)
const monitor = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<rect x="2.75" y="4.25" width="18.5" height="12" rx="1.75" stroke="currentColor" stroke-width="1.5"/>
<path d="M12 16.25v3.5M8.5 19.75h7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
</svg>`;

// Display: the screen, as Normal view's
const display = monitor;

const monitorSbs = monitor.replace(
  '</svg>',
  `<path d="M12 6v8.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
<circle cx="7.4" cy="10.25" r="1.4" fill="currentColor"/>
<circle cx="16.6" cy="10.25" r="1.4" fill="currentColor"/>
</svg>`,
);

// 3D: SBS (Full): the split screen with a whole, unsqueezed eye in each half
const monitorSbsFull = monitor.replace(
  '</svg>',
  `<path d="M12 6v8.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
<circle cx="7.4" cy="10.25" r="2.4" stroke="currentColor" stroke-width="1.5"/>
<circle cx="16.6" cy="10.25" r="2.4" stroke="currentColor" stroke-width="1.5"/>
</svg>`,
);

// 3D Depth: two frames offset, one before the other (the two eyes' views), as grid-game-threejs draws it
const stereoDepth = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<path d="M4.57 7.87H14.48V17.78H4.57Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
<path d="M9.52 7.87V5.4H19.43V15.3H14.48" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.55"/>
</svg>`;

// 3D Convergence: two eyes' lines of sight meeting at a point, as grid-game-threejs draws it
const stereoConvergence = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<circle cx="6.63" cy="18.19" r="1.44" stroke="currentColor" stroke-width="1.5"/>
<circle cx="17.37" cy="18.19" r="1.44" stroke="currentColor" stroke-width="1.5"/>
<path d="M7.25 16.54 12 5.81l4.75 10.73" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="12" cy="5.81" r="1.03" fill="currentColor"/>
</svg>`;

const phone = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<rect x="6.75" y="2.75" width="10.5" height="18.5" rx="2" stroke="currentColor" stroke-width="1.5"/>
<path d="M10.75 18.25h2.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
</svg>`;

const phoneViewer = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<rect x="2.75" y="6.75" width="18.5" height="10.5" rx="2" stroke="currentColor" stroke-width="1.5"/>
<path d="M12 6.75v10.5" stroke="currentColor" stroke-width="1.5"/>
<circle cx="7.4" cy="12" r="2.1" stroke="currentColor" stroke-width="1.5"/>
<circle cx="16.6" cy="12" r="2.1" stroke="currentColor" stroke-width="1.5"/>
</svg>`;

// Edges: a wire frame, a ball at each corner
const edges = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<path d="M5 5h14v14H5z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
<circle cx="5" cy="5" r="2" fill="currentColor"/>
<circle cx="19" cy="5" r="2" fill="currentColor"/>
<circle cx="5" cy="19" r="2" fill="currentColor"/>
<circle cx="19" cy="19" r="2" fill="currentColor"/>
</svg>`;

// XR unavailable: the headset, struck through
const headsetOff = headset.replace(
  '</svg>',
  `<path d="M3.5 3.5 20.5 20.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
</svg>`,
);

// Controls: a gamepad, as grid-game-threejs's (its outline, D-pad and two buttons)
const controls = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<path d="M7.2 7.2h9.6l3.84 1.44 1.92 7.2-2.4 2.88-4.32-3.36H8.16l-4.32 3.36-2.4-2.88 1.92-7.2Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
<path d="M7.2 9.6v3.36M5.52 11.28h3.36" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
<circle cx="15.84" cy="10.32" r="1" fill="currentColor"/>
<circle cx="17.76" cy="12.48" r="1" fill="currentColor"/>
</svg>`;

// Accessibility: a figure with open arms, in a circle (grid-game-threejs's, drawn on this grid; the same in every project)
const accessibility = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<circle cx="12" cy="12" r="9.6" stroke="currentColor" stroke-width="1.5"/>
<circle cx="12" cy="6.5" r="1.5" fill="currentColor"/>
<path d="M6.25 9.6h11.5M12 9.6v4.3M9.1 18.7l2.9-4.8 2.9 4.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

// About: an i in a circle (the circle as Accessibility's; the same in every project)
const about = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<circle cx="12" cy="12" r="9.6" stroke="currentColor" stroke-width="1.5"/>
<circle cx="12" cy="7.5" r="1" fill="currentColor"/>
<path d="M12 11.1v5.9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
</svg>`;

// Text Size: a big A beside a small one (the same in every project)
const textSize = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<path d="M2.75 19.25 8 4.75l5.25 14.5M4.6 14.25h6.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M14.25 19.25 17.75 10l3.5 9.25M15.5 16.25h4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

// VSync, as in grid-game-threejs: a display with a frame edge running
// straight down it, or, off, torn: the edge jumping sideways halfway down
const vsyncOn = monitor.replace(
  '</svg>',
  `<path d="M10.5 6.75v7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
</svg>`,
);
const vsyncOff = monitor.replace(
  '</svg>',
  `<path d="M9.5 6.75v3.5M13.5 10.25v3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
<path d="M6 10.25h12" stroke="currentColor" stroke-width="1" stroke-opacity="0.45" stroke-linecap="round"/>
</svg>`,
);

// XR Resolution: a pixel grid, its cells finer toward one corner (as in grid-game-threejs)
const xrResolution = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<rect x="3.75" y="3.75" width="16.5" height="16.5" rx="1.5" stroke="currentColor" stroke-width="1.5"/>
<path d="M12 3.75v16.5M3.75 12h16.5" stroke="currentColor" stroke-width="1.5"/>
<path d="M7.9 3.75V12M3.75 7.9H12" stroke="currentColor" stroke-width="1" stroke-opacity="0.6"/>
</svg>`;

// XR Control Guides: a gamepad, struck through when off
const controllerGuideOn = recolour(gamepad);
const controllerGuideOff = recolour(gamepad).replace(
  '</svg>',
  `<path d="M3.5 3.5 20.5 20.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
</svg>`,
);

// Gyro Turning: a gamepad's outline with a turning arrow over it (archery-threejs's); struck through when off
const gyro = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="M7.2 11.2h9.6l3.84 1.44 1.92 5.2-2.4 2.4-4.32-2.6H8.16l-4.32 2.6-2.4-2.4 1.92-5.2ZM6 6.5a8.5 5 0 0 1 12 0M18 6.5l.4-2.6M18 6.5l-2.6-.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const gravity = recolour(arrowDown);
const gravityOff = gravity.replace(
  '</svg>',
  `<path d="M3.5 3.5 20.5 20.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
</svg>`,
);

/** `svg` struck through, for an effect turned off. */
const struck = (svg) => svg.replace('</svg>', '<path d="M3.5 3.5 20.5 20.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>');
const drawn = (d) =>
  `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="${d}" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
// Refraction (as grid-game-threejs's): a gem with a ray of light bent as it passes through;
// off, the ray goes straight through
const GEM = 'M7.87 5.81 16.13 5.81 19.02 9.52 12 19.02 4.98 9.52Z';
const refractionOn = drawn(`${GEM}M2.92 9.11 7.87 11.17 16.13 14.48 21.08 19.43`);
const refractionOff = drawn(`${GEM}M2.92 9.11 21.08 16.54`);
// Physics: an atom, three orbits round a nucleus
const scene = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><g stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><ellipse cx="12" cy="18" rx="10" ry="3.5"/><path d="M3.5 16V10h6v6"/><path d="M3.5 10L6 7.5h6L9.5 10M12 7.5v6L9.5 16"/><circle cx="17" cy="12.5" r="2.7"/></g></svg>`; // Scene group: a cube and a ball on the platform
const physics = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><g stroke="currentColor" stroke-width="1.5"><ellipse cx="12" cy="12" rx="10" ry="3.9"/><ellipse cx="12" cy="12" rx="10" ry="3.9" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="3.9" transform="rotate(-60 12 12)"/></g><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg>`;
// Soft Bodies: a blob slumped on the ground
const soft = drawn('M4.5 17.5c-.6-4.6 2.6-9.5 7.5-9.5s8.1 4.9 7.5 9.5ZM2.75 20.25h18.5');
// Jiggle: a block of jelly with wobble lines either side
const jiggle = drawn('M7.5 7.25c1.5-.6 7.5-.6 9 0 .6 3.2.6 8.3 0 11.5-1.5.6-7.5.6-9 0-.6-3.2-.6-8.3 0-11.5ZM4.25 9.5c-.9 1.5-.9 3.5 0 5M19.75 9.5c.9 1.5.9 3.5 0 5');
// Material (as grid-game-threejs's Materials): a hexagonal block face with a crack and speckles
const material = drawn('M12 4.16 18.79 8.08 18.79 15.92 12 19.84 5.21 15.92 5.21 8.08ZM8.7 7.87 11.17 11.17 10.35 13.65 13.24 16.54M11.17 11.17 15.3 10.35').replace(
  '</svg>',
  '<circle cx="15.3" cy="14.48" r="0.72" fill="currentColor"/><circle cx="7.87" cy="13.24" r="0.72" fill="currentColor"/></svg>',
);
// Grains: a heap of gravel, a few grains still falling onto it
const grains = drawn('M2.75 19.75c2.5-4.5 5.5-7 9.25-7s6.75 2.5 9.25 7ZM12 4.5v.01M9 8v.01M15 7v.01');
// Particles: a scatter of grains, bigger low down
const particle = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><g fill="currentColor"><circle cx="6.5" cy="17" r="2"/><circle cx="12.5" cy="18.5" r="2"/><circle cx="18" cy="16" r="2"/><circle cx="9.5" cy="12" r="1.5"/><circle cx="15.5" cy="10.5" r="1.5"/><circle cx="7" cy="6.5" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="18" cy="5.5" r="1"/></g></svg>`;
// File (as grid-game-threejs's): a page with its corner folded and two lines of text
// File → New / Load / Save: grid-game-threejs's `new`, `load` and `save` (menuIcons.js), its 0–1 grid × 24
const fileNew = drawn('M12 4.8v14.4M4.8 12h14.4'); // (a plus)
const fileLoad = drawn('M2.88 6.24h6.24l1.92 1.92h9.12v2.4H2.88ZM2.88 10.56H21.6l-2.4 8.64H2.88Z'); // (an open folder)
const fileSave = drawn('M4.32 3.84H16.8l3.36 3.36v12.96H4.32ZM7.68 3.84v4.8h7.2v-4.8M7.2 20.16v-6a.72.72 0 0 1 .72-.72h8.64a.72.72 0 0 1 .72.72v6'); // (a floppy disk)
const file = drawn('M7.05 4.16h7.01l3.31 3.3v12.38H7.05ZM14.06 4.16v3.3h3.31M9.11 12.41h6.19M9.11 15.72h6.19');
// Shadows: a ball and its shadow on the ground
const shadows = drawn('M15.25 9a4.25 4.25 0 1 1-8.5 0 4.25 4.25 0 0 1 8.5 0ZM4.75 19.25c0 1 3.25 1.75 7.25 1.75s7.25-.75 7.25-1.75-3.25-1.75-7.25-1.75-7.25.75-7.25 1.75Z');
// Liquid surfaces: smooth, a drop; droplets, three of them
const liquidSmooth = drawn('M12 3.25s6.25 6.6 6.25 10.75a6.25 6.25 0 0 1-12.5 0C5.75 9.85 12 3.25 12 3.25Z');
const liquidDrops = drawn('M7.5 7.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM16.25 9a3.25 3.25 0 1 1-6.5 0 3.25 3.25 0 0 1 6.5 0ZM12.75 17.5a2.75 2.75 0 1 1-5.5 0 2.75 2.75 0 0 1 5.5 0ZM21.25 16.25a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z');

// Copy: two sheets, one over the other; Grid: a lattice
const attach = drawn('M10.5 13.5a3.75 3.75 0 0 0 5.3 0l3-3a3.75 3.75 0 0 0-5.3-5.3l-1.1 1.1M13.5 10.5a3.75 3.75 0 0 0-5.3 0l-3 3a3.75 3.75 0 0 0 5.3 5.3l1.1-1.1'); // (a chain's two links: Attach)
const detach = drawn('M10.5 13.5l-1.1 1.1M13.5 10.5l1.1-1.1M8.1 12.6l-2.6 2.6a3.75 3.75 0 0 0 5.3 5.3l2.6-2.6M15.9 11.4l2.6-2.6a3.75 3.75 0 0 0-5.3-5.3l-2.6 2.6M4.5 4.5l15 15'); // (the chain's links apart, struck through: Detach)
const copy = drawn('M8.75 8.75h10.5v10.5H8.75ZM15.25 8.75v-4H4.75v10.5h4');
// a pencil
const pencil = drawn('M15.75 4.75 19.25 8.25 8.5 19H5v-3.5ZM13.25 7.25l3.5 3.5');
// Collision mesh: a box's edges, its hidden ones dashed
const collision = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="M4.75 8.75h10.5v10.5H4.75ZM4.75 8.75l4-4h10.5l-4 4M19.25 4.75v10.5l-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M8.75 4.75v10.5h10.5M8.75 15.25l-4 4" stroke="currentColor" stroke-width="1.5" stroke-dasharray="1.5 2" stroke-linecap="round"/></svg>`;
const grid = drawn('M4.75 4.75h14.5v14.5H4.75ZM9.6 4.75v14.5M14.4 4.75v14.5M4.75 9.6h14.5M4.75 14.4h14.5');

// Vibration (xr-music-threejs's; the same in every project): a controller between buzz marks; off, the marks gone and a slash through it
const vibrationBody = `<rect x="8" y="4" width="8" height="16" rx="2.5" stroke="currentColor" stroke-width="1.5"/>`;
const vibrationOn = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
${vibrationBody}
<path d="M4.75 8.5 3 10.25l1.75 1.75L3 13.75l1.75 1.75M19.25 8.5 21 10.25l-1.75 1.75L21 13.75l-1.75 1.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
const vibrationOff = `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
${vibrationBody}
<path d="M3.5 3.5l17 17" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
</svg>`;

// the input last touched, in the Header Label (threejs-ui ICONS.md): a tapping finger, a pair of controllers
const inputIcon = (d) => `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="${d}" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const inputTouch = inputIcon('M9.5 14.75V8.5a1.5 1.5 0 0 1 3 0v4.75l4.4.9a2 2 0 0 1 1.6 2.3l-.5 2.9a3 3 0 0 1-3 2.4h-2.6a3 3 0 0 1-2.4-1.2l-3.3-4.3a1.4 1.4 0 0 1 2.1-1.85ZM6.75 9.9a4.5 4.5 0 1 1 8.5 0');
const inputXR = inputIcon('M10 7.25a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM6.25 7.25h.01M4.5 10.6l1.15 8.2a1.8 1.8 0 0 0 3.55-.5l-1-7.85M21.5 7.25a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM17.75 7.25h.01M19.5 10.6l-1.15 8.2a1.8 1.8 0 0 1-3.55-.5l1-7.85');

const ICONS = {
  ...cameraIcons, // (Camera Tracking's: eye/icons.js)
  theme: recolour(themeSvg),
  themeLight: recolour(themeLightSvg),
  themeDark: recolour(themeDarkSvg),
  themeGreen: recolour(themeGreenSvg),
  themePink: recolour(themePinkSvg),
  inputMouse: recolour(mouse),
  inputTouch,
  inputPad: controls,
  inputXR,
  orbitUser, // Controls → Orbit: User
  orbitObject, // Controls → Orbit: Object
  attach,
  detach,
  copy,
  paste: recolour(clipboard),
  delete: recolour(trash),
  color: recolour(paintBucket),
  palette: recolour(palette),
  add: recolour(plusCircle),
  import: recolour(download),
  imported: recolour(boxClosed),
  movable: recolour(unlocked), // Object → Movable: On
  fixed: recolour(locked), // Object → Movable: Off
  remove: recolour(xmark),
  gridOn: grid,
  gridOff: struck(grid),
  collisionOn: collision,
  collisionOff: struck(collision),
  refractionOn,
  refractionOff,
  shadowsOn: shadows,
  shadowsOff: struck(shadows),
  glowOn: recolour(bulb),
  glowOff: struck(recolour(bulb)),
  detailOn: recolour(layers),
  detailOff: struck(recolour(layers)),
  liquidOn: liquidSmooth,
  liquidOff: liquidDrops,
  particlesHigh: recolour(cloud),
  particlesLow: struck(recolour(cloud)).replace('M3.5 3.5 20.5 20.5', 'M6 18.5 18 18.5'),
  mono: recolour(eye),
  stereo: eyes,
  vr: headset,
  vrOff: headsetOff,
  on: recolour(sun),
  off: recolour(ban),
  solid,
  // (drawn as small as grid-game-threejs's: 65% of the icon's box, not Lineicons' 81%)
  gear: recolour(gear),
  edit: pencil,
  skybox: recolour(globe),
  passthrough: recolour(picture),
  rotate: recolour(rotate),
  pause: recolour(pause),
  shape: cube,
  undo,
  redo,
  sphere,
  select: recolour(selectCursor),
  play: recolour(play),
  eye: recolour(eye),
  gravity,
  gravityOff,
  file,
  physics,
  scene,
  eraser: recolour(eraser), // Scene → Clear Objects (LI eraser-1)
  particle,
  grains,
  grainsOff: struck(grains),
  particleOff: struck(particle),
  soft,
  softOff: struck(soft),
  jiggle,
  jiggleOff: struck(jiggle),
  fluid: recolour(waterDrop),
  fluidOff: struck(recolour(waterDrop)),
  cloth: recolour(shirt),
  clothOff: struck(recolour(shirt)),
  newScene: fileNew, // File → New (grid-game's `new`)
  save: fileSave, // File → Save (grid-game's `save`)
  open: fileLoad, // File → Load (grid-game's `load`)
  soundOn: recolour(volume),
  soundOff: recolour(volumeMute),
  material,
  vibrationOn,
  vibrationOff,
  reflectionsOn: recolour(sun),
  reflectionsOff: recolour(sun).replace('</svg>', '<path d="M3.5 3.5 20.5 20.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'),
  edges,
  monitor,
  display,
  monitorSbs,
  monitorSbsFull,
  stereoDepth,
  stereoConvergence,
  phone,
  phoneViewer,
  faces: recolour(diamond),
  // a dropdown, closed and open, and the chosen option in its list
  dropdown: recolour(chevronDown),
  dropdownOpen: recolour(chevronUp),
  check: recolour(check),
  accessibility,
  about,
  controls,
  textSize,
  xrResolution,
  vsyncOn,
  vsyncOff,
  controllerGuideOn,
  controllerGuideOff,
  gyroOn: gyro,
  warning: drawn('M12 4 20.75 19.25H3.25ZM12 9.75v4.25M12 16.6v.01'), // the load's heavy already: at a costly material's right end
  load: recolour(gauge), // the Performance panel (LI gauge-1)
  grab: recolour(arrowsAll), // Transform → Grab (LI arrow-all-direction)
  scale: recolour(expandSquare), // Transform → Scale (LI expand-square-4)
  // Transform Axes: Local, a turned frame (its axes tilted with a tilted square); Global, a globe
  axesLocal: drawn('M12 3.75 20.25 9.6 16.6 19.25H7.4L3.75 9.6ZM12 13.5l4-6M12 13.5l-6.25-1.6M12 13.5l.9 5.75'),
  axesGlobal: drawn('M12 4.75a7.25 7.25 0 1 0 0 14.5a7.25 7.25 0 1 0 0-14.5ZM4.75 12h14.5M12 4.75c-2.4 2-3.4 4.5-3.4 7.25s1 5.25 3.4 7.25c2.4-2 3.4-4.5 3.4-7.25S14.4 6.75 12 4.75Z'),
  gyroOff: gyro.replace('</svg>', '<path d="M3.5 3.5 20.5 20.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'),
};

// each shape's own, drawn from its edges (see shapes.js): "shape:<id>"
for (const s of Object.values(SHAPES)) if (s.icon) ICONS[`shape:${s.id}`] = s.icon;

/** Icon `name`'s SVG; "shape:<id>" also an imported model's, drawn after the icons were gathered (its outline: silhouette.js). */
const iconOf = (name) => ICONS[name] ?? (name?.startsWith('shape:') ? SHAPES[name.slice(6)]?.icon : undefined);

/** The icon of model (shape) `id`, as the Model dropdown shows it (an imported one: its outline, if it has one), or null. */
export function modelIcon(id) {
  const s = id != null ? SHAPES[id] : null;
  if (!s) return null;
  if (s.id === 'cube') return 'shape';
  if (s.id === 'sphere') return 'sphere';
  if (s.imported && !s.icon) return 'imported';
  return `shape:${s.id}`;
}

/** An icon as a standalone SVG in a fixed colour, for drawing onto a canvas. */
export function iconSvg(name, color = '#ffffff') {
  return (iconOf(name) ?? '')
    .replace(/currentColor/g, color)
    .replace(/width="1\.25em" height="1\.25em"/, 'width="96" height="96"');
}

export default function Icon({ name }) {
  return <span className="icon" dangerouslySetInnerHTML={{ __html: iconOf(name) }} />;
}
