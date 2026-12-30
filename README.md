# Physics Sandbox

Pick up, throw and stack real-size solids (cubes, spheres, Platonic, Catalan and stellated polyhedra) of 45 materials, real and fictional, liquids that pour, gravel that heaps and snow that packs and crumbles, on a platform at your feet, hearing them knock, ring and scrape, some glowing, smoking or burning, on a desktop, in stereo 3D, or in WebXR (VR, passthrough AR, phone viewers).

Live: https://lindblum.github.io/physics-sandbox-threejs/

Built with [three.js](https://threejs.org), React, [@react-three/fiber](https://r3f.docs.pmnd.rs), [@react-three/xr](https://pmndrs.github.io/xr/), [@react-three/rapier](https://github.com/pmndrs/react-three-rapier) and Vite.

## Run

```sh
npm install
npm run dev        # http://localhost:5176, with a Quest 3 emulator on localhost
npm run dev:xr     # HTTPS on your LAN, for a real headset or phone
npm run build      # static site in dist/ (relative paths, any host)
npm run preview    # the build, on http://localhost:5276
```

## The sandbox

- Everything is real size: the floor is a solid concrete platform, a 2 m square 10 cm thick, lined every 10 cm, its top the floor you stand on in XR. You start at its centre: standing on it in XR, 50 cm above it windowed. Gravity doesn't move it and it can't be picked up.
- In XR, hold both grips in mid-air (no object at either probe) and move your hands apart or together to scale the scene, and turn them to turn it, about your hands' midpoint, as in Tilt Brush. The scale shows at the end of the Header Label (press it, or point a trigger at it, for real size). It's you that changes size, so the physics doesn't.
- Ten cubes start 10 cm above it: Wood: Oak, Steel, Rubber, Ice, Glass, Granite, Foam, Aluminium, Gold and Plastic. Each has its own density (so mass), friction and bounce.
- Edit → Tool: Add Model makes one of the shape chosen in Edit → Model (picking one takes up Add Model). Model opens Import… and three dropdowns: Polyhedral (the cube, the box, a cube hollow and open at the top, and the polyhedra), Curved (Sphere, Cylinder, Torus, Helix, Hollow Cylinder, Hollow Hemisphere) and Imported (empty until something's imported); the one holding the model chosen reads "Name: Model", of the Material chosen, or a random one: Cube (10 cm), Sphere (10 cm), Cylinder (10 cm), Torus (14 cm), Hollow Cylinder (a tube 10 cm across and tall, open at both ends, its wall 6 mm thick), Hollow Hemisphere (a bowl 14 cm across, its wall 6 mm thick); the hollow ones collide as their surface's triangles, so things sit in them, Tetrahedron, Octahedron, Icosahedron, Dodecahedron, Stellated Dodecahedron, Stellated Icosahedron, Rhombic Dodecahedron, Truncated Octahedron, Rhombic Triacontahedron (15 cm across their points). The stellated ones collide as what they are: a core with a pyramid on each face.
- Edit → Model → Import… (first in Model) brings in a 3D file of your own (glTF / GLB, OBJ, STL, PLY or FBX; not Draco-compressed glTF): its meshes merged, centred and sized 15 cm across, its Z axis up (glTF and FBX, which say which way is up themselves, as they say); its icon is its outline, upright too. Where its faces meet within 15° of flat it's shaded smooth (`src/smooth.js`); sharper edges stay edges. It collides as a low-resolution collision mesh of convex pieces, which keeps its holes and hollows (a ring's middle, the gaps between a gear's teeth, at 24 voxels across its longest side: a 15 cm gear's 9 mm gaps stay open): it's voxelized and filled, the solid merged into boxes, and each box trimmed to the model's convex hull so its rounded outside stays round; coarser where that would take more than 128 pieces. It's kept in the browser's cache (IndexedDB) and listed in Model → Imported from then on, each with an X at its right end that takes it off the list and out of the cache (objects already made of it stay until the page is reloaded). Import isn't available in XR (no file picker there).
- An object you point at, or pick up, shows its material and mass over it.
- With Select, windowed, the mouse is a select reticle: grid-game-threejs's touch ball (bluish energy, the XR probes' too) on the first surface under it, brighter over an object. With the gamepad it sits at the middle of the screen, on the first surface straight ahead. With Select, the object it's on is outlined in grey (its outline and every edge but those within 15° of flat, or of a curve: solid where you can see them, dashed where its surface hides them), to show it can be selected; selected, in solid yellow. Liquids, gravel, cloth and soft bodies bend, so they have no edges to draw: they get a line round them instead (all of a pour at once), in the same colour. Select selects them as it takes them (pressing on them, or the gamepad's A): a solid yellow line round them, their label showing; they have no frame to stretch them by. Select's right button turns the handful it takes, where it is, as it turns a rigid object. Selected, the gamepad's sticks move and turn a handful from their middle (as a mouse drag takes a handful), and L3 and the D-pad lift it; LT and RT shrink and grow the whole about its middle, its bottom staying put (drawn at the new size meanwhile, made again at it when let go: each grain bigger or smaller, a cloth's threads longer or shorter, made of as many; a grain or a cloth's ball kept between 2 mm and 8 cm).
- With Add Model (or Paste), a grey dashed wireframe shows where it would go (its outline as you see it, and its edges but those shaded smooth, on the side facing you): on the surface under the mouse, or in XR on the surface a controller points at, or round its probe when it points at nothing. A click, or the trigger, makes it there.
- While the gamepad steps through a menu (Edit or Options), the rest of the screen is dimmed 25%.
- Copy takes an object (its shape, material, size and colour) and takes up Paste, which makes more like it; Delete (or the Del key, for the one selected) takes one away.
- In Grab, limited to one axis (X / Y / Z, Tab, or the gamepad's R3), the selected object moves along that axis only, however it's moved: dragged, by the gamepad (its D-pad works any axis, the left stick as far as it points along it) or held in XR. On all axes it moves freely.
- Color paints an object. Taking it up opens the browser's colour picker (windowed), and Edit → Color: #RRGGBB (the palette icon), with its swatch, changes the colour later (remembered). The reticle glows in that colour, and the object under it is outlined in it (solid where seen, dashed where hidden). Clicking an object (the gamepad's A, an XR trigger) sets its look's colour to that one, keeping its material's pattern, shine and physics. Liquids, gravel, cloth and soft bodies are painted too (all of a pour at once). Painted objects keep their colour when copied, and in a saved scene (`sandbox_color`). Choosing a colour needs the windowed view: XR has no colour picker.
- In XR, grip an object you're holding with your other hand too (its probe on it, or its ray pointing at it) to turn and resize it: it follows your hands, turns with them, and grows or shrinks with the distance between them. Hold a trigger to stretch it only along the line between the probes. It keeps its new size and shape, collider and mass included (and in saved scenes).
- The controller buzzes softly while its probe touches an object (not while its grip is held), and as hard as a held object strikes something, softly while it slides.
- Everything moves through air: it drags (foam and cotton drift down), and buoys things up, so Smoke and Steam rise. Gases and plasmas pass through things; Fire, Plasma and Unobtainium hover where they're left; heavy Fog sinks and spreads over the floor; Haze hangs in the air, drifting; Dander's flakes flutter down and settle. Flubber bounces and wobbles, and Glue wobbles too (both marked (Jiggle): a rigid body whose look squashes and springs back when struck); Glue's knocks are muffled; Gelatin, Foam, Silicone and Wool are soft bodies, dented by what presses on them and springing back, and Wet Clay keeps its dents; Glue sticks to whatever it touches, the floor too, and picks up gravel, droplets and the surfaces of cloth and soft bodies, until pulled well apart.
- Water, Oil, Honey, Mercury and Gravel are simulated as grains (`src/Fluids.jsx`): a shape of them is several hundred small bodies that pour, splash, puddle and heap, and push and are pushed by the objects. Liquids' droplets cling together (Mercury beads up) and drag on each other (Honey is slow), drawn as one smooth surface round them wherever they are, clusters splashed apart included (metaballs); Gravel's stones are round but hardly roll (drawn as pebbles), so they heap; a heap of them or of snow at rest sleeps, costing next to nothing (`src/settle.js`). Fabric (Cloth) makes the shape as a stuffed cushion of fabric: a mesh of points held by threads, pushed out by its stuffing, that squashes, sags and folds, and the mouse can pick up. A grip (probe or ray) or the mouse takes a handful of a liquid or gravel, or a patch of cloth, and throws it; pointed at or held, they show their material and whole mass. Up to 2400 grains at once (the oldest pours go). A liquid or gravel made another material keeps the shape it lies in: each lump becomes an object of its own (the 12 biggest; stray drops go), or, made another liquid or gravel, its grains stay where they are. Soft bodies are a mesh of points held in shape by shape matching (each pulled back toward its rest shape, fitted to where it is), their wobbling against each other damped so they settle still. Their names say so: (Fluid), (Grains), (Particle), (Cloth), (Soft).
- Glowing materials (Fire, Plasma, Kryptonite, Glow-in-the-Dark Plastic, Unobtainium) light what's around them: the four nearest you at once.
- Particles: Smoke, Steam and Fire give off smoke, steam and flames, glowing things motes; Gravel and Snow throw up dust where they're struck, liquids splash.
- Things that strike or slide on each other sound like what they're made of, louder and brighter the harder and heavier, from where they are (see below).
- Anything that falls off the disc or floats away is gone; one of the first ten comes back above the disc.

