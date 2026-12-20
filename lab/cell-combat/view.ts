/** LAB ONLY. Draws a finished log. It never decides anything: every position, blow and fall comes from the log. */
import { CFG, TYPES, V1, withHorse, type Horse, type Side, type UnitType } from './config.ts';
import { CENTRE, FORMATIONS, parse } from './formations.ts';
import { cellX, cellY, mirror, simulate, type Cell, type Ev, type Fighter, type Log } from './sim.ts';

import { chargeProgress, edgeProgress, hexBoot, impactWeight, smoothStep } from './motion.ts';

declare const RIG: {
  img: string;
  frames: Record<string, { frame: { x: number; y: number } }>;
  meta: { legs: Record<string, [number, number]> };
};
interface Clip { frames: string[]; fps: number; contactFrame?: number }
declare const ART: Record<UnitType, { img: string; frames: Record<string, { x: number; y: number }>; clips: Record<string, Clip> }>;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('c');
const g = cv.getContext('2d')!;
const COL = { attacker: '#17b3a3', defender: '#e5483a' } as const;
const DARK = { attacker: '#0b5f57', defender: '#7c1f18' } as const;
const ar = (n: number) => String(Math.round(n)).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]!);

// ------------------------------------------------------------------ art
const sheets: Record<string, HTMLCanvasElement> = {};
async function loadArt() {
  for (const t of [...TYPES, 'rig'] as const) {
    const im = new Image();
    im.src = t === 'rig' ? RIG.img : ART[t].img;
    await im.decode();
    for (const side of ['attacker', 'defender'] as const) {
      const c = document.createElement('canvas');
      c.width = im.width;
      c.height = im.height;
      const x = c.getContext('2d', { willReadFrequently: true })!;
      x.drawImage(im, 0, 0);
      if (side === 'defender') {
        // the game's own team rule (characterArt.ts): teal pixels turn red
        const d = x.getImageData(0, 0, c.width, c.height);
        const p = d.data;
        for (let i = 0; i < p.length; i += 4) {
          const r = p[i]!, gr = p[i + 1]!, b = p[i + 2]!;
          if (p[i + 3]! > 0 && gr - r > 11 && b - r > 10 && Math.abs(gr - b) < 45) {
            p[i] = Math.min(255, gr * 1.32);
            p[i + 1] = gr * 0.36;
            p[i + 2] = gr * 0.26;
          }
        }
        x.putImageData(d, 0, 0);
      }
      sheets[t + side] = c;
      const w = document.createElement('canvas'); // white copy for the hit flash
      w.width = c.width;
      w.height = c.height;
      const y = w.getContext('2d')!;
      y.drawImage(c, 0, 0);
      y.globalCompositeOperation = 'source-in';
      y.fillStyle = '#fff';
      y.fillRect(0, 0, w.width, w.height);
      sheets[t + side + 'w'] = w;
      const n = document.createElement('canvas'); // dark copy: everyone outside the big moment steps back
      n.width = c.width;
      n.height = c.height;
      const z = n.getContext('2d')!;
      z.drawImage(c, 0, 0);
      z.globalCompositeOperation = 'source-in';
      z.fillStyle = '#1b2410';
      z.fillRect(0, 0, n.width, n.height);
      sheets[t + side + 'd'] = n;
    }
  }
}
const clipOf = (t: UnitType, name: string): Clip => ART[t].clips[name] ?? ART[t].clips[name.split('_')[0] + '_idle']!;

// ------------------------------------------------------------------ geometry
let W = 390, H = 700, sx = 50, sy = 48, ox = 0, oy = 0, size = 88;
const PX = (x: number) => ox + (x + 0.5) * sx;
const PY = (y: number) => oy + (y / 0.866) * sy;
function layout() {
  const dpr = Math.min(3, devicePixelRatio || 1);
  const r = cv.getBoundingClientRect();
  W = r.width;
  H = r.height;
  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  sx = Math.min(W / 8.05, 64);
  sy = Math.min(sx * 1.12, (H - 78) / 9.5);
  ox = (W - sx * 7.5) / 2;
  oy = (H - sy * 9) / 2 + 20;
  size = Math.min(sx * 1.49, sy * 1.65);
}
const cellAt = (x: number, y: number): Cell => {
  let best: Cell = { c: 0, r: 6 }, bd = Infinity;
  for (let r = 6; r < 10; r++) for (let c = 0; c < 7; c++) {
    const d = Math.hypot(PX(cellX({ c, r })) - x, PY(cellY({ c, r })) - 10 - y);
    if (d < bd) { bd = d; best = { c, r }; }
  }
  return best;
};

// ------------------------------------------------------------------ sound (tiny synth, off until a tap)
let ac: AudioContext | null = null, muted = false;
function snd(kind: string) {
  const A = ac;
  if (!A || muted) return;
  const t = A.currentTime;
  const tone = (type: OscillatorType, f0: number, f1: number, d: number, v: number, at = 0) => {
    const o = A.createOscillator(), a = A.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t + at);
    o.frequency.exponentialRampToValueAtTime(f1, t + at + d);
    a.gain.setValueAtTime(v, t + at);
    a.gain.exponentialRampToValueAtTime(0.001, t + at + d);
    o.connect(a).connect(A.destination);
    o.start(t + at);
    o.stop(t + at + d);
  };
  const noise = (f: number, d: number, v: number, type: BiquadFilterType = 'bandpass') => {
    const n = A.sampleRate * d, b = A.createBuffer(1, n, A.sampleRate), p = b.getChannelData(0);
    for (let i = 0; i < n; i++) p[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = A.createBufferSource(), q = A.createBiquadFilter(), a = A.createGain();
    s.buffer = b;
    q.type = type;
    q.frequency.value = f;
    a.gain.value = v;
    s.connect(q).connect(a).connect(A.destination);
    s.start();
  };
  if (kind === 'hit') noise(900, 0.07, 0.16);
  else if (kind === 'shield') { noise(2600, 0.05, 0.12); tone('triangle', 740, 520, 0.09, 0.05); }
  else if (kind === 'arrow') noise(3800, 0.06, 0.06, 'highpass');
  else if (kind === 'leap') { noise(300, 0.35, 0.3, 'lowpass'); tone('sawtooth', 180, 420, 0.3, 0.05); }
  else if (kind === 'boom') { tone('sine', 150, 40, 0.3, 0.45); noise(700, 0.18, 0.3); }
  else if (kind === 'stop') { tone('sine', 190, 45, 0.35, 0.5); tone('triangle', 1250, 830, 0.28, 0.12); noise(2200, 0.1, 0.25); }
  else if (kind === 'taunt') { tone('square', 220, 330, 0.16, 0.06); tone('square', 330, 440, 0.2, 0.06, 0.13); }
  else if (kind === 'sweep') { noise(520, 0.16, 0.28); tone('sawtooth', 160, 80, 0.22, 0.09); }
  else if (kind === 'fire') { noise(1100, 0.22, 0.18); tone('sine', 240, 90, 0.2, 0.12); }
  else if (kind === 'heal') { tone('triangle', 520, 780, 0.18, 0.08); tone('triangle', 780, 1040, 0.22, 0.06, 0.09); }
  else if (kind === 'death') tone('sine', 220, 70, 0.22, 0.18);
  else if (kind === 'win') [392, 494, 587, 784].forEach((f, i) => tone('triangle', f, f, 0.3, 0.12, i * 0.12));
  else if (kind === 'lose') [392, 349, 294].forEach((f, i) => tone('triangle', f, f * 0.98, 0.35, 0.1, i * 0.17));
}

// ------------------------------------------------------------------ log -> tracks
type Of<K extends Ev['k']> = Extract<Ev, { k: K }>;
interface Span { t: number; end: number }
interface Act extends Span { clip: string; contact?: number; dx: number; dy: number; lunge?: boolean }
interface Track { stops: number[]; moves: (Of<'move'> | Of<'leap'> | Of<'charge'> | Of<'push'>)[]; acts: Act[]; hits: Of<'hit'>[]; heals: Of<'heal'>[]; stuns: Span[]; taunted: Span[]; guard: Span[]; shred: Span[]; shield: Span[]; burn: Span[]; charge: { t: number; v: number }[]; death: number }
/** Charge, shove and spear stop: the rest of the field goes quiet while one of them plays. */
interface Moment extends Span { ids: number[]; pri: number }
let log: Log;
let tracks: Track[] = [];
let moments: Moment[] = [];
let arrows: { t: number; ms: number; s: number; target: number; hit: boolean; kind: 'arrow' | 'flask' }[] = [];

