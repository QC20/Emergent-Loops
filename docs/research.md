# Related work and what version 2 takes from it

This is the survey behind the version 2 redesign: which projects and techniques were looked at, what each one does well, and where that idea now lives in the code. The last section lists ideas that were judged worthwhile but left for later.

## Survey

| Source | What makes it work | Taken into Emergent Loops | Where |
| --- | --- | --- | --- |
| **teamLab** (Borderless, Planets, Continuity) | The visitor is part of the work's structure, not outside it. Works respond to presence and never return to an earlier state. | Presence field: the grain bends where you move and slowly heals. Mouse hover counts, so the piece notices you before you click. | `engine/shaders/presence.frag.js`, `interaction/input.js` |
| **Refik Anadol** (DATALAND, Living Architecture) | "Can artworks feel us back?" Environmental data feeds the piece so each visit differs. | Microphone listening: the room's level breathes the warp and zoom, and low-frequency hits send rings. | `sound/sonifier.js` (`listen`, `analyse`) |
| **Brian Eno and Peter Chilvers, Bloom** (2008) | Tapping makes tones over a drone. Left alone, it composes by itself. Reviewers' main complaint after years: no way to save. | Tap to strike a note and a ring. Autopilot ghost and drift when idle. Saving is solved through links, PNG, video and kept moments. | `sound/sonifier.js`, `main.js` (`autopilot`) |
| **Brian Eno, Music for Airports** | Tape loops of different, incommensurate lengths drift in and out of phase, so the music never quite repeats. That is literally an emergent loop. | Six loop voices with seeded, incommensurate periods. Each note sends a ring through the image. | `sound/sonifier.js` (`configure`, `schedule`) |
| **Electric Sheep** (Scott Draves) | Viewers vote, votes drive a genetic algorithm, and the system acts as "an amplifier of human creativity". | Reroll, mutate and undo as a personal evolution loop. Idle drift is slow mutation. Collective voting is future work (needs a server). | `state/params.js` (`reroll`, `mutate`) |
| **fxhash and Art Blocks** conventions | A hash seeds a deterministic piece; high-resolution export through a URL parameter or key; save with a key press. | Seeded composition, the whole state in the URL hash, `t=` pins an exact frame, `S` and `Shift+S` export PNG at screen and 4× resolution. | `state/params.js`, `state/store.js`, `main.js` (`snapshot`) |
| **Bees & Bombs and noise-loop tutorials** (Coding Train, bleuje) | Perfect loops come from periodic time, for example sampling noise on a circle. | Loop mode, implemented as a variance-preserving crossfade of the field with itself one period earlier, which keeps the original look intact. Warp phase moves on a circle. | `engine/shaders/field.frag.js` |
| **Inigo Quilez** (palettes, domain warping) | `a + b·cos(2π(c·t + d))` gives smooth, controllable palettes from four vectors. Warping the domain with noise gives fluid structure. | Nine cosine palettes that morph into each other, plus a warp control. | `state/params.js` (`PALETTES`), field shader |
| **Shadertoy feedback buffers** | Ping-pong render targets give trails, smears and ripples. Float buffers avoid banding. | Presence buffer in RGBA16F with an RGBA8 fallback. | `engine/gl.js` (`PingPong`) |
| **canvas-record, CCapture, MediaRecorder** | Record a canvas directly. Drive time from a frame or loop counter so the end matches the start. | `V` records exactly one loop to MP4 where supported, WebM otherwise. | `capture/capture.js` |
| **Tweakpane and lil-gui** | Compact panels, presets, JSON export. | A custom panel in the same spirit, styled to the piece, with presets, double-click reset and a gallery of kept moments. No dependency. | `ui/interface.js` |
| **Film grain and blue-noise dithering** (Playdead's INSIDE talk, GPUOpen) | Temporal, triangular-distributed grain hides banding and adds material. | Grain control plus an always-on 1/255 dither. | field shader |
| **Exhibition practice** | Wall label (title, artist, year, medium), dimmed room, no visible UI. | Title card styled as a wall label, interface fades when idle, `?kiosk` mode for installations. | `index.html`, `styles/main.css` |
| **web.dev, WCAG 2.2.2 and 2.3.1** | Motion needs a pause; flashes above three per second are dangerous; respect *reduced motion*. | Pause on Space and the dock, slower start under reduced motion, capped tempo, 450 ms cooldown on audio pulses. | `main.js`, `sound/sonifier.js` |
| **Mobile sensors** (DeviceOrientation, iOS permission) | Tilt as an input needs a user-gesture permission on iOS and HTTPS. | Tilt toggle on phones moves the polar centre. | `interaction/input.js` |
| **Myron Krueger, Videoplace** (from the 1970s) and **Golan Levin**, *Computer Vision for Artists and Designers* | Bodies seen by a camera act on the image directly, no gloves or touch. Simple motion analysis (frame differencing, tracking) is enough for strong work. | Camera presence: Lucas–Kanade optical flow on a 64×48 greyscale frame turns moving people into directed presence splats. Motion holds off the autopilot ghost. Chosen over MediaPipe hand tracking to stay dependency-free and to keep the image coarse enough to be private. | `interaction/camera.js` |
| **Pen-plotter practice** (vpype, AxiDraw, Inkscape layers) | Plotters want polylines, not pixels; one SVG layer per pen; sizes in real units. | `X` traces the exact stripe edges (marching squares on a 16-bit readback), simplifies them and writes a millimetre-sized SVG, with three pen layers when chroma is strong. | `capture/plot.js`, `engine/renderer.js` (`readChannel`) |
| **TouchDesigner and cables.gl performance setups** | Hardware controllers mapped to parameters, with MIDI learn so any controller works. | Web MIDI: default CC bank, learnable mapping kept in the browser, keys strike rings and notes, pitch wheel scrubs time, program change picks presets. | `interaction/midi.js` |
| **Multi-display installations** (teamLab rooms, video walls) | One continuous image across screens; everything that moves crosses the borders. | `?wall=CxR&tile=i` renders one tile of a shared coordinate space. Windows elect the oldest as clock leader over `BroadcastChannel`, share the composition and rings, and the ghost wanders across tiles. Verified seamless: two tiles stitched against one wide render differ by at most 2/255 (dither). | `sync/link.js`, field shader (`u_wall`) |

## Sources

- teamLab, Borderless and continuity: [designboom interview](https://www.designboom.com/art/teamlab-borderless-continuity-evolving-worlds-perception-interview/), [Flow Reaches Far](https://www.teamlab.art/ew/flow-reachesfar-asm/), [Aesthetica](https://aestheticamagazine.com/?p=601503)
- Refik Anadol: [NPR on DATALAND](https://www.npr.org/2026/07/29/nx-s1-5894941/ai-art-dataland-refik-anadol), [Living Architecture](https://refikanadol.com/event/living-architecture-casa-batllo)
- Bloom: [Wikipedia](https://en.wikipedia.org/wiki/Bloom_(software)), [App Store](https://apps.apple.com/us/app/-/id292792586)
- Electric Sheep: [SIGGRAPH archive](https://history.siggraph.org/learning/the-electric-sheep-distributed-screen-saver/), [Draves 2005](https://www.springerprofessional.de/en/the-electric-sheep-screen-saver-a-case-study-in-aesthetic-evolut/2663728), [Wikipedia](https://en.wikipedia.org/wiki/Electric_Sheep)
- fxhash practice: [Handling user input and resolution exports](https://fxhash.notion.site/Handling-User-Input-and-Resolution-Exports-1d10f755557f4b929a7ec05e602bc6b5), [Gorilla Sun on fxhash params](https://www.gorillasun.de/blog/enter-fxhash-params)
- Looping noise: [bleuje tutorial](https://bleuje.github.io/tutorial3/), [Coding Train: GIF loops](https://thecodingtrain.com/challenges/135-making-a-gif-loop-in-processing), [Simon Alexander-Adams: looping noise](https://simon-alexander-adams.squarespace.com/tutorials/looping-noise-part-1)
- Inigo Quilez: [domain warping](https://iquilezles.org/articles/warp), [glsl-cos-palette](https://unpkg.com/glsl-cos-palette@1.0.0/README.md)
- Feedback buffers: [Feedback paint trails](https://gamedev.net/shaderlab/44-feedback-paint-trails/), [shader-web-background](https://github.com/xemantic/shader-web-background)
- Capture: [canvas-record](https://www.github.com/dmnsgn/canvas-record), [MDN MediaRecorder](https://developer.mozilla.org/docs/Web/API/MediaRecorder_API), [Chrome captureStream](https://developer.chrome.com/blog/capture-stream?hl=en), [CCapture.js](https://fr.github.com/spite/ccapture.js)
- Panels: [Tweakpane](https://github.com/cocopon/tweakpane), [lil-gui discussion](https://discourse.threejs.org/t/lib-why-changed-dat-gui-to-lil-gui/62124)
- Grain and dithering: [Meta dithering snippets](https://developers.meta.com/horizon/blog/tech-note-shader-snippets-for-efficient-2d-dithering/), [GPUOpen](https://gpuopen.com/?p=2565)
- Generative sound: [MDN Web Audio advanced techniques](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Advanced_techniques), [Procedural Drones No. 1](https://innocuous-symmetry.github.io/procedural-drones-01)
- Accessibility: [web.dev on motion](https://web.dev/learn/accessibility/motion), [Primer motion guidance](https://primer.style/accessibility/design-guidance/motion-and-animation)
- Sensors: [MDN requestPermission](https://developer.mozilla.org/en-US/docs/Web/API/DeviceOrientationEvent/requestPermission_static)
- Camera as input: [Videoplace](https://en.wikipedia.org/wiki/Videoplace), [Myron Krueger at SIGGRAPH](https://history.siggraph.org/?p=7253), [Golan Levin, Computer Vision for Artists and Designers](https://flong.com/archive/texts/essays/essay_cvad/index.html)
- Hand tracking (future work): [MediaPipe Hand Landmarker for Web](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker/web_js)
- Plotting: [vpype fundamentals (layers and pens)](https://vpype.readthedocs.io/en/latest/fundamentals.html), [vpype cookbook](https://vpype.readthedocs.io/en/latest/cookbook.html)
- MIDI mapping: [TouchDesigner MIDI Mapper](https://derivative.ca/UserGuide/MIDI_Mapper_Dialog), [TDMap MIDI learn tool](https://derivative.ca/community-post/asset/tdmap-smoothest-midi-mapping-workflow-tool-any-controller/74906)
- Window sync: [MDN Broadcast Channel API](https://developer.mozilla.org/docs/Web/API/Broadcast_Channel_API)
- Audio-reactive community work: [Three.js forum: ten audio-reactive styles](https://discourse.threejs.org/t/music-visualizer-ten-audio-reactive-styles-with-canvas-2d-and-three-js/97225), [FICTOSYNTH](https://discuss.ai.google.dev/t/showcase-fictosynth-zero-dependency-webgl2-web-audio-world-law-art-lab-co-designed-with-gemini-notebooklm/205866)

## Future work

Done since the first version of this list: camera presence (optical flow instead of MediaPipe), plotter SVG export, multi-screen walls on one machine, MIDI control, and an automated flash check in CI (`tools/flash-check.mjs`, after the WCAG 2.3.1 definitions that PEAT also implements). Still open:

1. **Collective evolution.** Electric Sheep-style voting on shared moments, with a small backend storing hashes and votes, breeding the favourites.
2. **Body tracking.** MediaPipe pose or hand landmarks as an optional, lazily loaded layer on top of the optical flow, for gestures (open hand = pause, pinch = zoom).
3. **Walls across machines.** `BroadcastChannel` only reaches windows on one computer. A small WebSocket relay would carry the same messages between machines.
4. **OSC.** Browsers cannot speak UDP, so OSC needs a bridge (OSC to WebSocket). The same relay as above could carry it.
5. **Pattern-sensitivity check.** The flash check does not judge spatial patterns (stripe count, contrast, motion), which matter for this piece. A check after the Harding/ITU-R BT.1702 pattern guidance would complement it.
6. **WebGPU path.** Not needed for performance today, but compute shaders would allow a proper fluid simulation for presence.