## Materials

`src/materials.csv` is the table: a row a material, a column a property. Add a column and every material has it (`material.row.<column>` in code); add a row and it's in the Material dropdown. 45 so far, among them: Smoke, Steam, Heavy Fog, Haze, Dander, Water, Vegetable Oil, Honey, Ice, Snow, Oak, Pine, Cardboard, Cloth, Wool, Leather, Rubber, Foam, Plastic, Glass, Terracotta, Porcelain, Brick, Concrete, Granite, Marble, Clay, Cast Iron, Steel, Aluminium, Copper, Gold, Mercury, Gravel, Gelatin, Silicone, Glue, Fire, Plasma, Glow-in-the-Dark Plastic, and the fictional Mirror (reflects everything, undimmed: what's really there, to check the others' reflections by), Flubber, Kryptonite and Unobtainium.

| Columns | |
| --- | --- |
| `state`, `density_kg_m3`, `fill` | solid / liquid / gas; mass is density × fill × volume (a hollow thing is mostly air) |
| `friction`, `restitution` | sliding and bounce (friction by the lesser of two surfaces, bounce by their average; nothing slower than 0.5 m/s bounces, so things put down on rubber settle) |
| `color` … `clearcoat` | the look: colour, metalness, roughness, opacity, transmission, index of refraction, sheen, clearcoat |
| `emissive`, `emissive_intensity`, `emissive_pattern`, `light_cd` | glow (all over, or only in the texture's hollows, its cracks), and the light it casts |
| `luster`, `reflectance` | its kind of shine (metallic, vitreous, resinous, waxy, …) and how much a non-metal mirrors |
| `texture`, `texture_scale_m`, `normal_strength`, `pattern_contrast`, `roughness_variance` | its surface: a procedural pattern (grain, brushed, hammered, speckle, veins, cracks, crystal, weave, pores, …) at real size, its bumps, how it shades the colour and varies the roughness |
| `color_variance` | how much one object's colour differs from the next |
| `restitution_combine`, `gravity_scale`, `damping`, `jiggle` | bounciness off anything (Flubber), hovering, settling, wobbling |
| `collides`, `sticky`, `plasticity` | what it bumps into (all, the floor only, nothing), whether it glues itself to what it touches, whether it stays squashed where struck |
| `simulation`, `soft_stiffness`, `grain_count`, `sim_cohesion`, `sim_viscosity`, `sim_thickness`, `sim_bond` | made of grains (liquid, granular), a cloth or a soft body; how firmly a soft one springs back; how many grains in a 10 cm cube's worth, how they cling and drag, and how strongly a whole blob resists changing shape (Honey: a heap creeps out flat); the knock (m/s) that breaks grains frozen together apart (snow's: `src/snow.js`) |
| `particles`, `particle_rate`, `impact_particles` | what it gives off, how much, and what flies where it's struck |
| `impact_*`, `scrape_*` | the synthesized sounds: a 10 cm object's ring (pitch, ring time, partials, noise, brightness, loudness) and its sliding hiss |
| `youngs_modulus_gpa` … `speed_of_sound_m_s` | for simulations to come: stiffness, melting and boiling points, specific heat, conductivity, viscosity, speed of sound |

