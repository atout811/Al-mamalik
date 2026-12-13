import { WIND_POSES } from './motion.ts';
/** Original site stamps on a 64 px grid. All drawing uses integer pixel runs. */
type Pen = CanvasRenderingContext2D;
const ink = '#37201b';
const bark = '#86401f';
const wood = '#c36a2a';
const sun = '#f9af4c';
const straw = '#ffda57';

function tools(c: Pen) {
  function box(color: string, x: number, y: number, w: number, h: number) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function beam(x: number, y: number, dx: number, dy: number, r = 2) {
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    for (const [color, top, bottom] of [
      [ink, -r - 1, r + 1],
      [bark, -r, r],
      [wood, -r, 0],
      [sun, -r, 1 - r],
    ] as const) {
      for (let k = 0; k <= steps; k++) {
        const a = x + Math.round((dx * k) / steps),
          b = y + Math.round((dy * k) / steps);
        if (Math.abs(dx) > Math.abs(dy)) box(color, a, b + top, 1, bottom - top + 1);
        else box(color, a + top, b, bottom - top + 1, 1);
      }
    }
  }
  function post(x: number, y: number, h: number) {
    box(ink, x - 3, y - 1, 7, h + 2);
    box(bark, x - 2, y, 5, h);
    box(wood, x - 2, y, 3, h - 1);
    box(sun, x - 2, y, 1, h - 3);
    box(sun, x - 2, y, 5, 2);
  }
  return { box, beam, post };
}

export function farm(c: Pen, frame: number) {
  const { box, beam, post } = tools(c);
  box(ink, 5, 16, 28, 24);
  box('#ffcc7b', 7, 18, 17, 20);
  box('#d79454', 24, 18, 7, 20);
  box(bark, 20, 24, 9, 13);
  box(ink, 22, 26, 5, 11);
  box(ink, 10, 25, 5, 6);
  box('#fff4b9', 10, 31, 5, 1);
  // A steep thatched roof in two overlapping courses.
  for (let row = 0; row < 2; row++) {
    const w = 16 - row * 4,
      y = 20 - row * 6;
    for (let i = -w; i <= w; i++) {
      const edge = Math.floor(Math.abs(i) / 2);
      const x = 18 + i,
        top = y - 9 + edge,
        end = y - Math.floor(Math.abs(i) / 6) + (i % 4 === 0 ? 0 : 1);
      box(ink, x - 1, top - 2, 3, end - top + 4);
    }
    for (let i = -w; i <= w; i++) {
      const x = 18 + i,
        top = y - 9 + Math.floor(Math.abs(i) / 2),
        end = y - Math.floor(Math.abs(i) / 6) + (i % 4 === 0 ? 0 : 1);
      box('#cf7114', x, top, 1, end - top + 1);
      if (i % 4) box(i > 6 ? sun : straw, x, top, 1, end - top);
      if (i % 4 === 1 || i % 4 === -2) box('#fff39c', x, top, 1, Math.max(1, end - top - 2));
    }
  }
  beam(12, 7, 11, -2, 1);
  beam(32, 33, 29, 0, 1);
  for (const x of [39, 52, 60]) post(x, 29, 10);
  // Golden field recedes to the right. Group the grain in alternating sheaves.
  for (let y = 0; y < 3; y++) {
    const start = 7 - y * 2,
      top = 31 + y * 9;
    box(ink, start - 2, top + 4, 56 - y * 4, 11);
    box('#a8590d', start, top + 4, 53 - y * 4, 10);
    for (let x = start; x < start + 50 - y * 4; x += 6) {
      const t = top + ((x + y) % 3);
      box('#dd8206', x, t + 3, 5, 9);
      box('#ffb309', x + 1, t + 1, 3, 9);
      const bend = Math.round(Math.sin((frame * 2 * Math.PI) / WIND_POSES + x / 12 + y));
      box(straw, x + 2 + bend, t, 2, 7);
      box('#fff295', x + 2 + bend, t, 1, 4);
      box(straw, x, t + 3, 2, 2);
      box(straw, x + 4, t + 2, 2, 3);
    }
  }
  beam(3, 59, 42, 0, 1);
  for (const x of [4, 17, 30, 43]) post(x, 55, 7);
  for (let i = 0; i < 4; i++) post(48 + 4 * i, 50 - i * 5, 8);
}