const on = (l: Span[], t: number) => l.some((s) => t >= s.t && t < s.end);
const cellOf = (id: number, t: number): Cell => {
  let at: Cell = log.units[id]!;
  for (const m of tracks[id]!.moves) { if (m.t > t) break; at = m.to; }
  return at;
};
function build(l: Log) {
  log = l;
  tracks = l.units.map((u) => ({ stops: [], moves: [], acts: [], hits: [], heals: [], stuns: [], taunted: [], guard: [], shred: [], shield: [], burn: [], charge: u.energy === undefined ? [] : [{ t: 0, v: u.energy }], death: Infinity }));
  arrows = [];
  moments = [];
  const missed = new Set(l.events.flatMap((e) => (e.k === 'miss' ? [`${e.s}@${e.t}`] : [])));
  for (const e of l.events) {
    if (e.k === 'move' || e.k === 'leap' || e.k === 'charge' || e.k === 'push') tracks[e.s]!.moves.push(e);
    if (e.k === 'hit') {
      tracks[e.target]!.hits.push(e);
      if (e.hit === 'burn') tracks[e.target]!.burn.push({ t: e.t, end: e.t + CFG.shoela.burnTickMs + 100 });
      if (e.es !== undefined) { tracks[e.s]!.charge.push({ t: e.t, v: e.es }); tracks[e.target]!.charge.push({ t: e.t, v: e.et! }); }
    }
    if (e.k === 'heal') {
      tracks[e.target]!.heals.push(e);
      if (e.es !== undefined) tracks[e.s]!.charge.push({ t: e.t, v: e.es });
    }
    if (e.k === 'taunt' || e.k === 'aim' || e.k === 'rear' || e.k === 'antidote' || (e.k === 'windup' && (e.hit === 'brace' || e.hit === 'sweep'))) tracks[e.s]!.charge.push({ t: e.t, v: 0 });
    if (e.k === 'stopped') { tracks[e.s]!.stops.push(e.t); tracks[e.by]!.charge.push({ t: e.t, v: 0 }); moments.push({ t: e.t - 40, end: e.t + 800, ids: [e.s, e.by], pri: 3 }); }
    if (e.k === 'push') moments.push({ t: e.t - 40, end: e.t + 650, ids: [e.s, e.by], pri: 2 });
    if (e.k === 'sweep') { for (const x of e.targets) tracks[x]!.shred.push({ t: e.t, end: e.t + e.ms }); moments.push({ t: e.t - 40, end: e.t + 550, ids: [e.s, ...e.targets], pri: 2 }); }
    if (e.k === 'antidote') { for (const x of e.targets) tracks[x]!.shield.push({ t: e.t + CFG.balsam.castMs, end: e.t + CFG.balsam.castMs + e.ms }); moments.push({ t: e.t, end: e.t + 600, ids: [e.s, ...e.targets], pri: 1 }); }
    if (e.k === 'rear') moments.push({ t: e.t, end: e.t + e.ms + 450, ids: [e.s, e.target], pri: 1 });
    if (e.k === 'death') tracks[e.s]!.death = e.t;
    if (e.k === 'arrow' || e.k === 'flask') arrows.push({ t: e.t, ms: e.ms, s: e.s, target: e.target, hit: !missed.has(`${e.s}@${Math.ceil((e.t + e.ms) / CFG.tickMs) * CFG.tickMs}`), kind: e.k });
  }
  const dir = (s: number, to: Cell, t: number) => { const a = cellOf(s, t); return { dx: cellX(to) - cellX(a), dy: cellY(to) - cellY(a) }; };
  const act = (s: number, a: Act) => {
    const prev = tracks[s]!.acts.at(-1);
    if (prev && prev.end > a.t) prev.end = a.t;
    tracks[s]!.acts.push(a);
  };
  for (const e of l.events) {
    // A previous swing cannot keep playing over the next walk.
    if (e.k === 'move') {
      const prev = tracks[e.s]!.acts.at(-1);
      if (prev && prev.end > e.t) prev.end = e.t;
    }
    if (e.k === 'windup') {
      const ut = l.units[e.s]!.type;
      act(e.s, { t: e.t, end: e.t + e.ms + 380, contact: e.t + e.ms, clip: e.hit === 'brace' || e.hit === 'sweep' ? 'skill' : 'attack', ...dir(e.s, cellOf(e.target, e.t), e.t), lunge: ut !== 'watar' && ut !== 'shoela' && ut !== 'balsam' });
    }
    if (e.k === 'rear') act(e.s, { t: e.t, end: e.t + e.ms, clip: 'rear', ...dir(e.s, cellOf(e.target, e.t), e.t) });
    if (e.k === 'leap' || e.k === 'charge') act(e.s, { t: e.t, end: e.t + e.ms, clip: 'skill', dx: cellX(e.to) - cellX(e.from), dy: cellY(e.to) - cellY(e.from) });
    if (e.k === 'stopped') act(e.by, { t: e.t - 120, end: e.t + 420, contact: e.t, clip: 'skill', ...dir(e.by, cellOf(e.s, e.t), e.t), lunge: true });
    if (e.k === 'push') act(e.by, { t: e.t - 60, end: e.t + e.ms, contact: e.t, clip: 'skill', ...dir(e.by, e.from, e.t - 1), lunge: true });
    if (e.k === 'aim') act(e.s, { t: e.t, end: e.t + e.ms + 250, contact: e.t + e.ms, clip: 'skill', ...dir(e.s, e.at, e.t) });
    if (e.k === 'antidote') act(e.s, { t: e.t, end: e.t + CFG.balsam.castMs + 320, contact: e.t + CFG.balsam.castMs, clip: 'skill', ...dir(e.s, e.at, e.t) });
    if (e.k === 'taunt') {
      act(e.s, { t: e.t, end: e.t + 450, clip: 'skill', dx: 0, dy: 0 });
      tracks[e.s]!.guard.push({ t: e.t, end: e.t + e.ms });
      for (const x of e.targets) tracks[x]!.taunted.push({ t: e.t, end: e.t + e.ms });
    }
    if (e.k === 'stun') tracks[e.s]!.stuns.push({ t: e.t, end: e.t + e.ms });
  }
}
interface Pose { x: number; y: number; lift: number; moving: boolean; dx: number; dy: number; act: Act | null; hp: number; stunned: boolean; hit: Of<'hit'> | null; hitAgo: number; big: boolean; step: number; bob: number }
function pose(id: number, t: number): Pose {
  const u = log.units[id]!, k = tracks[id]!;
  let x = cellX(u), y = cellY(u), lift = 0, moving = false, stepN = 0, bob = 0;
  let dx = 0, dy = u.side === 'attacker' ? -1 : 1, faceT = -1;
  const tt = Math.min(t, k.death);
  for (let i = 0; i < k.moves.length; i++) {
    const m = k.moves[i]!;
    if (m.t > tt) break;
    const p = Math.min(1, (tt - m.t) / m.ms);
    // a walk over several cells speeds up once and slows down once, it does not stop on every cell
    const before = k.moves[i - 1], after = k.moves[i + 1];
    const flowIn = before?.k === 'move' && m.t - before.t - before.ms < 80, flowOut = !!after && after.k === 'move' && after.t - m.t - m.ms < 80;
    const walk = edgeProgress(p, flowIn, flowOut);
    const q = m.k === 'leap' ? smoothStep(p) : m.k === 'push' ? 1 - (1 - p) ** 3 : m.k === 'charge' ? chargeProgress(p) : walk;
    stepN = i + q;
    bob = p < 1 && m.k === 'move' ? Math.abs(Math.sin(q * Math.PI * 2)) : 0;
    const mx = cellX(m.to) - cellX(m.from), my = cellY(m.to) - cellY(m.from);
    x = cellX(m.from) + mx * q;
    y = cellY(m.from) + my * q;
    lift = m.k === 'leap' ? Math.sin(p * Math.PI) : 0;
    // a shoved man slides backwards: he keeps facing the shield that shoved him
    const back = m.k === 'push' ? -1 : 1;
    moving = p < 1 && back > 0;
    dx = mx * back;
    dy = my * back;
    faceT = m.t;
  }
  let act: Act | null = null;
  for (const a of k.acts) {
    if (a.t > tt) break;
    if ((a.dx || a.dy) && a.t >= faceT) { dx = a.dx; dy = a.dy; }
    if (tt < a.end) act = a;
  }
  let hp = u.maxHp, hpT = -1, hitAgo = Infinity, big = false, hit: Of<'hit'> | null = null;
  for (const h of k.hits) { if (h.t > t) break; hp = h.hp; hpT = h.t; hitAgo = t - h.t; big = h.hit !== 'attack' && h.hit !== 'burn' && h.hit !== 'flask'; hit = h; }
  for (const h of k.heals) { if (h.t > t) break; if (h.t >= hpT) { hp = h.hp; hpT = h.t; } }
  return { x, y, lift, moving, dx, dy, act, hp, stunned: on(k.stuns, tt), hit, hitAgo, big, step: stepN, bob };
}