## Sound

Synthesized live (Web Audio, `src/sound.js`), no recordings. A strike rings both things: a few decaying partials at the material's pitch (lower for bigger things) plus a burst of noise, as loud as the hit's speed × √mass (light knocks much quieter) and brighter the harder it is; a shape landing on several of its pieces at once (a helix, or across the floor's wedges) has them counted together as one blow; things already touching need a harder jolt to ring, and things glued together don't. Soft bodies and cloth sound as one object, all their points' knocks together. Sliding hisses through a band around both materials' scrape pitch, louder the faster and harder it presses; a rolling ball rumbles. Each sound comes from where it happens, in XR too.

## Files

Options → File → Save saves a `.glb` (glTF 2.0): the disc, every object where it is, their PBR materials with their textures (glass and water see-through with their index of refraction, glowing things emissive) and the sun. Blender opens it with File → Import → glTF 2.0; each object's material, mass, density, friction, bounce and velocity are in its Custom Properties. Load brings one back (one saved here, or re-exported from Blender with custom properties included).

The scene takes its file's name, without the extension, when it's saved or loaded: the button then reads `Save: <name>`, and saving again suggests that name (a dated one, `physics-sandbox-…`, until it has one). New clears it. The name is given in the browser's Save dialog where there is one (Chrome, Edge), else in a box asking for it (Brave, unless its File System Access API flag is on, Firefox, Safari); in XR or from a gamepad's press neither can be shown, so it downloads under the name it has.

## Options

| Setting | Choices |
| --- | --- |
| File | New (an empty disc), Load (.glb), Save (.glb) |
| Scene | Gravity On / Off, Simulation Running / Paused, Physics Rate (30 to 240 Hz), Grain Detail and Cloth Detail (25 to 200 %: how fine pours and cloth are made), Soft Bodies / Jiggle / Fluids / Cloth / Grains / Particles On / Off (two to a row) (Off: that kind of material can't be made, Random skips it, and those already on the disc are taken away, since they can cost a lot), Reset Objects / Clear Objects (every object gone but the platform, two to a row) |
| Controls | What the input last touched does: the mouse and keys, a gamepad or the XR controllers, drawn and labelled |
| Display | View Mode, Background (Solid, Skybox, Passthrough), VSync, XR Resolution, Show Grid (every 10 cm over the floor, up to 2 m), Show Collision Mesh (each object's collider in purple lines, its near-side edges: solid where seen, dashed where its surface hides them), and the costly effects, each to turn down where frames run short: Reflections, Refraction (off at first in a headset; Glass and Ice bend what is behind them, translucent things such as Flubber, Honey and Water showing through them as solid stand-ins in their colour, and themselves blending rather than bending), Shadows, Glow Lights, Surface Detail, Liquid Surfaces (Smooth metaballs / Droplets) and their detail, Particles (High / Low). With the skybox behind, Reflections mirror it (brightened, with a studio's lights for highlights): plainly in polished metals, mercury, glass and ice; with a solid colour or passthrough, a neutral studio. Each of the eight nearest polished objects (four in a headset) mirrors what's round it from where it stands; the rest share one picture from over the middle of the disc |
| Accessibility | Volume, Vibration (to 200%), Text Size, XR Control Guides |
| Edit (its own panel, top right; its bottom-left corner resizes it, as Options' bottom-right does Options, each size remembered; its buttons flow into as many columns as its width fits; the gamepad's X opens it, nothing selected) | Undo, Redo; Add Object: opened, it takes up Add Object (closed again, back to Select; Paste is taken up by the Object menu's Copy/Paste, Ctrl+C / Ctrl+X, Ctrl+V), and holds Model: Import…, then the dropdowns Polyhedral, Curved and Imported (what Add Object makes); Material: Random, then a dropdown for each kind, simplest first: Rigid, Jiggle, Soft, Cloth, Grains, Liquids, Gases & Plasma (the one holding the material chosen reads, say, "Rigid: Steel") |

## Controls

| | Desktop | XR |
| --- | --- | --- |
| Pick up and throw | Select's left: drag an object, let go while moving; the wheel moves it nearer / further | Grip: what the probe (the bluish energy ball at the controller's tip) touches, or what you point at; Select + trigger drags too |
| Turn an object | Select's right: drag an object (across: about the up; up / down: about the screen's across) | |
| Stretch an object | Select it (Select, click it; click the disc for none): it's outlined in yellow and its frame shows, a red cube on X, green on Y, blue on Z (part of the scene: the cubes and cones lit, hidden behind what's in front of them; the lines solid where seen, dashed where something hides them). Drag a cube along its line (left button): out longer, in shorter (the far side stays put); its volume and mass follow, on its label | Select it (grip it, or trigger on it), then take a cube with a grip (the probe on it, or pointing at it) or the trigger, and pull along its line; or hold it with both grips (Turn / resize, below) |
| Make a shape | Pick it in Edit → Model (Add Model), click the disc or an object (its wireframe shows where) | Point at a surface, or at nothing (round the probe), and pull the trigger |
| Paste | Click where it goes | Point and pull the trigger |
| Undo / Redo | Edit → Undo / Redo, or `Ctrl+Z` / `Ctrl+Y` (`Ctrl+Shift+Z`) | Edit → Undo / Redo |
| Scale the scene | | Both grips in mid-air: hands apart / together, turn them |
| Turn / resize an object | | Hold it, grip it with the other probe too; a trigger: stretch along the hands' line |
| Held object | | Thumbstick up / down pushes it away / reels it in, left / right rolls it |
| Orbit / zoom, move | Drag / scroll | Walk; left stick moves (the way the left controller points), right stick turns |
| Menus by stick | | Press a stick in (L3 / R3): it works the panels docked on its controller (its probe turns orange): up / down through them, left / right sets a slider, A / X chooses, B / Y goes back a level; press it again to move |
| Performance | `Alt+P` or the gauge button (top left, beneath Options), closed as the page starts: frame rate, CPU and GPU load, draw calls, triangles, resolution, cache; it doesn't pause | Docked on the left controller, above View |
| Panels | `Enter` / `Esc` toggles Options (`Esc` in Add Object or Paste: back to Select first); `Alt+2` View Mode: Normal, `Alt+3` 3D: SBS (Half); `Alt+C` Camera Tracking (a camera chosen); `E` toggles Edit (the selected object's, or the panel); `G` gravity, `P` pause, `R` reset | View and Options dock on the left controller, Edit on the right; hold a grip on a panel to move it, tap twice to dock / undock, three times to bring them all |

### Gamepad (windowed)

| | Nothing selected | Select's object selected | In a menu (the Edit panel, Options) |
| --- | --- | --- | --- |
| Left stick | Move about (level, the way you face) | Move it; held in (L3), lift it (pushed or not) | Step up / down (left / right: a slider) |
| Right stick | Look round (Controls → Orbit: Object: orbit the selected, or the middle; R3 or a tap of Select switches it) | Turn it (as the view orbits) | |
| Gyro (Controls → Gyro Turning) | As the right stick: look round, or orbit | Turn it, following the pad as if it were in your hands: it starts with a real turn of the pad and stops when the pad's held still (in Grab / Scale / Rotate with one axis, about that axis) | |
| LT / RT | | Shrink / grow it | |
| A | Select: select the object under the reticle; Add Model (or Paste): make one where its wireframe is (straight ahead of the middle of the screen); else step into the Edit panel (opening it) | Select another object under the reticle | Press what's lit |
| B | Another tool than Select (Add Model, …): back to Select | Let go of it (none selected) | Back a level (an open group or list closes); from the top, close the menu |
| D-pad | Up / down: rise / sink | Up / down: raise / lower it | Step |
| X / Y | Undo / Redo | The same (letting it go first) | The same |
| Start | Open Options and step into it; open, close it | The same | The same |

The selected object is held while the sticks or triggers move it, and let go (still) once they've rested a moment: then its new size is its own, collider and mass too.

### Camera Tracking (windowed)

The webcam as a control (`src/eye/`, threejs-ui's shared files, first made for archery-threejs), read on this device with MediaPipe's face landmarker and never sent. Options → Controls:

- **Camera**: the webcam facing you. **Camera Tracking** (`Alt+C`): its panel, with the picture, Set Home Position, Camera FoV and both features' finer settings. The simulation pauses while it's open.
- **Head Tracking**: the camera leans the way your head moves from home, on top of the mouse, gamepad and gyro (`src/HeadCamera.jsx`); it doesn't go through the floor or solid objects.
- **Head Turning**: the view turns with your face from home, and back with it, on top of where the controls point it.

Here R3 switches Orbit, so home is set in the panel only (its button, R3 there, or a right click on the picture). Near the edge of the picture, a dashed outline shows where your head is.

### Undo / Redo

Each action takes a snapshot of the scene as it starts (`src/history.js`): making, pasting, deleting, painting, changing an object's material, resizing it, dragging or throwing it (a press that moves it less than 1 cm, to select it, doesn't count), Reset Objects, New and Open. A snapshot is every object where it is and how it's moving then, a pour's grains each where it is. Undo puts the scene back as it was before the last action, and the physics carries on from there; Redo does it again. Nothing runs between actions; 30 steps are kept each way, and a new action clears Redo. Gravity and the options aren't part of it.

## Layout

- `src/materials.csv`, `src/materials.js`: the materials table and its reader
- `src/shapes.js`: the shapes, their colliders and icons
- `src/Gamepad.jsx`: the gamepad, windowed
- `src/eye/`, `src/HeadCamera.jsx`: Camera Tracking (shared), and what it does to the windowed camera
- `src/CameraBounds.jsx`: the windowed camera kept out of the floor and solid objects (orbiting, zooming, panning and the gamepad all stop at them; gases, fog and grains it passes through)
- `src/touchBall.js`, `src/Reticle.jsx`: the touch ball (grid-game-threejs's), as the XR probes and the select reticle
- `src/imports.js`: Model → Import: reading 3D files, and keeping them in IndexedDB
- `src/textures.js`: the materials' procedural surfaces
- `src/Reflections.jsx`: what the objects reflect: live pictures of the scene, the polished ones' own
- `src/particles.js`: the particles
- `src/Fluids.jsx`, `src/Cloth.jsx`: liquids and gravel, as grains, and cloth, as a sheet; `src/liquidSurface.js`: a liquid's smooth surface, its grid only round its droplets
- `src/Physics.jsx`: the disc, the objects, holding and throwing, air drag, glow lights, the material labels, what contacts do
- `src/sound.js`: the sounds' synthesis
- `src/sceneFile.js`: saving and opening scenes (.glb)
- `src/Scene.jsx`, `src/App.jsx`: the scene and the tools, app state, keyboard and windowed panels
- `src/menu.js`, `src/XRMenuPanel.jsx`: the shared panels (Options, View, Edit) and their XR (canvas) panels
- `src/Grab.jsx`, `src/grip.js`: grips, controller probes, scaling the scene and panel docking
- `src/SideBySide.jsx`: the windowed stereo view
- `src/PhoneStereo.jsx`, `src/Cardboard.jsx`, `src/CardboardLens.js`, `src/Gaze.jsx`: phone XR, phone viewers and gaze dwell-to-click