export function quarry(c: Pen, frame: number) {
  const { box, beam, post } = tools(c);
  function block(x: number, y: number, w: number, h: number) {
    const edge = Math.floor(w * 0.55);
    for (let k = 0; k < w; k++) {
      const top = y + Math.floor(Math.abs(k - edge) / 3);
      const base = y + h - Math.floor(Math.abs(k - edge) / 3);
      box(ink, x + k - 1, top - 2, 3, base - top + 4);
    }
    for (let k = 0; k < w; k++) {
      const slope = Math.floor(Math.abs(k - edge) / 3),
        top = y + slope;
      box(k < edge ? '#ce9d7f' : '#8a6360', x + k, top, 1, h - slope * 2);
      box(k < edge ? '#f0ba8e' : '#a67c71', x + k, top, 1, h - 2 - slope * 2);
      box('#ffdfac', x + k, top, 1, Math.max(1, Math.floor(w / 3) - 2 * slope));
      if (k < edge) box('#fff4cf', x + k, y + Math.floor(w / 3) - slope, 1, 1);
    }
  }
  block(14, 11, 17, 32);
  block(5, 17, 17, 29);
  block(26, 21, 14, 22);
  block(2, 30, 14, 22);
  block(13, 34, 16, 21);
  block(8, 48, 11, 12);
  block(21, 55, 9, 7);
  post(38, 24, 33);
  beam(38, 45, 16, -25, 1);
  const lift = frame;
  box(ink, 55, 17, 2, 18 - lift);
  beam(32, 27, 28, -13);
  beam(33, 49, 15, 0, 2);
  post(34, 50, 9);
  post(46, 50, 9);
  box(ink, 53, 28 - lift, 6, 5);
  box(straw, 54, 29 - lift, 3, 3);
  block(51, 33 - lift, 11, 11);
}

export function timber(c: Pen) {
  const { box, beam, post } = tools(c);
  post(22, 16, 32);
  post(56, 19, 33);
  beam(6, 40, 15, -17, 1);
  beam(42, 40, 14, -17, 1);
  beam(42, 40, -13, -15, 1);
  post(6, 26, 32);
  post(41, 29, 33);
  beam(5, 27, 37, 4);
  beam(5, 26, 14, -13, 1);
  beam(19, 13, 21, 17, 1);
  beam(42, 5, 19, 14, 1);
  // The nearer gable exposes the stacked ends of the logs.
  for (let i = 0; i < 5; i++) {
    const x = 1 + i * 4,
      y = 25 - i * 3;
    beam(x, y, 20, -8, 2);
  }
  for (let i = 0; i < 6; i++) {
    const x = 19 + i * 4,
      y = 13 + i * 3;
    beam(x, y, 22, -8, 2);
  }
  beam(17, 11, 24, -8, 1);
  for (let row = 0; row < 3; row++) {
    for (let n = 0; n < 3 - row; n++) {
      const x = 13 + n * 8 + row * 4,
        y = 57 - row * 7;
      beam(x, y, 10, -5, 3);
      box(ink, x - 4, y - 2, 9, 5);
      box(ink, x - 2, y - 4, 5, 9);
      box('#ffcd78', x - 3, y - 2, 7, 5);
      box('#ffcd78', x - 2, y - 3, 5, 7);
      box('#d48647', x - 1, y - 1, 3, 3);
    }
  }
  post(49, 54, 7);
  post(59, 52, 7);
  beam(46, 54, 17, -3, 2);
}

export function palm(c: Pen) {
  const { box } = tools(c);
  for (let j = 0; j < 7; j++) {
    const x = 27 + Math.floor((j * j) / 17),
      y = 57 - j * 6;
    box(ink, x - 2, y - 2, 11, 9);
    box(bark, x, y, 7, 5);
    box(wood, x, y, 5, 4);
    box(sun, x + 1, y, 2, 3);
  }
  const dark = '#15351b';
  // Paired, arching fronds, drawn back to front.
  for (const [reach, rise, drop] of [
    [19, 15, -8],
    [28, 11, 1],
    [27, 6, 13],
    [18, 2, 20],
  ] as const) {
    for (const side of [-1, 1]) {
      for (let pass = 0; pass < 2; pass++) {
        for (let k = 0; k < reach; k++) {
          const t = k / reach;
          const x = 32 + side * k,
            y = 23 + Math.round(drop * t - rise * 4 * t * (1 - t)) + side;
          const h = 3 + Math.round(4 * Math.sin(Math.PI * t));
          if (!pass) box(dark, x - 2, y - 2, 5, h + 4);
          else {
            box('#34732a', x, y, 1, h);
            box('#74a832', x, y, 1, h - (k % 6 === 0 ? 3 : 1));
            box(side === -1 ? '#c1e640' : '#a2d033', x, y, 1, k % 6 === 0 ? 1 : 3);
          }
        }
      }
    }
  }
  for (const [x, y] of [
    [25, 28],
    [35, 27],
    [30, 32],
  ] as const) {
    box(ink, x - 1, y, 7, 8);
    box(ink, x, y - 2, 5, 12);
    box('#e16a08', x, y, 5, 7);
    box('#ffbc08', x + 1, y - 1, 3, 7);
    box('#ffec59', x + 1, y, 2, 4);
  }
}