// ------------------------------------------------------------------ drawing
function hex(cx: number, cy: number, k = 1) {
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    const x = cx + Math.cos(a) * sx * 0.575 * k, y = cy + Math.sin(a) * sy * 0.665 * k;
    if (i) g.lineTo(x, y); else g.moveTo(x, y);
  }
  g.closePath();
}
/** The moment that owns the screen now, and how far the rest has faded back (0..1). */
function focus(t: number): { m: Moment; a: number } | null {
  let m: Moment | null = null;
  for (const x of moments) if (t >= x.t && t < x.end && (!m || x.pri > m.pri)) m = x;
  if (!m) return null;
  // two horses charging together are one picture
  const same = moments.filter((x) => t >= x.t && t < x.end && x.pri === m!.pri);
  m = { ...m, ids: same.flatMap((x) => x.ids), t: Math.min(...same.map((x) => x.t)), end: Math.max(...same.map((x) => x.end)) };
  return { m, a: Math.min(1, (t - m.t) / 110, (m.end - t) / 200) };
}
const oval = (x: number, y: number, rx: number, ry: number) => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); };
const spots = Array.from({ length: 60 }, (_, i) => ({ x: Math.abs((Math.sin(i * 12.9) * 43758.5) % 1), y: Math.abs((Math.sin(i * 78.2) * 12345.6) % 1), s: 1 + (i % 3) }));
function ground(prep: boolean, hover: Cell | null) {
  g.fillStyle = '#6f8f46';
  g.fillRect(-60, -60, W + 120, H + 120);
  g.fillStyle = '#7a9b4d';
  for (const s of spots) { oval(s.x * W, s.y * H, 9 * s.s, 4 * s.s); g.fill(); }
  for (let r = 0; r < 10; r++) for (let c = 0; c < 7; c++) {
    hex(PX(cellX({ c, r })), PY(cellY({ c, r })), 0.95);
    g.fillStyle = r < 4 ? 'rgba(160,48,34,.16)' : r > 5 ? 'rgba(8,92,88,.2)' : 'rgba(40,50,20,.07)';
    g.fill();
    const own = prep && r > 5;
    g.strokeStyle = own ? 'rgba(255,255,255,.4)' : 'rgba(30,40,14,.16)';
    g.lineWidth = own ? 1.5 : 1;
    g.stroke();
    if (hover && hover.c === c && hover.r === r) { g.fillStyle = 'rgba(255,224,130,.6)'; g.fill(); }
  }
}
interface Look { k?: number; white?: number; dark?: number; rot?: number; sxy?: number }
/** `sxy` squashes (over 0: wider and lower) from the feet; `rot` turns around the hips, in the art's own unflipped frame. */
function sprite(type: UnitType, side: Side, frame: string, x: number, y: number, flip: boolean, { k = 1, white = 0, dark = 0, rot = 0, sxy = 0 }: Look = {}) {
  const f = ART[type].frames[frame];
  if (!f) return;
  const s = size * k * (type === 'barq' ? 1.08 : 1);
  g.save();
  g.translate(x, y);
  g.scale((flip ? -1 : 1) * (1 + sxy), 1 - sxy);
  if (rot) { g.translate(0, -s * 0.3); g.rotate(rot); g.translate(0, s * 0.3); }
  const put = (v: string) => g.drawImage(sheets[type + side + v]!, f.x, f.y, 128, 128, -s / 2, -s * 0.906, s, s);
  const a = g.globalAlpha;
  put('');
  if (dark > 0) { g.globalAlpha = a * dark; put('d'); }
  if (white > 0) { g.globalAlpha = a * white; put('w'); }
  g.restore();
}
/** A small contact shadow and a hollow ring in the side's colour; the ground shows through. */
function base(x: number, y: number, side: Side, k = 1) {
  g.fillStyle = 'rgba(20,16,8,.26)';
  oval(x, y + 1, sx * 0.27 * k, sx * 0.1 * k);
  g.fill();
  oval(x, y, sx * 0.42 * k, sx * 0.18 * k);
  g.strokeStyle = DARK[side];
  g.lineWidth = 5;
  g.stroke();
  g.strokeStyle = COL[side];
  g.lineWidth = 3;
  g.stroke();
}
function label(txt: string, x: number, y: number, px: number, fill: string, a = 1) {
  g.save();
  g.globalAlpha = a;
  g.font = `800 ${px}px Cairo, "Segoe UI", sans-serif`;
  g.textAlign = 'center';
  g.direction = 'rtl';
  g.lineWidth = px / 4;
  g.strokeStyle = '#1d140b';
  g.lineJoin = 'round';
  g.strokeText(txt, x, y);
  g.fillStyle = fill;
  g.fillText(txt, x, y);
  g.restore();
}
/** Front sheets look down-right, back sheets look up-left; the flip gives the other two diagonals. */
const viewOf = (dx: number, dy: number) => { const back = dy < -0.01; return { v: back ? 'back' : 'front', flip: back ? dx > 0.01 : dx < -0.01 }; };

