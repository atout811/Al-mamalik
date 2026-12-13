const ink = '#351d20';
const shadow = '#743423';
const cedar = '#bc5928';
const sand = '#f4a34b';
const gold = '#ffcc36';
const light = '#fff8bd';

export type CartAction = 'idle' | 'walk' | 'run' | 'ready' | 'strike' | 'block' | 'hit' | 'fall';

function smooth(p: number, a: number, b: number) {
  const u = Math.min(1, Math.max(0, (p - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

/** Side-view gallery sprite. One full turn covers 44 art pixels. */
export function drawCart(
  ctx: CanvasRenderingContext2D,
  color: string,
  phase: number,
  action?: CartAction,
): void {
  const angle = phase * 2 * Math.PI;
  const travel = action === undefined || action === 'walk' || action === 'run';
  const rush = action === 'run';
  const pulse = (a: number, b: number, c: number) => smooth(phase, a, b) - smooth(phase, b, c);
  const fall = action === 'fall' ? smooth(phase, 0.1, 0.68) : 0;
  const shake = action === 'hit' || action === 'fall' ? pulse(0.05, 0.17, 0.55) : 0;
  const attack = action === 'strike' ? pulse(0.22, 0.34, 0.75) : 0;
  const guard = action === 'block' ? pulse(0.04, 0.27, 0.93) : 0;
  const glow = action === 'ready' ? Math.sin(phase * Math.PI) ** 2 : 0;
  const rotation = travel ? angle : -0.52 * attack - 0.32 * shake;
  const offset = Math.round(-4 * attack - 3 * shake + Math.sin(4 * angle) * shake);
  const bounce = Math.round((rush ? Math.sin(angle * 2) : 0) - glow - 2 * attack + 2 * guard);
  let body = true;
  function rect(x: number, y: number, w: number, h: number, dye: string) {
    ctx.fillStyle = dye;
    if (!body) {
      ctx.fillRect(Math.round(x), Math.round(y), w, h);
      return;
    }
    const shift = offset + Math.round((y - 44) * (0.1 * shake + 0.06 * attack + 0.18 * fall));
    const drop = (v: number) => Math.round(v + bounce + fall * (55 - v) * 0.87);
    ctx.fillRect(Math.round(x) + shift, drop(y), w, Math.max(1, drop(y + h) - drop(y)));
  }
  function disc(x: number, y: number, r: number, dye: string) {
    for (let j = -r; j <= r; j++) {
      const d = Math.floor(Math.sqrt((r + 0.25) ** 2 - j * j));
      rect(x - d, y + j, d * 2 + 1, 1, dye);
    }
  }

  // Swallowtail standard. Its tied edge stays fixed as the tip catches the breeze.
  rect(51, 17, 3, 28, ink);
  rect(52, 17, 1, 25, sand);
  disc(52, 16, 2, ink);
  disc(52, 16, 1, gold);
  for (let i = 0; i < 16; i++) {
    const x = 50 - i;
    const y = 19 + Math.round(i * (rush ? 0.18 : 0.1) * Math.sin(angle - i * 0.25) - (rush ? i * 0.19 : 0));
    const notch = Math.max(0, i - 11);
    if (notch) {
      const tip = 7 - notch;
      for (const dy of [0, 11 - tip]) {
        rect(x, y + dy, 1, tip, ink);
        rect(x, y + dy + 1, 1, tip - 2, color);
      }
    } else {
      rect(x, y, 1, 11, ink);
      rect(x, y + 1, 1, 9, color);
    }
    rect(x, y + 9, 1, 1, gold);
    const d = 3 - Math.abs(i - 5);
    if (d > 0) rect(x, y + 6 - d, 1, d * 2 - 1, gold);
  }
  for (let i = 0; i <= 21; i++) {
    const x = 32 - Math.round(i * 0.75),
      y = 42 - i;
    rect(x - 4, y, 9, 3, ink);
    rect(x - 3, y + 1, 7, 2, shadow);
    rect(x - 3, y + 1, 4, 1, cedar);
    rect(x - 3, y + 1, 1, 1, sand);
  }
  disc(14, 20, 6, ink);
  disc(14, 20, 5, '#535163');
  disc(13, 19, 4, '#9496a1');
  rect(10, 17, 5, 2, '#e1dfcf');
  for (let j = 0; j < 6; j++) {
    const x = 6 + j;
    const w = 17 - j;
    rect(x, 20 + j, w, 2, ink);
    rect(x + 1, 20 + j, w - 2, 1, j === 0 ? gold : j < 3 ? cedar : shadow);
  }

  for (let i = 0; i < 14; i++) {
    const y = 29 + i;
    for (const side of [-1, 1]) {
      const x = 30 + side * i;
      rect(x - 3, y, 8, 3, ink);
      rect(x - 2, y + 1, 6, 1, cedar);
      rect(x - 2, y + 1, 2, 1, sand);
    }
  }
  disc(30, 30, 5, ink);
  disc(30, 30, 4, shadow);
  disc(30, 30, 3, gold);
  disc(30, 30, 2, color);
  rect(29, 28, 2, 1, light);

  rect(6, 39, 53, 10, ink);
  rect(7, 40, 51, 7, shadow);
  rect(7, 40, 51, 1, sand);
  rect(8, 41, 49, 3, cedar);
  rect(8, 43, 49, 1, sand);
  for (const x of [9, 23, 40, 54]) {
    rect(x, 40, 3, 8, ink);
    rect(x, 40, 2, 7, gold);
    rect(x, 41, 1, 2, light);
  }
  rect(26, 41, 14, 9, ink);
  rect(27, 42, 12, 7, color);
  rect(27, 48, 12, 1, gold);
  for (let i = -2; i <= 2; i++) rect(32 + i, 43 + Math.abs(i), 1, 5 - 2 * Math.abs(i), gold);

  body = false;
  for (const wheel of [16, 48]) {
    const cx = wheel + offset + (wheel === 16 ? -6 : 7) * fall;
    disc(cx, 50, 7, ink);
    disc(cx, 50, 6, cedar);
    disc(cx, 50, 5, sand);
    disc(cx, 50, 4, shadow);
    for (let i = 0; i < 6; i++) {
      const a = rotation + (i * Math.PI) / 3;
      for (let r = 2; r <= 5; r++) {
        rect(cx + r * Math.cos(a), 50 + r * Math.sin(a), 1, 1, sand);
      }
    }
    disc(cx, 50, 3, ink);
    disc(cx, 50, 2, gold);
    disc(cx, 50, 1, cedar);
    rect(cx - 1, 49, 1, 1, light);
    rect(cx + 5 * Math.cos(rotation), 50 + 5 * Math.sin(rotation), 2, 2, light);
  }
  // Dust trails follow the road and settle after the last impact.
  if (action === 'walk' || rush || action === 'fall' || action === 'hit') {
    for (let i = 0; i < (rush ? 8 : 5); i++) {
      const t = travel ? (phase + i * 0.23) % 1 : (phase - (action === 'hit' ? 0.13 : 0.47)) * 2.6 - i * 0.05;
      if (t <= 0 || t >= 1) continue;
      const size = 1 + Math.round(2 * Math.sin(Math.PI * t));
      const x = travel ? 11 - t * (rush ? 26 : 14) : 32 + (i % 2 ? 1 : -1) * (18 + 15 * t);
      rect(x, 55 - Math.sin(Math.PI * t) * (3 + (i % 4)), size + 1, size, i % 2 ? '#ffdf8e' : '#cc8a49');
    }
  }
  function sparkle(x: number, y: number, r: number, tone: string) {
    const size = Math.round(r);
    if (size <= 0) return;
    rect(x - size, y, size * 2 + 1, 1, tone);
    rect(x, y - size, 1, size * 2 + 1, tone);
    rect(x, y, 1, 1, light);
  }
  if (action === 'ready' || action === 'idle') {
    const ready = action === 'ready';
    const x = ready ? 30 : 52,
      y = ready ? 30 : 16;
    const radius = ready ? 9 : 4;
    for (let i = 0; i < (ready ? 5 : 1); i++) {
      const a = angle + (i * 2 * Math.PI) / 5;
      sparkle(
        x + radius * Math.cos(a),
        y + bounce + radius * Math.sin(a),
        ready ? (2 + Math.sin(a)) * glow : pulse(0.25, 0.4, 0.62) * 2,
        gold,
      );
    }
  }
  if (action === 'strike' || action === 'hit') {
    const t = (phase - (action === 'strike' ? 0.24 : 0.09)) / 0.37;
    if (t > 0 && t < 1) {
      const x = action === 'strike' ? 56 : 40,
        y = action === 'strike' ? 26 : 36;
      sparkle(x, y, 10 * pulse(0.18, 0.3, 0.48), light);
      for (let i = 0; i < 9; i++) {
        const a = (i * 2 * Math.PI) / 9;
        sparkle(
          x + (6 + 18 * t) * Math.cos(a),
          y + (6 + 16 * t) * Math.sin(a),
          3 * (1 - t),
          action === 'hit' ? '#ff8145' : gold,
        );
      }
    }
  }
  if (guard > 0) {
    for (let i = -12; i <= 12; i++) {
      const x = 58 + Math.round(guard * (7 - (i * i) / 24));
      rect(x, 39 + i, 2, 1, color);
      rect(x + 2, 39 + i, 1, 1, light);
    }
    sparkle(67, 39, 4 * guard, gold);
  }
}
