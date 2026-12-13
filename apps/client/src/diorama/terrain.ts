/** Pixel coordinates of the river and footpaths are shared with moving objects. */
export function bank(y: number) {
  return Math.round(194 + 4 * Math.cos(y / 17) + 2 * Math.sin(y / 8) + Math.sin(y / 3));
}
export const junction = [99, 241] as const;
export const gate = [99, 190] as const;
export const field = [57, 289] as const;
export const yard = [140, 292] as const;

export function terrain(c: CanvasRenderingContext2D, height: number, offset: number) {
  let seed = 431;
  function roll(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  }
  function rect(color: string, x: number, y: number, w = 1, h = 1) {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), w, h);
  }
  function oval(color: string, x: number, y: number, rx: number, ry: number) {
    for (let i = -ry; i <= ry; i++) {
      const d = Math.round(rx * Math.sqrt(1 - (i * i) / (ry * ry)));
      rect(color, x - d, y + i, d * 2 + 1);
    }
  }
  c.translate(0, offset);
  const top = -offset,
    end = height - offset;
  rect('#9cc044', 0, top, 240, height);
  for (let i = 0; i < height * 2; i++) {
    const x = roll(205),
      y = top + roll(height);
    oval(i % 2 ? '#98bb40' : '#a1c447', x, y, 3 + roll(10), 2 + roll(5));
  }
  for (let i = 0; i < height; i++) {
    const x = roll(196),
      y = top + roll(height);
    rect('#88af36', x, y, 3);
    rect('#bbd655', x + 1, y - 1, 2);
    if (i % 4 === 0) {
      rect('#6d9932', x, y - 2, 1, 2);
      rect('#77a433', x + 2, y - 3, 1, 3);
      rect('#d3df59', x - 1, y - 3);
      rect('#bedb4e', x + 2, y - 4);
      if (i % 12 === 0) {
        rect('#f68177', x + 1, y - 4, 2, 2);
        rect('#fff1a5', x + 2, y - 4);
      }
    }
  }
  // Broken edges and a pale rim separate shallow water from the deeper channel.
  for (let y = top; y < end; y++) {
    const x = bank(y);
    rect('#eed67a', x - 3, y, 10);
    rect('#81e2bf', x, y, 10);
    rect('#27cbbb', x + 1 + roll(2), y, 14);
    rect('#09b3af', x + 6 + Math.round(2 * Math.cos(y / 7)), y, 42);
    rect('#00989e', x + 15 + Math.round(3 * Math.sin(y / 11)), y, 40);
  }
  for (let i = 0; i < height / 2; i++) {
    const y = top + roll(height),
      x = bank(y) + roll(43);
    rect(i % 3 ? '#55d7c9' : '#008f96', x, y, roll(6) + 1);
  }
  // Stamp the paths one layer at a time so the crossing has no seams.
  const links = [
    [junction, gate],
    [junction, field],
    [junction, yard],
    [junction, [84, end]],
    [junction, [191, 223]],
    [
      [56, 158],
      [37, 64],
    ],
    [
      [39, 71],
      [31, top],
    ],
  ] as const;
  for (const [r, color] of [
    [6, '#c7ad54'],
    [5, '#e9b75d'],
    [4, '#f4c973'],
  ] as const) {
    for (const [[x, y], [u, v]] of links) {
      for (let t = 0; t <= 120; t++) {
        const a = t / 120,
          b = 4 * Math.sin(Math.PI * a);
        const px = x + (u - x) * a + b,
          py = y + (v - y) * a;
        oval(color, px, py, r, r);
      }
    }
  }
  oval('#f4c973', junction[0], junction[1], 12, 8);
  for (const [[x, y], [u, v]] of links) {
    for (let i = 0; i < 24; i++) {
      const a = roll(100) / 100;
      rect(
        i % 2 ? '#e7b462' : '#ffdf8d',
        x + (u - x) * a + 4 * Math.sin(Math.PI * a) + roll(8) - 4,
        y + (v - y) * a,
        2,
      );
    }
  }
  for (let y = top + 21; y < end; y += 34 + roll(35)) {
    const x = bank(y) - 3;
    oval('#749d33', x, y, 5, 2);
    for (let j = -3; j <= 3; j += 2) {
      const h = 5 + roll(6);
      rect('#396536', x + j, y - h, 2, h);
      rect('#91b736', x + j, y - h, 1, h - 2);
      if (j !== 1) {
        rect('#be7524', x + j, y - h, 2, 4);
        rect('#ffd658', x + j, y - h, 1, 3);
      }
    }
  }
  for (const y of [126, 158, 318]) {
    const x = bank(y) + 10;
    oval('#086e74', x, y + 1, 4, 2);
    oval('#80af34', x, y, 4, 2);
    rect('#c8db55', x - 2, y - 1, 4);
  }
  // Timber landing.
  rect('#087e83', 192, 221, 22, 12);
  rect('#512f22', 186, 217, 28, 12);
  for (let i = 0; i < 6; i++) {
    const x = 187 + 4 * i;
    rect('#b96732', x, 218, 3, 10);
    rect('#e99b50', x, 218, 2, 9);
    rect('#ffcd76', x, 218, 3);
  }
  for (const x of [186, 210])
    for (const y of [215, 226]) {
      rect('#47271a', x, y, 5, 7);
      rect('#9d5028', x + 1, y, 3, 6);
      rect('#fec170', x + 1, y, 3, 2);
    }
}