/** Screen direction from one fighter to another, length 1. */
const aim = (ax: number, ay: number, bx: number, by: number) => { const x = PX(bx) - PX(ax), y = PY(by) - PY(ay), l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
/** Back, hold, snap through the target, hang there, return. In cells. */
function lunge(a: Act, t: number): number {
  const d = t - a.contact!;
  if (d < -60) return -0.15 * Math.sin(Math.min(1, (t - a.t) / Math.max(120, (a.contact! - a.t) * 0.6)) * Math.PI * 0.5);
  if (d < 0) return -0.15 + 0.51 * ((d + 60) / 60) ** 2;
  if (d < 90) return 0.36;
  return 0.36 * (1 - Math.min(1, (d - 90) / 270)) ** 2;
}
/** The lab uses the same 128 px cutouts and sole/hip pivots as the V6 replay.
 * The ground transform is independent of the breathing, lean and recoil of the torso. */
function drawWalker(type: UnitType, side: Side, view: string, flip: boolean, p: Pose,
  id: number, t: number, dark: number, recoilX: number, recoilY: number, tilt: number) {
  const key = type + '_' + view;
  const boots = RIG.meta.legs[key]!;
  const scale = size / 128;
  const sign = flip ? -1 : 1;
  const q = p.moving ? p.step % 1 : 0;
  // Looking at a target must not redirect the supporting foot during a turn.
  const edge = tracks[id]!.moves[Math.floor(p.step)];
  const strideX = edge ? sx * (cellX(edge.to) - cellX(edge.from)) / scale : 0;
  const strideY = edge ? sy * (cellY(edge.to) - cellY(edge.from)) / (0.866 * scale) : 0;
  const part = (name: string, originX: number, originY: number) => {
    const { x, y } = RIG.frames[key + '_' + name]!.frame;
    const put = (suffix: string) => g.drawImage(sheets['rig' + side + suffix]!, x, y, 128, 128, -originX, -originY, 128, 128);
    put('');
    if (dark) { g.globalAlpha = dark; put('d'); }
  };
  g.save();
  g.translate(PX(p.x), PY(p.y));
  g.scale(scale, scale);
  for (let leg = 0; leg < 2; leg++) {
    const index = flip ? 1 - leg : leg;
    const foot = hexBoot(q, leg === id % 2);
    const dx = strideX * foot.offset, dy = strideY * foot.offset - foot.lift * 5;
    g.save();
    g.translate((leg ? 16 : -16) + dx, dy);
    g.rotate(Math.atan2(dx, 32 + dy) * 0.52);
    g.scale(sign, 1 + Math.max(0, dy) / 39);
    part(index ? 'legR' : 'legL', boots[index]!, 116);
    g.restore();
  }
  const breath = Math.sin(t * 0.0023 + id * 1.9);
  const sway = Math.sin(q * Math.PI * 2);
  g.save();
  g.translate(recoilX / scale + sway * 1.2, -18 - p.bob * 3.6 + recoilY / scale);
  g.rotate(tilt + p.dx * p.bob * 0.045 + sway * 0.024);
  g.scale(sign, 1 + breath * 0.012 * (1 - p.bob));
  part('body', 64, 98);
  g.restore();
  g.restore();
}

function drawUnit(id: number, t: number, f: { m: Moment; a: number } | null) {
  const u = log.units[id]!, k = tracks[id]!, p = pose(id, t);
  const dead = t >= k.death, since = t - k.death;
  if (dead && since > 1900) return;
  let x = PX(p.x), y = PY(p.y), rot = 0, sxy = 0, up = p.lift * sy * 1.5;
  const groundX = x, groundY = y;
  const { v, flip } = viewOf(p.dx, p.dy);
  const horse = u.type === 'barq';
  const stopped = k.stops.find(at => t >= at && t < at + 440);
  const stop = stopped === undefined || dead ? 0 : impactWeight(t - stopped, 105, 440);
  const rush = horse && !dead ? k.moves.find(m => m.k === 'charge' && t >= m.t && t < m.t + m.ms + 230) : undefined;
  const land = rush ? impactWeight(t - rush.t - rush.ms, 55, 230) : 0;
  const acting = !dead && !p.stunned ? p.act : null;
  // a blow interrupts everything except a wind-up already on its way and the strike itself
  const striking = acting?.contact !== undefined ? t < acting.contact + 170 : !!acting;
  const hurt = !dead && p.hitAgo < (p.big ? 330 : 240) && !striking && !p.moving;
  let clip = 'idle';
  if (dead) clip = 'death';
  else if (p.stunned || hurt) clip = 'hit';
  else if (acting?.clip === 'rear' || rush) clip = 'skill';
  else if (acting) clip = acting.clip;
  else if (p.moving) clip = 'walk';
  else if (t > log.ms && u.side === log.winner) clip = 'victory';
  const c = clipOf(u.type, `${v}_${clip}`), n = c.frames.length;
  let i = 0;
  if (dead) i = Math.floor(since / 95);
  else if (clip === 'hit') i = stop > 0.25 || p.hitAgo < 190 ? n - 1 : 0;
  else if (rush) {
    const q = (t - rush.t) / rush.ms;
    i = q < 0.18 ? 1 : q < 0.42 ? 2 : q < 0.84 ? 3 : q < 1.18 ? 4 : 5;
  } else if (acting?.clip === 'rear') {
    const q = (t - acting.t) / (acting.end - acting.t);
    i = q < 0.65 ? 0 : 1;
    const load = Math.sin(Math.PI * q);
    rot -= (v === 'back' ? -1 : 1) * 0.11 * load;
    sxy += 0.045 * load;
  }
  else if (acting && clip === acting.clip) {
    const a = acting;
    if (a.contact !== undefined) {
      const cf = c.contactFrame ?? n - 2, q = (t - a.t) / (a.contact - a.t);
      i = q < 0.25 ? 0 : t < a.contact - 30 ? 1 + Math.floor(((q - 0.25) / 0.75) * Math.max(1, cf - 1)) : t < a.contact + 170 ? cf : cf + 1;
      if (t < a.contact - 30) i = Math.min(i, Math.max(0, cf - 1));
    } else i = Math.floor(((t - a.t) / (a.end - a.t)) * n);
  } else if (clip === 'walk') i = Math.floor(p.step * n) % n;
  else if (clip === 'idle') sxy = Math.sin(t * 0.0025 + id) * 0.008;
  else i = Math.floor(((t + id * 137) / 1000) * c.fps) % n;
  if (acting?.contact !== undefined) {
    const d = t - acting.contact, w = aim(0, 0, acting.dx, acting.dy);
    if (acting.lunge) {
      const q = lunge(acting, t) * (u.type === 'sakhr' ? 0.62 : u.type === 'haddam' ? 0.56 : 0.52);
      x += w.x * sx * q;
      y += w.y * sy * q;
      sxy += d < -60 ? 0.05 : d < 90 ? -0.05 : 0;
    }
    // the art only points along the diagonal: lean the body towards the real target
    const steep = (Math.atan2(Math.abs(w.y), Math.abs(w.x)) * 180) / Math.PI;
    rot += (Math.max(-9, Math.min(13, (steep - 35) * 0.25)) * Math.PI) / 180 * (d < 0 ? Math.min(1, (t - acting.t) / 200) : Math.max(0, 1 - Math.max(0, d - 120) / 250));
  }
  if (horse && !dead) {
    const facing = v === 'back' ? -1 : 1;
    if (clip === 'walk') {
      const cycle = p.step * Math.PI * 2;
      up += size * 0.043 * Math.max(0, -Math.cos(cycle));
      rot += facing * 0.045 * Math.sin(cycle);
    }
    if (rush) {
      up += size * 0.055 * Math.sin(Math.PI * Math.min(1, (t - rush.t) / rush.ms));
      sxy += 0.07 * land;
    }
    // On a spear stop, pivot around the hind hooves and recover without changing cells.
    rot -= facing * 0.32 * stop;
    up += stop * size * 0.085;
    x -= (flip ? -1 : 1) * facing * stop * sx * 0.11;
  }
  if (p.hit) {
    // thrown away from where the blow came from, then back
    const s = pose(p.hit.s, p.hit.t), ranged = log.units[p.hit.s]!.type === 'watar' || log.units[p.hit.s]!.type === 'shoela', w = aim(s.x, s.y, p.x, p.y), d = p.hitAgo;
    const far = p.hit.hit === 'volley' || p.hit.hit === 'burn' ? 0.06 : (p.big ? 0.24 : ranged ? 0.09 : 0.17) * (u.type === 'sanad' ? 0.75 : u.type === 'barq' ? 0.8 : 1);
    if (dead) { const q = 1 - (1 - Math.min(1, since / 340)) ** 3; x += w.x * sx * 0.42 * q; y += w.y * sy * 0.42 * q; up += Math.sin(Math.min(1, since / 260) * Math.PI) * size * 0.09; }
    else if (d < 320) {
      const q = impactWeight(d, 55, p.big ? 320 : 235);
      x += w.x * sx * far * q;
      y += w.y * sy * far * q;
      sxy += 0.1 * (p.big ? 1.3 : 1) * Math.max(0, 1 - d / 150);
      rot += (w.x * (flip ? -1 : 1)) * 0.12 * q;
    }
  }
  if (p.stunned && p.hitAgo > 190) rot += Math.sin(t / 210) * 0.025;
  const frame = c.frames[Math.max(0, Math.min(n - 1, i))]!;
  const dim = f && !f.m.ids.includes(id) ? f.a : 0;
  g.globalAlpha = dead ? 1 - Math.max(0, since - 1100) / 800 : 1;
  if (!dead) base(groundX, groundY, u.side, 1 - p.lift * 0.3);
  let full = 0;
  for (const e of k.charge) { if (e.t > t) break; full = e.v; }
  if (!dead && k.charge.length && full >= CFG.energy.max) { g.strokeStyle = '#ffd84d'; g.lineWidth = 2; g.globalAlpha = (0.65 + 0.35 * Math.sin(t / 200)) * (1 - dim * 0.7); oval(groundX, groundY, sx * 0.47, sx * 0.21); g.stroke(); g.globalAlpha = 1; }
  if (!dead && on(k.guard, t)) { g.strokeStyle = '#fff'; g.lineWidth = 3; oval(groundX, groundY, sx * 0.55, sx * 0.25); g.stroke(); }
  if (!dead && on(k.shield, t)) { g.strokeStyle = '#6ef0a6'; g.lineWidth = 2.5; g.globalAlpha = 0.75 * (1 - dim * 0.6); oval(groundX, groundY - size * 0.24, sx * 0.44, sx * 0.38); g.stroke(); g.globalAlpha = 1; }
  if (!dead && on(k.shred, t)) { g.strokeStyle = '#ff9d42'; g.lineWidth = 2; g.setLineDash([4, 3]); oval(groundX, groundY, sx * 0.52, sx * 0.23); g.stroke(); g.setLineDash([]); }
  if (!dead && on(k.burn, t)) {
    const flick = Math.sin(t * 0.02 + id);
    g.fillStyle = flick > 0 ? 'rgba(255,120,30,.55)' : 'rgba(255,190,60,.45)';
    oval(groundX + flick * 4, groundY - size * 0.18, sx * 0.22, sx * 0.16);
    g.fill();
  }
  if (!horse && (clip === 'idle' || clip === 'walk')) {
    drawWalker(u.type, u.side, v, flip, p, id, t, dim * 0.42, x - groundX, y - groundY, rot * (flip ? -1 : 1));
  } else sprite(u.type, u.side, frame, x, y - up, flip, { white: p.big && p.hitAgo < 45 && !dead ? 0.18 : 0, dark: dim * 0.42, rot, sxy });
  g.globalAlpha = 1;
  if (dead) return;
  x = groundX;
  const top = groundY - p.lift * sy * 1.5 - size * 0.83, bw = sx * 0.55;
  g.globalAlpha = 1 - dim * 0.6;
  if (p.hp < u.maxHp) {
    const two = k.charge.length > 0;
    g.fillStyle = '#1d140b';
    g.fillRect(x - bw / 2 - 1.5, top - 1.5, bw + 3, two ? 9.5 : 7);
    g.fillStyle = COL[u.side];
    g.fillRect(x - bw / 2, top, bw * (p.hp / u.maxHp), 4);
    if (two) { g.fillStyle = '#ffd84d'; g.fillRect(x - bw / 2, top + 5, bw * Math.min(1, full / CFG.energy.max), 2); }
  }
  if (p.stunned) for (let j = 0; j < 3; j++) {
    const a = t / 170 + j * 2.1;
    g.fillStyle = '#ffd84d';
    oval(x + Math.cos(a) * sx * 0.25, top + 9 + Math.sin(a) * 4, 3, 3);
    g.fill();
  }
  else if (k.taunted.some((s) => t >= s.t && t < s.t + 550)) label('!', x, top - 4, 17, '#ffd84d');
  g.globalAlpha = 1;
}

const tint = (id: number) => (log.units[id]!.side === 'attacker' ? '#9ff5ea' : '#ffb3a6');
/** An arrow with a head and feathers, drawn from tail to tip. */
function shaft(x0: number, y0: number, x1: number, y1: number, col: string) {
  const l = Math.hypot(x1 - x0, y1 - y0);
  if (l < 1) return;
  g.save();
  g.translate(x1, y1);
  g.rotate(Math.atan2(y1 - y0, x1 - x0));
  const n = sx * 0.42;
  g.lineCap = 'round';
  for (const [c, w] of [['#1d140b', 4.5], ['#d9b27a', 2]] as const) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(-n, 0); g.lineTo(-3, 0); g.stroke(); }
  g.fillStyle = '#f4f1e6';
  g.strokeStyle = '#1d140b';
  g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(3, 0); g.lineTo(-6, -4); g.lineTo(-6, 4); g.closePath(); g.stroke(); g.fill();
  g.fillStyle = col;
  g.beginPath(); g.moveTo(-n + 8, 0); g.lineTo(-n - 2, -4.5); g.lineTo(-n + 1, 0); g.lineTo(-n - 2, 4.5); g.closePath(); g.stroke(); g.fill();
  g.restore();
}
const puff = (x: number, y: number, q: number, r: number, i: number) => {
  g.globalAlpha = 0.55 * (1 - q);
  g.fillStyle = i % 2 ? '#e9dcb4' : '#cdbd8d';
  oval(x, y - q * 9, r * (0.6 + q), r * 0.62 * (0.6 + q));
  g.fill();
  g.globalAlpha = 1;
};
/** On the ground, under everybody's feet: marks, dust, spent arrows. */
function drawUnder(t: number) {
  for (const e of log.events) {
    const d = t - e.t;
    if (d < 0) break;
    if (e.k === 'cauldron' && d >= e.ms && d < e.ms + e.durMs) {
      const x = PX(cellX(e.at)), y = PY(cellY(e.at)), rem = Math.min(1, (e.ms + e.durMs - d) / 450), pulse = 0.92 + 0.08 * Math.sin(t * 0.015);
      g.save();
      g.globalAlpha = 0.34 * rem;
      g.fillStyle = '#ff5a1f';
      oval(x, y, sx * 1.45 * pulse, sy * 1.28 * pulse);
      g.fill();
      g.globalAlpha = 0.42 * rem;
      g.fillStyle = '#ffb347';
      oval(x, y, sx * 0.9 * pulse, sy * 0.78 * pulse);
      g.fill();
      g.globalAlpha = 0.75 * rem;
      g.strokeStyle = '#ff7b29';
      g.lineWidth = 2.5;
      oval(x, y, sx * 1.45 * pulse, sy * 1.28 * pulse);
      g.stroke();
      g.restore();
      continue;
    }
    if (d > 2600) continue;
    if ((e.k === 'move' && e.ride) || e.k === 'charge' || e.k === 'push') {
      const n = e.k === 'move' ? 2 : 7;
      for (let i = 0; i < n; i++) {
        const q = (i + 0.5) / n, age = (d - q * e.ms) / (e.k === 'move' ? 700 : 1000);
        if (age < 0 || age > 1) continue;
        // Dust originates at the actual hoof position, even on accelerating edges.
        const at = pose(e.s, e.t + q * e.ms);
        const spread = (i % 2 ? 1 : -1) * (3 + age * 8);
        puff(PX(at.x) + spread, PY(at.y), age, e.k === 'move' ? 6 : 10, i);
        if (e.k === 'charge') puff(PX(at.x) - spread, PY(at.y) + 2, age, 6, i + 1);
      }
    }
    if ((e.k === 'stopped' || (e.k === 'hit' && e.hit === 'charge')) && d < 320) {
      const at = pose(e.s, e.t), q = d / 320;
      g.save();
      g.globalAlpha = 0.8 * (1 - q);
      g.strokeStyle = '#ffdda0';
      g.lineWidth = 3 * (1 - q);
      oval(PX(at.x), PY(at.y), sx * (0.3 + q * 0.76), sy * (0.14 + q * 0.31));
      g.stroke();
      g.restore();
    }
    if (e.k === 'death' && d > 200 && d < 800) { const p = pose(e.s, e.t); for (let i = 0; i < 5; i++) puff(PX(p.x) + (i - 2) * sx * 0.22, PY(p.y) + (i % 2) * 4, (d - 200) / 600, 8, i); }
    if (e.k === 'aim' && d < e.ms + (log.units[e.s]!.type === 'shoela' ? CFG.shoela.fallMs : CFG.volley.fallMs)) {
      const fall = log.units[e.s]!.type === 'shoela' ? CFG.shoela.fallMs : CFG.volley.fallMs;
      const pr = d / (e.ms + fall), x = PX(cellX(e.at)), y = PY(cellY(e.at)), col = log.units[e.s]!.type === 'shoela' ? '#ff6a2b' : COL[log.units[e.s]!.side];
      g.fillStyle = col;
      g.strokeStyle = col;
      g.lineWidth = 2.5;
      g.globalAlpha = 0.16 + 0.2 * pr;
      oval(x, y, sx * 1.5, sy * 1.35);
      g.fill();
      g.globalAlpha = 0.8;
      oval(x, y, sx * 1.5 * (1.25 - 0.25 * Math.min(1, pr * 3)), sy * 1.35 * (1.25 - 0.25 * Math.min(1, pr * 3)));
      g.stroke();
      g.globalAlpha = 1;
    }
    if (e.k === 'volley' && d > e.ms - 140 && d < 2600) for (let i = 0; i < 14; i++) {
      const [ax, ay] = fallSpot(e, i);
      if (d < 130 + i * 12 + e.ms - 270) continue;
      g.globalAlpha = Math.min(1, (2600 - d) / 700);
      shaft(ax + 5, ay - 22, ax, ay, tint(e.s));
      g.globalAlpha = 1;
    }
    if (e.k === 'taunt' && d < 500) {
      const p = pose(e.s, t), r = 0.5 + (1 - (1 - d / 500) ** 2) * 1.8;
      g.globalAlpha = 1 - d / 500;
      g.strokeStyle = '#fff';
      g.lineWidth = 5;
      oval(PX(p.x), PY(p.y), sx * r, sy * r);
      g.stroke();
      g.globalAlpha = 1;
    }
    if (e.k === 'sweep' && d < 360) {
      const p = pose(e.s, e.t), q = d / 360, r = 0.4 + q * 1.15;
      g.save();
      g.globalAlpha = 0.85 * (1 - q);
      g.strokeStyle = '#ff9d42';
      g.lineWidth = 6 * (1 - q * 0.5);
      oval(PX(p.x), PY(p.y), sx * r, sy * r * 0.88);
      g.stroke();
      g.restore();
    }
    if (e.k === 'antidote' && d >= CFG.balsam.castMs && d < CFG.balsam.castMs + 550) {
      const q = (d - CFG.balsam.castMs) / 550, x = PX(cellX(e.at)), y = PY(cellY(e.at)), r = 0.45 + q * 1.95;
      g.save();
      g.globalAlpha = 0.75 * (1 - q);
      g.strokeStyle = '#6ef0a6';
      g.lineWidth = 4.5 * (1 - q * 0.4);
      oval(x, y, sx * r, sy * r * 0.88);
      g.stroke();
      g.restore();
    }
  }
}
const fallSpot = (e: Of<'volley'>, i: number) => { const an = i * 2.4, rr = Math.sqrt((i + 0.4) / 14); return [PX(cellX(e.at)) + Math.cos(an) * sx * 1.3 * rr, PY(cellY(e.at)) + Math.sin(an) * sy * 1.12 * rr] as const; };
function star(x: number, y: number, r: number, a: number, col: string) {
  g.beginPath();
  for (let i = 0; i < 8; i++) { const q = a + (i * Math.PI) / 4, l = i % 2 ? r * 0.36 : r; g.lineTo(x + Math.cos(q) * l, y + Math.sin(q) * l); }
  g.closePath();
  g.fillStyle = col;
  g.fill();
}
function drawOver(t: number, f: { m: Moment; a: number } | null) {
  const hush = (...ids: number[]) => (f && !ids.some((i) => f.m.ids.includes(i)) ? 1 - 0.7 * f.a : 1);
  for (const a of arrows) {
    if (t < a.t || t > a.t + a.ms + (a.hit ? 0 : 500)) continue;
    const s = pose(a.s, a.t), e = pose(a.target, t), p = Math.min(1, (t - a.t) / a.ms);
    const x0 = PX(s.x), y0 = PY(s.y) - size * 0.34, x1 = PX(e.x), y1 = PY(e.y) - (a.hit ? size * 0.28 : 2);
    const h = Math.min(46, Math.hypot(x1 - x0, y1 - y0) * 0.22);
    const at = (q: number) => [x0 + (x1 - x0) * q, y0 + (y1 - y0) * q - Math.sin(q * Math.PI) * h] as const;
    g.globalAlpha = hush(a.s, a.target);
    if (a.kind === 'flask') {
      const [fx, fy] = at(p);
      g.fillStyle = '#ff6a2b';
      oval(fx, fy, 6.5, 6.5);
      g.fill();
      g.fillStyle = '#ffe08a';
      oval(fx, fy - 1, 3.2, 3.2);
      g.fill();
    } else shaft(...at(Math.max(0, p - 0.1)), ...at(Math.max(0.02, p)), tint(a.s));
    g.globalAlpha = 1;
  }
  for (const e of log.events) {
    const d = t - e.t;
    if (d < 0) break;
    if (d > 900) continue;
    if (e.k === 'cauldron' && d < e.ms) {
      const s = pose(e.s, e.t), q = d / e.ms;
      const x0 = PX(s.x), y0 = PY(s.y) - size * 0.36, x1 = PX(cellX(e.at)), y1 = PY(cellY(e.at));
      const cx = x0 + (x1 - x0) * q, cy = y0 + (y1 - y0) * q - Math.sin(q * Math.PI) * 68;
      g.fillStyle = '#ff5a1f';
      oval(cx, cy, 9, 9);
      g.fill();
      g.fillStyle = '#ffe08a';
      oval(cx, cy - 2, 4.5, 4.5);
      g.fill();
    }
    if (e.k === 'heal' && d < 520) {
      const b = pose(e.target, e.t), q = d / 520;
      g.save();
      g.globalAlpha = 1 - q;
      g.fillStyle = '#6ef0a6';
      for (let i = 0; i < 3; i++) {
        const ox2 = (i - 1) * 9, oy2 = -size * 0.25 - q * 24 - (i % 2) * 6;
        g.fillRect(PX(b.x) + ox2 - 4, PY(b.y) + oy2 - 1.2, 8, 2.4);
        g.fillRect(PX(b.x) + ox2 - 1.2, PY(b.y) + oy2 - 4, 2.4, 8);
      }
      g.restore();
    }
    if (e.k === 'volley') for (let i = 0; i < 14; i++) {
      const [ax, ay] = fallSpot(e, i), q = (d - 130 - i * 12) / (e.ms - 270);
      if (q > 0 && q < 1) shaft(ax + (1 - q) * 40 + 5, ay - (1 - q) * 300 - 22, ax + (1 - q) * 40, ay - (1 - q) * 300, tint(e.s));
    }
    if (e.k === 'hit' && d < 260) {
      const a = pose(e.s, e.t), b = pose(e.target, e.t), type = log.units[e.s]!.type, w = aim(a.x, a.y, b.x, b.y), an = Math.atan2(w.y, w.x);
      const big = e.hit === 'charge' || e.hit === 'brace' || e.hit === 'leap' || e.hit === 'sweep', x = PX(b.x) - w.x * sx * 0.12, y = PY(b.y) - size * 0.32 - w.y * sy * 0.08, h = hush(e.s, e.target);
      const q = Math.min(1, d / (big ? 260 : 190));
      g.save();
      g.globalAlpha = (1 - q * q) * h;
      if (type === 'sakhr') {
        // a thrust: one long narrow flash along the spear
        g.translate(x, y);
        g.rotate(an);
        g.fillStyle = big ? '#ffe08a' : '#fffaf0';
        const l = sx * (big ? 1.25 : 0.95), th = sx * (big ? 0.15 : 0.1) * (1 - q);
        g.beginPath(); g.moveTo(-l * (1 - q * 0.7), 0); g.lineTo(0, -th); g.lineTo(sx * 0.32, 0); g.lineTo(0, th); g.closePath(); g.fill();
      } else if (type === 'shoela') {
        g.fillStyle = e.hit === 'burn' ? '#ff6a2b' : '#ffa23b';
        oval(x, y, sx * (0.28 + q * 0.25), sx * (0.22 + q * 0.2));
        g.fill();
      } else if (type !== 'watar' && type !== 'balsam') {
        // a cut: a crescent that opens across the target
        g.translate(x - w.x * sx * 0.18, y - w.y * sx * 0.18);
        g.rotate(an);
        if (e.s % 2) g.scale(1, -1);
        const rr = sx * (big ? 0.84 : type === 'haddam' ? 0.68 : 0.6), from = -1.25, to = from + 2.5 * Math.min(1, q * 2.4 + 0.25);
        g.fillStyle = type === 'haddam' ? '#ffb35c' : big ? '#ffe08a' : '#fffaf0';
        g.beginPath(); g.arc(0, 0, rr, from, to); g.ellipse(-rr * 0.12, 0, rr * (0.72 + 0.25 * q), rr * (0.9 + 0.08 * q), 0, to, from, true); g.closePath(); g.fill();
      }
      g.restore();
      if (d < 130) { g.globalAlpha = h; const r = sx * (big ? 0.42 : type === 'watar' || type === 'shoela' ? 0.19 : 0.26) * (1 - d / 190); star(x, y, r * 1.25, an, type === 'shoela' ? '#ff6a2b' : big ? '#ff9d2e' : '#ffd84d'); star(x, y, r * 0.8, an, '#fff'); }
      g.globalAlpha = (1 - q) * h;
      g.fillStyle = type === 'shoela' ? '#ff944d' : big ? '#ffd84d' : '#fff6dc';
      for (let i = 0, n = big ? 7 : type === 'watar' ? 0 : 3; i < n; i++) { const s = an + (i - (n - 1) / 2) * 0.42, l = sx * (0.2 + q * (big ? 0.85 : 0.5)); oval(x + Math.cos(s) * l, y + Math.sin(s) * l + q * q * 9, big ? 3.5 : 2.2, big ? 3.5 : 2.2); g.fill(); }
      g.globalAlpha = 1;
    }
  }
  // Words and numbers belong to the big moments only.
  for (const e of log.events) {
    const d = t - e.t;
    if (d < 0) break;
    if (d > 900) continue;
    // Retire the charge call before the stop or damage caption takes its place.
    if (e.k === 'charge' && d >= e.ms) continue;
    const a = e.k === 'charge' ? Math.min(1, (e.ms - d) / 70) : 1 - Math.max(0, d - 550) / 350;
    const up = Math.min(1, d / 250) * 16, pop = 1 + 0.18 * Math.max(0, 1 - d / 140);
    const say = (id: number, txt: string, k: number, px: number, col: string) => { const p = pose(id, e.k === 'charge' ? t : e.t); label(txt, Math.max(58, Math.min(W - 58, PX(p.x))), PY(p.y) - size * k - up, px * pop, col, a); };
    if (e.k === 'hit' && (e.hit === 'charge' || e.hit === 'leap')) say(e.target, ar(e.dmg), 0.6, 20, '#ffd84d');
    if (e.k === 'stopped') say(e.s, 'اتوقف!', 0.9, 24, '#fff');
    if (e.k === 'push') say(e.s, 'زقّة!', 0.9, 21, '#fff');
    if (e.k === 'sweep') say(e.s, 'كاسحة!', 0.9, 20, '#ffb86c');
    if (e.k === 'cauldron') say(e.s, 'نار!', 0.9, 19, '#ff8547');
    if (e.k === 'antidote') say(e.s, 'ترياق!', 0.9, 18, '#6ef0a6');
    if (e.k === 'heal' && e.kind === 'antidote' && e.amount > 0) say(e.target, '+' + ar(e.amount), 0.6, 16, '#6ef0a6');
    if (e.k === 'taunt') say(e.s, 'تعالوا لي', 0.85, 15, '#ffe08a');
    if (e.k === 'charge' && !log.events.some((x) => x.k === 'charge' && x !== e && x.t <= e.t && x.t > e.t - 700)) say(e.s, 'اندفاعة!', 0.9, 20, '#fff');
    if (e.k === 'closed') say(e.s, 'الطريق مقفول', 0.9, 14, '#ffe08a');
  }
}
const alive = (side: Side, t: number) => log.units.filter((u) => u.side === side && t < tracks[u.id]!.death).length;
function hpShare(side: Side, t: number) {
  let a = 0, b = 0;
  for (const u of log.units) if (u.side === side) { b += u.maxHp; if (t < tracks[u.id]!.death) a += pose(u.id, t).hp; }
  return a / b;
}

