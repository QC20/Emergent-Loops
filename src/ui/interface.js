import { SCHEMA, PALETTES, PRESETS, LOOP_OPTIONS, paletteSwatch } from '../state/params.js';

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'style') node.style.cssText = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) node.append(c.nodeType ? c : document.createTextNode(c));
  return node;
}

const fmt = (key, v) => {
  if (key === 'speed') return `${v.toFixed(2)}×`;
  if (key === 'cells' || key === 'stripes') return v.toFixed(1);
  return v.toFixed(2);
};

export const SHORTCUTS = [
  ['Space', 'Pause / play'],
  ['Scroll', 'Move through time'],
  ['Shift + scroll', 'Zoom'],
  ['Click', 'Strike a ring (with sound on)'],
  ['R', 'New composition'],
  ['M', 'Mutate'],
  ['Z', 'Undo'],
  ['1 – 9', 'Presets'],
  ['A', 'Sound on / off'],
  ['L', 'Listen through the microphone'],
  ['W', 'Camera presence (webcam motion)'],
  ['O', 'Loop on / off'],
  ['S', 'Save PNG'],
  ['Shift + S', 'Save PNG at 4×'],
  ['V', 'Record one seamless loop'],
  ['X', 'Export SVG for pen plotters'],
  ['K', 'Keep this moment'],
  ['C', 'Copy a link to this moment'],
  ['P', 'Controls panel'],
  ['F', 'Fullscreen'],
  ['H or ?', 'This help'],
];

export class Interface {
  constructor({ store, actions, flags }) {
    this.store = store;
    this.actions = actions;
    this.flags = flags;
    this.controls = new Map();
    this.root = document.getElementById('ui');
    this.panel = document.getElementById('panel');
    this.help = document.getElementById('help');
    this.toastEl = document.getElementById('toast');
    this.title = document.getElementById('title');
    this.recEl = document.getElementById('rec');
    this.dock = document.getElementById('dock');
    this.senseEl = document.getElementById('sense');

    this.buildPanel();
    this.buildHelp();
    this.bindDock();
    this.bindKeys();
    this.sync(store.p);
    store.on((p) => this.sync(p));

    if (flags.kiosk) document.documentElement.classList.add('kiosk');
    if (flags.embed) document.documentElement.classList.add('embed');

    this.idleTimer = 0;
    this.wake();
    ['pointermove', 'pointerdown', 'keydown'].forEach((t) => window.addEventListener(t, () => this.wake(), { passive: true }));

    if (!flags.kiosk && !flags.embed) this.showTitle();
  }

  // ---------------------------------------------------------------- panel

  slider(key) {
    const s = SCHEMA[key];
    const value = el('output', { class: 'value' });
    const input = el('input', {
      type: 'range', min: s.min, max: s.max, step: s.step, 'aria-label': s.label,
      oninput: () => this.actions.set({ [key]: Number(input.value) }, { source: 'ui', coalesce: true }),
    });
    input.addEventListener('dblclick', () => this.actions.set({ [key]: s.def }, { source: 'ui' }));
    this.controls.set(key, { sync: (v) => { if (document.activeElement !== input) input.value = v; value.textContent = fmt(key, v); } });
    return el('label', { class: 'row', title: 'Double-click to reset' }, el('span', { class: 'name' }, s.label), input, value);
  }

