import { sanitize, toHash, fromHash, defaults } from './params.js';

const KEPT_KEY = 'emergent-loops:kept';
const MAX_KEPT = 24;
const MAX_HISTORY = 60;

// Holds the target parameters, an undo history, the URL hash and the
// "kept moments" gallery.
export class Store {
  constructor(initial) {
    this.p = { ...defaults(), ...initial };
    this.history = [];
    this.lastPush = 0;
    this.listeners = new Set();
    this.hashTimer = 0;
    this.ignoreHash = false;
    window.addEventListener('hashchange', () => {
      if (this.ignoreHash) return;
      this.set({ ...defaults(), ...fromHash(location.hash) }, { source: 'hash' });
    });
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  // options.source: 'ui' (fast morph), 'preset' / 'reroll' / 'drift' (slow morph)...
  set(patch, { source = 'code', record = true, coalesce = false } = {}) {
    const clean = sanitize(patch);
    const changed = Object.keys(clean).filter((k) => clean[k] !== this.p[k]);
    if (!changed.length) return;
    const now = performance.now();
    if (record && !(coalesce && now - this.lastPush < 900)) {
      this.history.push({ ...this.p });
      if (this.history.length > MAX_HISTORY) this.history.shift();
    }
    if (record) this.lastPush = now;
    Object.assign(this.p, clean);
    this.emit({ source, changed });
  }

  undo() {
    const prev = this.history.pop();
    if (!prev) return false;
    const changed = Object.keys(prev).filter((k) => prev[k] !== this.p[k]);
    this.p = prev;
    this.emit({ source: 'undo', changed });
    return true;
  }

  emit(evt) {
    for (const fn of this.listeners) fn(this.p, evt);
    clearTimeout(this.hashTimer);
    this.hashTimer = setTimeout(() => this.writeHash(), 350);
  }

  writeHash() {
    const hash = toHash(this.p);
    const url = `${location.pathname}${location.search}${hash ? `#${hash}` : ''}`;
    this.ignoreHash = true;
    history.replaceState(null, '', url);
    this.ignoreHash = false;
  }

  shareURL(time = null) {
    let hash = toHash(this.p);
    if (time != null) hash += `${hash ? '&' : ''}t=${time.toFixed(4)}`;
    return `${location.origin}${location.pathname}${hash ? `#${hash}` : ''}`;
  }

  // --- kept moments (local to this browser) -------------------------------

  kept() {
    try {
      const list = JSON.parse(localStorage.getItem(KEPT_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  keep(thumb) {
    const entry = { hash: toHash(this.p), thumb, at: Date.now() };
    const list = [entry, ...this.kept().filter((k) => k.hash !== entry.hash)].slice(0, MAX_KEPT);
    try {
      localStorage.setItem(KEPT_KEY, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  }

  forget(hash) {
    try {
      localStorage.setItem(KEPT_KEY, JSON.stringify(this.kept().filter((k) => k.hash !== hash)));
    } catch { /* storage unavailable */ }
  }
}