// ------------------------------------------------------------------ flow
let mode: 'prep' | 'play' | 'end' = 'prep', T = 0, speed = 1, paused = false, heard = 0, freeze = 0;
/** Two set pieces for the owner's test: same attacker, the defender only moves his spears. */
const FOES: Record<string, { name: string; f: Fighter[] }> = {
  ...FORMATIONS,
  open: { name: 'جناح مكشوف', f: parse(['..SSSS.', '..KKKK.', '.......', '.WW.WW.']) },
  light: { name: 'نص خفيف', f: CENTRE.light },
  deep: { name: 'نص عميق', f: CENTRE.deep },
  guarded: { name: 'جناح محمي', f: parse(['..SSSS.', '...KK..', '.K.....', 'KWW.WW.']) },
};
const RIDERS = parse(['..SSS..', '..KKK..', '.....BB', '.WWWW..']);
const ARMIES: Record<string, { name: string; f: Fighter[] }> = {
  full: { name: 'تشكيلة الـ ٧', f: FORMATIONS.full!.f },
  breakers: { name: 'كسّار الدروع', f: FORMATIONS.breakers!.f },
  riders: { name: 'فرسان ع الجناح', f: RIDERS },
  wedge: { name: 'هجوم من النص', f: CENTRE.wedge },
  line: { name: 'صف مفرود', f: CENTRE.line },
};
/** Only for side-by-side recordings. */
let oldRules = false;
let army = 'riders';
let horse: Horse = 'charge';
let mine: Fighter[] = RIDERS.map((f) => ({ ...f })), enemy = 'open', sel = 0, seed = 'lab';
let drag: { i: number; x: number; y: number; moved: boolean } | null = null;
let cam = { x: 0, y: 0, z: 1 };
let lastFall: { t: number; x: number; y: number } | null = null;

