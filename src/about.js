// Options → About (threejs-ui): what this is, which build, what it's made with and from, and what stays on
// the device, as a well's rows: [name, value, 0 (as many lines as it takes)]. The version, commit and
// date come from the build (vite.config.js); three's and React's versions from themselves.

import { REVISION } from 'three';
import { version as REACT } from 'react';

const { version, commit, date } = __BUILD__;

const SOURCE = 'github.com/lindblum/physics-sandbox-threejs';
/** The rows whose value is a link (windowed; in XR it's text: a page opened would leave the session). */
export const ABOUT_LINKS = { Source: `https://${SOURCE}` };
/** A link's id in the menu, for the keys and gamepad: this, then its address. */
export const LINK_PREFIX = 'link:';
/** Opens link `id`'s page in a new tab. (A gamepad's press may be refused by the browser: it isn't a click.) */
export const openLink = (id) => window.open(id.slice(LINK_PREFIX.length), '_blank', 'noopener');

export const aboutRows = (title) => [
  [title, 'Pick up, throw and stack objects of different materials, on the screen or in XR', 0],
  ['Version', commit ? `${version} (${commit}), ${date}` : `${version} (development)`, 0],
  ['Built With', `three.js r${REVISION}, React ${REACT}, react-three (fiber, drei, xr), Rapier, MediaPipe, Lineicons`, 0],
  ['Source', SOURCE, 0],
  ['Assets', 'Sky: ESO/S. Brunier (CC BY 4.0), recoloured. Face model: MediaPipe (Google)', 0],
  ['Privacy', 'Nothing you do here is sent anywhere: files you open or import are read on this device, and so is the camera, if you turn it on. Settings are kept in this browser', 0],
];