  toggle(label, { get, onclick, key, hidden }) {
    const btn = el('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': 'false', onclick }, el('span', { class: 'knob' }));
    const row = el('div', { class: 'row toggle', hidden }, el('span', { class: 'name' }, label), btn);
    const sync = () => btn.setAttribute('aria-checked', String(!!get()));
    if (key) this.controls.set(key, { sync });
    this.toggles = this.toggles || [];
    this.toggles.push(sync);
    return row;
  }

  section(title, ...children) {
    return el('section', { class: 'group' }, el('h3', {}, title), ...children);
  }

  buildPanel() {
    const a = this.actions;

    const seedInput = el('input', {
      type: 'number', min: 0, max: 99999, class: 'seed', 'aria-label': 'Seed',
      onchange: () => a.set({ seed: Number(seedInput.value) }, { source: 'seed' }),
    });
    this.controls.set('seed', { sync: (v) => { if (document.activeElement !== seedInput) seedInput.value = v; } });

    const loopSeg = el('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Loop length' },
      LOOP_OPTIONS.map((o) => el('button', {
        type: 'button', role: 'radio', 'data-v': o,
        onclick: () => a.set({ loop: o }, { source: 'ui' }),
      }, o ? `${o}s` : '∞')));
    this.controls.set('loop', { sync: (v) => loopSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.v) === v))) });

    const swatches = el('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Palette' },
      PALETTES.map((pal, i) => el('button', {
        type: 'button', role: 'radio', title: pal.name, 'aria-label': pal.name, 'data-i': i,
        class: i === 0 ? 'swatch mono' : 'swatch',
        style: i === 0 ? '' : `background:${paletteSwatch(i)}`,
        onclick: () => a.set(i === 0 ? { palette: 0, tint: 0 } : { palette: i, tint: Math.max(this.store.p.tint, 0.85) }, { source: 'ui' }),
      })));
    this.controls.set('palette', { sync: (v) => swatches.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.i) === v))) });

    const presets = el('div', { class: 'chips' },
      PRESETS.map((pr, i) => el('button', { type: 'button', class: 'chip', onclick: () => a.preset(i), title: `Key ${i + 1}` }, el('kbd', {}, String(i + 1)), pr.name)));

    this.keptGrid = el('div', { class: 'kept' });
    this.volume = el('input', {
      type: 'range', min: 0, max: 1, step: 0.01, value: 0.7, 'aria-label': 'Volume',
      oninput: () => a.setVolume(Number(this.volume.value)),
    });

    const hasTilt = 'DeviceOrientationEvent' in window && matchMedia('(pointer: coarse)').matches;
    const hasCamera = !!navigator.mediaDevices?.getUserMedia;
    this.syncLine = el('p', { class: 'small sync-line', hidden: true });

    const body = el('div', { class: 'panel-body' },
      el('div', { class: 'seed-row' },
        el('span', { class: 'name' }, 'Seed'), seedInput,
        el('button', { type: 'button', class: 'btn', onclick: () => a.reroll(), title: 'R' }, 'Reroll'),
        el('button', { type: 'button', class: 'btn', onclick: () => a.mutate(), title: 'M' }, 'Mutate'),
        el('button', { type: 'button', class: 'btn icon', onclick: () => a.undo(), title: 'Undo (Z)', 'aria-label': 'Undo' }, '↺')),
      this.section('Presets', presets),
      this.section('Form', ...['cells', 'stripes', 'chroma', 'warp', 'zoom'].map((k) => this.slider(k))),
      this.section('Time',
        this.slider('speed'),
        el('div', { class: 'row' }, el('span', { class: 'name' }, 'Loop'), loopSeg),
        this.toggle('Paused', { get: () => !a.isPlaying(), onclick: () => a.togglePlay() })),
      this.section('Colour',
        swatches,
        this.slider('tint'),
        this.toggle('Invert', { key: 'invert', get: () => this.store.p.invert > 0.5, onclick: () => a.set({ invert: this.store.p.invert > 0.5 ? 0 : 1 }, { source: 'ui' }) }),
        this.slider('grain'),
        this.slider('vignette')),
      this.section('Presence',
        this.slider('presence'),
        this.toggle('Autopilot', { key: 'autopilot', get: () => this.store.p.autopilot > 0.5, onclick: () => a.set({ autopilot: this.store.p.autopilot > 0.5 ? 0 : 1 }, { source: 'ui' }) }),
        this.toggle('Camera', { get: () => a.cameraOn(), onclick: () => a.toggleCamera(), hidden: !hasCamera }),
        this.toggle('Tilt', { get: () => a.tiltOn(), onclick: () => a.toggleTilt(), hidden: !hasTilt })),
      this.section('Sound',
        this.toggle('Sound', { get: () => a.soundOn(), onclick: () => a.toggleSound() }),
        el('label', { class: 'row' }, el('span', { class: 'name' }, 'Volume'), this.volume, el('span', { class: 'value' })),
        this.toggle('Listen (mic)', { get: () => a.listening(), onclick: () => a.toggleListen() })),
      this.section('Connect',
        this.toggle('MIDI', { get: () => a.midiOn(), onclick: () => a.toggleMidi(), hidden: !a.midiSupported() }),
        el('div', { class: 'buttons', hidden: !a.midiSupported() },
          el('button', { type: 'button', class: 'btn', onclick: () => a.midiLearn(), title: 'Move a slider, then a MIDI control' }, 'MIDI learn'),
          el('button', { type: 'button', class: 'btn', onclick: () => a.midiReset() }, 'Reset mapping')),
        this.syncLine,
        el('p', { class: 'small' }, 'Tile several windows into one field: open ', el('code', {}, '?wall=3x1&tile=0'), ', ', el('code', {}, '…&tile=1'), ' and ', el('code', {}, '…&tile=2'), ' side by side.')),
      this.section('Capture',
        el('div', { class: 'buttons' },
          el('button', { type: 'button', class: 'btn', onclick: () => a.savePNG(1), title: 'S' }, 'PNG'),
          el('button', { type: 'button', class: 'btn', onclick: () => a.savePNG(4), title: 'Shift+S' }, 'PNG 4×'),
          el('button', { type: 'button', class: 'btn', onclick: () => a.record(), title: 'V', hidden: !a.canRecord() }, 'Record loop'),
          el('button', { type: 'button', class: 'btn', onclick: () => a.savePlot(), title: 'X' }, 'SVG plot'),
          el('button', { type: 'button', class: 'btn', onclick: () => a.share(), title: 'C' }, 'Share link'),
          el('button', { type: 'button', class: 'btn', onclick: () => a.keep(), title: 'K' }, 'Keep ★'))),
      this.section('Kept moments', this.keptGrid),
    );

    this.panel.append(
      el('header', { class: 'panel-head' },
        el('h2', {}, 'Emergent Loops'),
        el('button', { type: 'button', class: 'btn icon', 'aria-label': 'Close controls', onclick: () => this.togglePanel(false) }, '×')),
      body);
    this.renderKept();
  }

  renderKept() {
    const list = this.store.kept();
    this.keptGrid.replaceChildren(...(list.length
      ? list.map((k) => el('div', { class: 'kept-item' },
          el('button', { type: 'button', class: 'kept-thumb', title: 'Restore', onclick: () => this.actions.restore(k.hash) },
            el('img', { src: k.thumb, alt: 'Kept moment', loading: 'lazy' })),
          el('button', { type: 'button', class: 'kept-x', 'aria-label': 'Forget', onclick: () => { this.store.forget(k.hash); this.renderKept(); } }, '×')))
      : [el('p', { class: 'empty' }, 'Press K to keep a moment. Kept moments stay in this browser.')]));
  }

  sync(p) {
    for (const [key, c] of this.controls) if (key in p) c.sync(p[key]);
    this.syncToggles();
  }

  syncToggles() {
    (this.toggles || []).forEach((fn) => fn());
    this.syncSensors();
    this.dock?.querySelector('[data-act="sound"]')?.setAttribute('aria-pressed', String(this.actions.soundOn()));
    this.dock?.querySelector('[data-act="play"]')?.setAttribute('aria-pressed', String(!this.actions.isPlaying()));
  }

  togglePanel(force) {
    const open = force ?? !this.panel.classList.contains('open');
    this.panel.classList.toggle('open', open);
    this.panel.setAttribute('aria-hidden', String(!open));
    this.panel.inert = !open;
    clearInterval(this.syncTimer);
    if (open) {
      this.renderKept();
      this.renderSync();
      this.syncTimer = setInterval(() => this.renderSync(), 1000);
    }
  }

  renderSync() {
    const info = this.actions.syncInfo();
    this.syncLine.hidden = !info;
    if (info) this.syncLine.textContent = info;
  }

  // Active sensors stay listed on screen while they run, even when the rest
  // of the interface has faded: people should always know what is sensing them.
  syncSensors() {
    if (!this.senseEl) return;
    const a = this.actions;
    const list = [a.listening() && 'microphone', a.cameraOn() && 'camera', a.midiOn() && 'MIDI'].filter(Boolean);
    this.senseEl.hidden = !list.length;
    this.senseEl.textContent = list.length ? `● ${list.join(' · ')}` : '';
  }

  // ----------------------------------------------------------------- help

  buildHelp() {
    const list = el('dl', { class: 'keys' }, SHORTCUTS.flatMap(([k, d]) => [el('dt', {}, el('kbd', {}, k)), el('dd', {}, d)]));
    this.help.append(
      el('div', { class: 'help-card' },
        el('h2', {}, 'Emergent Loops'),
        el('p', { class: 'lede' }, 'A field of simplex noise read through polar and cartesian space at once. Move through it and it bends around you. Leave it alone and it carries on by itself.'),
        list,
        el('p', { class: 'small' }, 'Every change is saved in the address bar, so a link always reopens the same moment.'),
        el('button', { type: 'button', class: 'btn', onclick: () => this.toggleHelp(false) }, 'Close')));
    this.help.addEventListener('click', (e) => { if (e.target === this.help) this.toggleHelp(false); });
  }

  toggleHelp(force) {
    const open = force ?? this.help.hidden;
    this.help.hidden = !open;
    if (open) this.help.querySelector('button')?.focus();
  }

  // ----------------------------------------------------------------- dock

  bindDock() {
    this.dock.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      if (act === 'panel') this.togglePanel();
      if (act === 'sound') this.actions.toggleSound();
      if (act === 'play') this.actions.togglePlay();
      if (act === 'fullscreen') this.actions.fullscreen();
      if (act === 'help') this.toggleHelp();
    });
  }

  wake() {
    this.root.classList.remove('idle');
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (!this.panel.matches(':hover') && !this.panel.contains(document.activeElement)) this.root.classList.add('idle');
    }, 3200);
  }

  showTitle() {
    this.title.hidden = false;
    requestAnimationFrame(() => this.title.classList.add('show'));
    const hide = () => {
      this.title.classList.remove('show');
      setTimeout(() => { this.title.hidden = true; }, 1600);
      window.removeEventListener('pointerdown', hide);
      window.removeEventListener('keydown', hide);
    };
    setTimeout(hide, 6500);
    window.addEventListener('pointerdown', hide);
    window.addEventListener('keydown', hide);
    this.title.querySelector('[data-act="sound"]')?.addEventListener('click', (e) => { e.stopPropagation(); this.actions.toggleSound(); hide(); });
  }

  toast(message) {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.remove('show'), 2200);
  }

  setRecording(progress) {
    if (progress == null) {
      this.recEl.hidden = true;
      return;
    }
    this.recEl.hidden = false;
    this.recEl.style.setProperty('--p', progress.toFixed(3));
  }

  // ----------------------------------------------------------------- keys

  bindKeys() {
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Holding a key must not fire it repeatedly (rapid seed changes flash).
      if (e.repeat && !e.key.startsWith('Arrow')) return;
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const a = this.actions;
      const k = e.key;
      if (k === 'Escape') { this.toggleHelp(false); this.togglePanel(false); return; }
      if (k === ' ' && tag !== 'BUTTON') { e.preventDefault(); a.togglePlay(); return; }
      if (/^[1-9]$/.test(k)) { a.preset(Number(k) - 1); return; }
      switch (k.toLowerCase()) {
        case 'r': a.reroll(); break;
        case 'm': a.mutate(); break;
        case 'z': a.undo(); break;
        case 'a': a.toggleSound(); break;
        case 'l': a.toggleListen(); break;
        case 'w': a.toggleCamera(); break;
        case 'x': a.savePlot(); break;
        case 'o': a.set({ loop: this.store.p.loop ? 0 : 20 }, { source: 'ui' }); break;
        case 's': a.savePNG(e.shiftKey ? 4 : 1); break;
        case 'v': a.record(); break;
        case 'k': a.keep(); break;
        case 'c': a.share(); break;
        case 'p': this.togglePanel(); break;
        case 'f': a.fullscreen(); break;
        case 'h': case '?': this.toggleHelp(); break;
        case 'arrowright': a.scrub(0.02); break;
        case 'arrowleft': a.scrub(-0.02); break;
        default: return;
      }
    });
  }
}