function draw() {
  g.save();
  let z = 1, fx = W / 2, fy = H / 2;
  if (mode !== 'prep' && lastFall && T > lastFall.t - 700 && T < lastFall.t + 1300) { z = 1.3; fx = PX(lastFall.x); fy = PY(lastFall.y) - 20; }
  const f = mode === 'prep' ? null : focus(T);
  if (f && z === 1) { const a = pose(f.m.ids[0]!, T), b = pose(f.m.ids[1]!, T); z = 1.09; fx = (PX(a.x) + PX(b.x)) / 2; fy = (PY(a.y) + PY(b.y)) / 2; }
  cam.z += (z - cam.z) * 0.07;
  cam.x += (fx - cam.x) * 0.09;
  cam.y += (fy - cam.y) * 0.09;
  let shake = 0;
  if (mode !== 'prep') for (const e of log.events) {
    const d = T - e.t;
    if (d < 0) break;
    if (d < 190 && (e.k === 'stopped' || e.k === 'push' || (e.k === 'hit' && e.hit === 'charge'))) shake = Math.max(shake, (e.k === 'push' ? 3 : 5) * (1 - d / 190));
  }
  g.translate(Math.sin(T / 9) * shake, Math.cos(T / 7) * shake * 0.7);
  const hx = W / 2 / cam.z, hy = H / 2 / cam.z;
  g.translate(W / 2, H / 2);
  g.scale(cam.z, cam.z);
  g.translate(-Math.max(hx, Math.min(W - hx, cam.x)), -Math.max(hy, Math.min(H - hy, cam.y)));
  if (mode === 'prep') {
    ground(true, drag?.moved ? cellAt(drag.x, drag.y) : null);
    const all = [
      ...FOES[enemy]!.f.map((f) => ({ ...f, ...mirror(f), side: 'defender' as Side, i: -1 })),
      ...mine.map((f, i) => ({ ...f, side: 'attacker' as Side, i })),
    ].sort((a, b) => a.r - b.r);
    for (const u of all) {
      const d = drag?.moved && drag.i === u.i ? drag : null;
      const x = d ? d.x : PX(cellX(u)), y = d ? d.y + 20 : PY(cellY(u));
      base(x, y, u.side);
      if (u.i === sel) { g.strokeStyle = '#ffe08a'; g.lineWidth = 3.5; oval(x, y, sx * 0.52, sx * 0.24); g.stroke(); }
      const c = clipOf(u.type, (u.side === 'attacker' ? 'back' : 'front') + '_idle');
      sprite(u.type, u.side, c.frames[0]!, x, y, u.side === 'attacker', { k: d ? 1.15 : 1 });
    }
  } else {
    ground(false, null);
    const order = log.units.map((u) => ({ id: u.id, y: pose(u.id, T).y - (T >= tracks[u.id]!.death ? 20 : 0) })).sort((a, b) => a.y - b.y);
    if (f) { g.fillStyle = `rgba(20,26,8,${0.3 * f.a})`; g.fillRect(-60, -60, W + 120, H + 120); }
    drawUnder(T);
    for (const o of order) drawUnit(o.id, T, f);
    drawOver(T, f);
  }
  g.restore();
}
function begin() {
  build(simulate(mine, FOES[enemy]!.f, seed, oldRules ? V1 : withHorse(horse)));
  const d = log.events.filter((e): e is Of<'death'> => e.k === 'death').at(-1);
  if (d) {
    // frame both the last blow's owner and its victim
    const a = pose(d.s, d.t), b = pose(d.killer, d.t);
    lastFall = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, t: d.t };
  } else lastFall = null;
  T = 0;
  heard = 0;
  freeze = 0;
  mode = 'play';
}
function start(sameSeed = false) {
  ac ??= new AudioContext();
  void ac.resume();
  if (!sameSeed) seed = 'lab' + Math.floor(Math.random() * 1e9);
  paused = false;
  begin();
  ui();
}
function tick(dt: number) {
  if (mode !== 'play' || paused) return;
  if (freeze > 0) { freeze -= dt; return; }
  const slow = lastFall && T > lastFall.t - 500 && T < lastFall.t + 350 ? 0.35 : focus(T) ? 0.75 : 1;
  T += dt * speed * slow;
  for (; heard < log.events.length && log.events[heard]!.t <= T; heard++) {
    const e = log.events[heard]!;
    if (e.k === 'hit') snd(e.hit === 'burn' || e.hit === 'flask' ? 'fire' : e.hit !== 'attack' ? 'boom' : log.units[e.target]!.type === 'sanad' ? 'shield' : 'hit');
    else if (e.k === 'arrow' || e.k === 'volley') snd('arrow');
    else if (e.k === 'flask' || e.k === 'cauldron') snd('fire');
    else if (e.k === 'sweep') { snd('sweep'); freeze = 65; }
    else if (e.k === 'antidote') snd('heal');
    else if (e.k === 'leap' || e.k === 'taunt' || e.k === 'death') snd(e.k);
    else if (e.k === 'charge') snd('leap');
    else if (e.k === 'stopped') { snd('stop'); freeze = 110; }
    else if (e.k === 'push') { snd('stop'); freeze = 70; }
    if (e.k === 'hit' && e.hit === 'charge') freeze = 90;
  }
  hud();
  if (T > log.ms + 1700) { mode = 'end'; snd(log.winner === 'attacker' ? 'win' : 'lose'); ui(); }
}
function hud() {
  for (const s of ['attacker', 'defender'] as const) {
    $(s + 'Bar').style.width = `${hpShare(s, T) * 100}%`;
    $(s + 'N').textContent = ar(alive(s, T));
  }
}

