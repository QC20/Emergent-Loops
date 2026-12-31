# Emergent Loops

<div align="center">
  <img src="media/showcase.gif" alt="Emergent Loops: fine striations flowing outward in concentric bands, bending where a pointer passes, then shifting through copper, spectral and membrane palettes" width="80%">
  <p>
    <a href="https://qc20.github.io/Emergent-Loops/"><strong>Open the live piece →</strong></a>
  </p>
  <p><em>Simplex noise read through polar and cartesian space at once. It bends around you, sounds when you touch it, and loops without a seam.</em></p>
</div>

## What this is

Emergent Loops looks at what happens when different mathematical spaces collide. It samples 3D simplex noise through two coordinate systems at the same time. One reading happens in polar space (radius and angle from a centre point). The other maps the same field through cartesian coordinates. The interference between the two produces striations that look biological but come purely from the math.

The image recalls wood grain, rippling water and cell structures without settling on any of them. Nothing is predefined. The coherence you see comes from the algorithm itself.

Version 2 turns the sketch into a piece you can be inside:

- **Presence.** Move through the field and the grain bends around you, then slowly heals. On a phone, drag with one or more fingers.
- **Sound.** An optional generative score made entirely in the browser: a drone whose brightness follows the striation density, and tape-loop voices on incommensurate periods that keep drifting in and out of phase. Every note sends a ring through the image. Tap the field to strike your own; the angle of the tap picks the note.
- **Listening.** With the microphone on, the field breathes with the room and answers low-frequency hits.
- **Real loops.** Loop mode makes the animation exactly periodic, so you can record a seamless video loop in one click.
- **Autopilot.** When nobody is around, a slow ghost wanders through the field. After a while the composition starts to drift by itself, so the piece never sits still in an empty room.
- **Every moment is a link.** All settings live in the address bar. Pause and share, and the link reopens the same frame.
- **Camera presence.** With the webcam on, people moving in front of the screen bend the field without touching anything. Motion is measured with optical flow on a 64×48 greyscale image that never leaves the device.
- **Pen-plotter output.** Export the exact edges of the striations as an SVG, sized in millimetres, with one layer per pen when the chroma offset is strong.
- **Instrument.** Plug in a MIDI controller: knobs and faders drive the parameters (learnable), keys strike rings and notes, the pitch wheel moves through time, program changes pick presets.
- **Walls of screens.** Several windows can show adjacent parts of one field, sharing clock, composition and rings, for multi-display installations.

## Controls

| Input | Action |
| --- | --- |
| Move / drag | Bend the field |
| Click / tap | Strike a ring (with sound on) |
| Scroll | Move through time |
| Shift + scroll, pinch | Zoom |
| <kbd>Space</kbd> | Pause / play |
| <kbd>R</kbd> / <kbd>M</kbd> / <kbd>Z</kbd> | New composition / mutate / undo |
| <kbd>1</kbd>–<kbd>9</kbd> | Presets (1 is the original piece) |
| <kbd>A</kbd> / <kbd>L</kbd> / <kbd>W</kbd> | Sound / microphone / camera |
| <kbd>O</kbd> | Loop on / off |
| <kbd>S</kbd> / <kbd>Shift</kbd>+<kbd>S</kbd> | Save PNG / PNG at 4× |
| <kbd>V</kbd> | Record one seamless loop (MP4 or WebM) |
| <kbd>X</kbd> | Export SVG for pen plotters |
| <kbd>K</kbd> | Keep this moment in the local gallery |
| <kbd>C</kbd> | Copy a link to this moment |
| <kbd>P</kbd> / <kbd>F</kbd> / <kbd>H</kbd> | Panel / fullscreen / help |

The control panel (<kbd>P</kbd>) exposes everything: rings, striations, chroma, warp, zoom, tempo, loop length, nine cosine palettes, tint, invert, grain, vignette, presence, autopilot, camera, tilt (on phones), sound, MIDI and capture. Double-click a slider to reset it.

**MIDI.** Turn MIDI on in the panel. CC 16–23 map to rings, striations, chroma, warp, zoom, tempo, tint and presence, CC 1 (mod wheel) to warp and CC 7 to volume. To remap, press *MIDI learn*, move a slider, then move a knob. Learned mappings stay in the browser.

### URL options

| Option | Effect |
| --- | --- |
| `#seed=…&cells=…&…` | The composition. Written automatically as you change things. |
| `#…&t=0.42` | Start at an exact moment (added to shared links while paused). |
| `?kiosk` | Installation mode: no interface, hidden cursor, autopilot always on. |
| `?embed` | No title card, for iframes. |
| `?paused` | Start paused. |
| `?q=0.5` | Fix the render scale (otherwise it adapts to keep the frame rate up). |
| `?panel`, `?help` | Open the panel or the help on load. |
| `?camera` | Start camera presence on load (for installations where permission is already granted). |
| `?wall=3x1&tile=0` | Show tile 0 (top left, row by row) of a 3×1 wall. Open one window per tile on the same machine; they sync automatically. |
| `?sync=name` | Link windows that show the same view (mirrors), without tiling. |

**A wall of screens.** On one computer driving three displays, open `?kiosk&wall=3x1&tile=0`, `…&tile=1` and `…&tile=2`, and drag one window full-screen onto each display. The longest-running window leads the clock; any window can change the composition. Rings and the autopilot ghost travel across screen borders. Sync uses `BroadcastChannel`, so nothing leaves the machine.

## How it works

The core technique is a careful dance between coordinate systems. Each pixel computes its radius and angle from the canvas centre. Angles wrap at 2π, which would leave a seam, so the angle is mapped onto a circle (cos θ, sin θ) before sampling the noise. The wrap becomes smooth circular motion through the noise field.

