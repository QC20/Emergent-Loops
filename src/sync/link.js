// Multi-window sync for installations: several browser windows (on one
// machine, across several displays) share a clock, the composition and
// rings, so together they show one continuous field.
//
//   index.html?kiosk&wall=3x1&tile=0   index.html?kiosk&wall=3x1&tile=1   ...
//
// The longest-running window leads the clock; any window can change the
// composition. Uses BroadcastChannel, so nothing leaves the machine.

const BEAT_MS = 200;
const PEER_TIMEOUT = 2500;

// "3x2" + tile index (row-major from the top left) -> grid placement with
// rows counted from the bottom, as the shader expects.
export function parseWall(spec, tile) {
  const m = /^(\d{1,2})x(\d{1,2})$/i.exec(spec || '');
  if (!m) return { cols: 1, rows: 1, col: 0, row: 0, index: 0 };
  const cols = Math.max(1, Number(m[1]));
  const rows = Math.max(1, Number(m[2]));
  const index = Math.min(cols * rows - 1, Math.max(0, Math.floor(Number(tile) || 0)));
  const col = index % cols;
  const rowFromTop = Math.floor(index / cols);
  return { cols, rows, col, row: rows - 1 - rowFromTop, index };
}

// Shortest signed difference between two times on a loop of length L.
export function loopDiff(a, b, L) {
  const d = a - b;
  if (!(L > 0)) return d;
  return ((((d + L / 2) % L) + L) % L) - L / 2;
}

export class Link {
  constructor(name, handlers) {
    this.handlers = handlers;
    this.id = Math.random().toString(36).slice(2);
    this.born = Date.now() + Math.random();
    this.peers = new Map();
    this.lastBeat = 0;
    this.channel = new BroadcastChannel(`emergent-loops:${name || 'default'}`);
    this.channel.onmessage = (e) => this.receive(e.data);
    this.post({ type: 'hello' });
    window.addEventListener('pagehide', () => this.post({ type: 'bye' }));
  }

  post(msg) {
    this.channel.postMessage({ ...msg, id: this.id, born: this.born });
  }

  get peerCount() {
    this.prune();
    return this.peers.size;
  }

  prune() {
    const now = performance.now();
    for (const [id, p] of this.peers) if (now - p.seen > PEER_TIMEOUT) this.peers.delete(id);
  }

  get isLeader() {
    this.prune();
    for (const p of this.peers.values()) if (p.born < this.born) return false;
    return true;
  }

  receive(msg) {
    if (!msg || msg.id === this.id) return;
    if (msg.type === 'bye') {
      this.peers.delete(msg.id);
      return;
    }
    this.peers.set(msg.id, { born: msg.born, seen: performance.now() });
    const h = this.handlers;
    if (msg.type === 'hello' && this.isLeader) h.onHello?.();
    if (msg.type === 'beat' && msg.leader) h.onClock?.(msg);
    if (msg.type === 'params') h.onParams?.(msg.hash);
    if (msg.type === 'ring') h.onRing?.(msg);
    if (msg.type === 'time') h.onTime?.(msg);
  }

  // Called every frame; sends a heartbeat a few times a second.
  beat(clock) {
    const now = performance.now();
    if (now - this.lastBeat < BEAT_MS) return;
    this.lastBeat = now;
    this.post({ type: 'beat', leader: this.isLeader, t: clock.t, playing: clock.playing });
  }

  params(hash) { this.post({ type: 'params', hash }); }
  ring(x, y, strength) { this.post({ type: 'ring', x, y, strength }); }
  time(t, playing) { this.post({ type: 'time', t, playing }); }
}