/** Plain facts taken from the log, for the result card. */
export function story(l: Log): string[] {
  const type = (id: number) => l.units[id]!.type;
  const sideOf = (id: number) => l.units[id]!.side;
  const out: string[] = [];
  const riders = (s: Side) => {
    const all = l.units.filter((u) => u.side === s && u.type === 'barq');
    const arrived = all.filter((u) => l.events.some((e) => e.k === 'hit' && e.s === u.id && type(e.target) === 'watar')).length;
    const stopped = all.filter((u) => l.events.some((e) => e.k === 'stopped' && e.s === u.id)).length;
    return all.length ? `${s === 'attacker' ? 'فرسانك' : 'فرسان الخصم'}: ${ar(all.length)}. وصل منهم للرماة ${ar(arrived)}، والرمّاح وقّفوا ${ar(stopped)}.` : '';
  };
  for (const s of ['attacker', 'defender'] as const) if (riders(s)) out.push(riders(s));
  const shoves = (s: Side) => l.events.filter((e) => e.k === 'push' && sideOf(e.by) === s).length;
  if (shoves('attacker') + shoves('defender')) out.push(`زقّات الدروع: عندك ${ar(shoves('attacker'))}، وعند الخصم ${ar(shoves('defender'))}.`);
  const hits = l.events.filter((e): e is Of<'hit'> => e.k === 'hit');
  let best = 0, from = 0;
  for (let t = 0; t < l.ms; t += 250) {
    const d = hits.reduce((n, h) => n + (h.t >= t && h.t < t + 3000 ? (sideOf(h.s) === l.winner ? h.dmg : -h.dmg) : 0), 0);
    if (d > best) { best = d; from = t; }
  }
  const by = new Map<string, number>();
  const plain: Record<UnitType, string> = { sanad: 'سيوف سند', haddam: 'فأس هدّام', sakhr: 'طعنات صخر', barq: 'سيوف الفرسان', watar: 'سهام وتر', shoela: 'نار شعلة', balsam: 'علاج بلسم' };
  for (const h of hits) if (h.t >= from && h.t < from + 3000 && sideOf(h.s) === l.winner) {
    const k = h.hit === 'volley' ? 'وابل السهام' : h.hit === 'sweep' ? 'كاسحة هدّام' : h.hit === 'burn' ? 'قِدرة شعلة' : h.hit === 'leap' || h.hit === 'charge' ? 'اقتحام الفرسان' : plain[type(h.s)];
    by.set(k, (by.get(k) ?? 0) + h.dmg);
  }
  const top = [...by].sort((a, b) => b[1] - a[1])[0];
  if (top) out.push(`أكبر فرق بدأ عند الثانية ${ar(Math.max(1, from / 1000))}، وأكتر ضرر فيه من ${top[0]} ${l.winner === 'attacker' ? 'عندك' : 'عند الخصم'}.`);
  const star = l.units.filter((u) => u.side === 'attacker').map((u) => ({
    id: u.id, d: hits.reduce((n, h) => n + (h.s === u.id ? h.dmg : 0), 0), k: l.events.filter((e) => e.k === 'death' && e.killer === u.id).length,
  })).sort((a, b) => b.d - a.d)[0]!;
  out.push(`أقوى واحد عندك: ${CFG.types[type(star.id)].name}. ضرره ${ar(star.d)}، وعدد اللي قتلهم ${ar(star.k)}.`);
  return out;
}
function ui() {
  const was = document.body.dataset.mode;
  document.body.dataset.mode = mode;
  if (was !== mode) layout();
  $('foes').innerHTML = Object.entries(FOES).map(([k, f]) => `<option value="${k}"${k === enemy ? ' selected' : ''}>${f.name}</option>`).join('');
  $('armies').innerHTML = Object.entries(ARMIES).map(([k, f]) => `<option value="${k}"${k === army ? ' selected' : ''}>${f.name}</option>`).join('');
  const u = mine[sel]!;
  $('types').innerHTML = TYPES.map((t) => `<button data-t="${t}" class="${t === u.type ? 'on' : ''}">${CFG.types[t].name}</button>`).join('');
  $('role').textContent = `${CFG.types[u.type].name}: ${CFG.types[u.type].role}`;
  if (mode === 'play') hud();
  if (mode === 'end') {
    $('won').textContent = log.winner === 'attacker' ? 'كسبت!' : 'خسرت';
    $('won').className = log.winner;
    $('score').textContent = `اللي فضلوا عندك: ${ar(alive('attacker', 1e9))}. وعند الخصم: ${ar(alive('defender', 1e9))}.`;
    $('why').innerHTML = story(log).map((s) => `<li>${s}</li>`).join('');
  }
  $('speed').textContent = `×${ar(speed)}`;
  $('pause').textContent = paused ? 'كمّل' : 'وقّف';
}
addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement).closest('button');
  if (!b) return;
  if (b.dataset.t) mine[sel] = { ...mine[sel]!, type: b.dataset.t as UnitType };
  else if (b.id === 'go' || b.id === 'again') return start();
  else if (b.id === 'watch') return start(true);
  else if (b.id === 'edit') mode = 'prep';
  else if (b.id === 'speed') speed = speed === 1 ? 2 : 1;
  else if (b.id === 'pause') paused = !paused;
  else if (b.id === 'skip') { T = log.ms + 1701; heard = log.events.length; paused = false; }
  else if (b.id === 'mute') { muted = !muted; b.textContent = muted ? 'شغّل صوت' : 'اكتم'; }
  ui();
});
$('foes').addEventListener('change', (e) => { enemy = (e.target as HTMLSelectElement).value; });
$('armies').addEventListener('change', (e) => { army = (e.target as HTMLSelectElement).value; mine = ARMIES[army]!.f.map((f) => ({ ...f })); sel = 0; ui(); });
const pt = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
cv.addEventListener('pointerdown', (e) => {
  if (mode !== 'prep') return;
  const p = pt(e);
  let b = -1, bd = sx * 0.75;
  mine.forEach((u, i) => { const d = Math.hypot(PX(cellX(u)) - p.x, PY(cellY(u)) - size * 0.25 - p.y); if (d < bd) { bd = d; b = i; } });
  if (b < 0) return;
  sel = b;
  drag = { i: b, ...p, moved: false };
  cv.setPointerCapture(e.pointerId);
  ui();
});
cv.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const p = pt(e);
  if (drag.moved || Math.hypot(p.x - drag.x, p.y - drag.y) > 6) drag = { i: drag.i, ...p, moved: true };
});
cv.addEventListener('pointerup', () => {
  if (drag?.moved) {
    const to = cellAt(drag.x, drag.y), me = mine[drag.i]!, j = mine.findIndex((u) => u.c === to.c && u.r === to.r);
    if (j >= 0 && j !== drag.i) mine[j] = { ...mine[j]!, c: me.c, r: me.r };
    mine[drag.i] = { ...me, ...to };
  }
  drag = null;
});
cv.addEventListener('pointercancel', () => { drag = null; });
// Fonts and panels change the stage height after load, so follow the element, not the window.
new ResizeObserver(layout).observe($('stage'));
/** For headless checks and recording. */
Object.assign(window, { lab: {
  play(a: string, d: string, s: string, h: Horse = 'charge', old = false) { oldRules = old; mine = (ARMIES[a] ?? FOES[a]!).f.map((f) => ({ ...f })); enemy = d; seed = s; horse = h; paused = true; begin(); ui(); return log; },
  at(t: number) { T = t; hud(); draw(); },
  step(dt: number) { paused = false; tick(dt); paused = true; draw(); return mode; },
  get state() { return { T, mode, mine, enemy, horse }; },
} });
void loadArt().then(() => {
  layout();
  cam = { x: W / 2, y: H / 2, z: 1 };
  ui();
  $('load').remove();
  let p = performance.now();
  const loop = (n: number) => { tick(Math.min(50, n - p)); p = n; draw(); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
});