The noise is 3D simplex (smooth gradients, little directional bias). The polar reading and a cartesian reading are layered, and the radius is banded into rings whose indices are blended at their edges and pushed outward through time. The summed noise is folded into striations with `sin(n · 50)`, and the red, green and blue channels read it with small phase offsets, giving the chromatic fringes.

**Seamless looping.** The original animation drifts forever. Loop mode samples the field twice, at time *t* and *t − T*, and crossfades the two noise values over the period. Dividing by the crossfade's standard deviation, `√((1−w)² + w²)`, keeps the noise contrast constant, so the striation density does not pulse across the loop. Domain warping moves its phase around a circle so it loops with the field. A test render at the seam differs from its neighbour by less than one normal frame step.

**Presence** is a low-resolution feedback buffer (ping-pong framebuffers) that stores displacement and energy, diffuses and decays each frame, and receives a splat wherever a pointer moves. The field shader displaces its coordinates by that buffer and bends the striation phase by its energy.

**Colour** uses Inigo Quilez's cosine palettes, `a + b·cos(2π(c·t + d))`, indexed by the noise value and radius. Light and dark stripes take opposite phases of the palette. Grain is triangular-distributed per frame and doubles as dithering against banding.

**Sound** is synthesised with the Web Audio API: four oscillators on root, fifth, octave and twelfth with slow LFOs, a convolution reverb whose impulse response is generated noise, and FM bells. Visual parameters drive the sound: striations open the filter, chroma makes the bells less harmonic, warp widens the detune, rings set how many loop voices play, and invert switches to a minor scale.

**Plotter export** renders each striation channel at 1600 pixels in a special mode that writes the signed stripe value at 16-bit precision. The CPU traces its zero crossings with marching squares, joins the segments into polylines, simplifies them (Ramer–Douglas–Peucker) and writes an SVG in millimetres with Inkscape layers, ready for vpype, Inkscape or AxiDraw.

**Camera presence** computes Lucas–Kanade optical flow per 8×8 block on a tiny greyscale frame, so each moving person produces a splat with a real direction. While the camera sees motion, the autopilot ghost stays away.

Everything runs on WebGL 2 with no dependencies and no build step.

## Running locally

ES modules need to be served over HTTP:

```bash
git clone https://github.com/QC20/Emergent-Loops.git
cd Emergent-Loops
npm start            # or: python3 -m http.server 8000
```

Open `http://localhost:8000`. `npm test` runs the unit tests (Node 18+). `npm run check:flash` runs the photosensitivity check (needs Chrome; set `CHROME_PATH` if it is not found).

## Project structure

```text
index.html                 page shell, meta tags, fallback
manifest.webmanifest       installable full-screen web app
src/
  main.js                  wiring: clock, morphing, autopilot, capture, frame loop
  engine/
    gl.js                  WebGL 2 helpers (programs, typed uniforms, ping-pong targets)
    renderer.js            presence pass + field pass
    shaders/               GLSL as JS modules (field, presence, noise, vertex)
  state/
    params.js              schema, palettes, presets, seeded random, URL encoding
    store.js               target state, undo history, URL sync, kept moments
  interaction/
    input.js               pointer, wheel, tilt, autopilot ghost
    camera.js              webcam optical flow -> presence
    midi.js                Web MIDI control with learnable mapping
  sync/link.js             multi-window wall: shared clock, params and rings
  sound/sonifier.js        generative audio and microphone analysis
  capture/
    capture.js             PNG, thumbnails, loop recording
    plot.js                marching squares -> SVG for pen plotters
  ui/interface.js          panel, dock, help, shortcuts, toasts
  styles/main.css
media/                     showcase and fallback GIFs, icons, social preview
tests/                     unit tests (state, contours, MIDI, wall geometry, optical flow)
tools/flash-check.mjs      WCAG 2.3.1 flash check in headless Chrome (npm run check:flash)
docs/research.md           survey of related work and what was taken from it
```

## Accessibility and safety

- Pause is always one key or one tap away, and the system *reduced motion* setting starts the piece slower with the autopilot off.
- Tempo is capped and audio-driven pulses have a cooldown that keeps them under three per second. Holding a key does not repeat it, so seeds cannot be changed faster than their fade allows.
- `npm run check:flash` renders every preset at maximum tempo, plus rapid seed changes and sound rings, in headless Chrome and checks the frames against the WCAG 2.3.1 thresholds (no more than three general or red flashes per second over a quarter of a 10° visual field). A deliberate 5 Hz strobe runs as a control and must be caught. CI runs it on every push. All scenarios currently peak at three transitions per second or fewer, against a limit of six.
- The check covers flashes, not spatial patterns. This is still a high-contrast striped pattern in motion, which some people find uncomfortable regardless of flash rate. If you are sensitive to flicker or stripe patterns, lower the tempo, the striations or the tint.
- Nothing is sent anywhere. The microphone and camera are analysed locally and never recorded. Whenever a sensor is running, a small label in the top-left corner says so, even when the rest of the interface has faded. Kept moments and MIDI mappings live only in your browser's storage.

## Credits

Created by Jonas Kjeldmand Jensen, February 2026.

Simplex noise implementation by Ian McEwan and Stefan Gustavson. Cosine palettes and domain warping after Inigo Quilez. The looping sound voices follow the tape-loop idea of Brian Eno's *Music for Airports*. See [docs/research.md](docs/research.md) for the other work that shaped version 2.

## License

[MIT](LICENSE)
