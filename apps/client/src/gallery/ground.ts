import { palm } from '../diorama/sites.ts';

/** Bake once into a 240 × 160 texture. The procession's baseline is y=121. */
export function drawGround(c: CanvasRenderingContext2D): void {
  c.save();
  c.imageSmoothingEnabled = false;
  let seed = 251;
  function pick(limit: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * limit);
  }
  function box(color: string, x: number, y: number, w = 1, h = 1) {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), w, h);
  }
  function patch(color: string, x: number, y: number, rx: number, ry: number) {
    for (let j = -ry; j <= ry; j++) {
      const d = Math.round(rx * Math.sqrt(1 - (j / (ry + 0.25)) ** 2));
      box(color, x - d, y + j, 2 * d + 1);
    }
  }

  box('#9cc044', 0, 0, 240, 160);
  for (let i = 0; i < 140; i++) {
    patch(i % 2 ? '#98bb40' : '#a1c447', pick(240), 54 + pick(106), 4 + pick(12), 2 + pick(5));
  }

  // The two shores catch different amounts of light around the bend.
  function bank(x: number) {
    return Math.round(55 + 4 * Math.sin(x / 25) + 1.6 * Math.sin(x / 7) + Math.cos(x / 3));
  }
  for (let x = 0; x < 240; x++) {
    const y = bank(x);
    box('#8daf35', x, y, 1, 5);
    box('#ebbc61', x, y, 1, 3 + pick(2));
    box('#ffe69a', x, y, 1, 2);
    box('#96ecd0', x, 0, 1, y + pick(2));
    box('#30cebb', x, 0, 1, y - 1 - pick(2));
    box('#09b3af', x, 0, 1, y - 5 + Math.round(Math.sin(x / 8)));
    box('#00989e', x, 0, 1, y - 11 + Math.round(2 * Math.sin(x / 12)));
  }
  for (let i = 0; i < 85; i++) {
    const x = pick(240);
    const y = bank(x) - 4 - pick(30);
    box(i % 3 ? '#38cdc7' : '#007f91', x, y, 2 + pick(8));
    if (i % 7 === 0) box('#d5fff0', x + 3, y - 1, 3 + pick(3));
  }
  for (const [x, y] of [
    [87, 41],
    [94, 38],
    [98, 42],
    [164, 39],
    [171, 36],
  ] as const) {
    patch('#09696e', x, y + 1, 4, 2);
    patch('#79ab2e', x, y, 4, 2);
    box('#ccdf55', x - 2, y - 1, 4);
    box('#09696e', x + 2, y, 3);
  }
  for (const x of [39, 49, 73, 149, 187, 198]) {
    const y = bank(x) + 5;
    patch('#608e30', x + 2, y, 8, 2);
    for (let j = -6; j <= 6; j += 3) {
      const h = 14 - Math.abs(j) + pick(4);
      const lean = Math.sign(j);
      const bend = Math.floor(h / 2);
      box('#254d32', x + j - lean - 1, y - bend, 3, bend);
      box('#5e912a', x + j - lean, y - bend, 1, bend - 1);
      box('#254d32', x + j - 1, y - h, 3, h - bend + 1);
      box('#a5c73e', x + j, y - h, 1, h - bend);
      box('#396931', x + j + lean, y - h - 3, 2, 5);
      if (Math.abs(j) <= 3) {
        box('#8e511f', x + j + lean - 1, y - h - 3, 3, 6);
        box('#ffb41f', x + j + lean - 1, y - h - 3, 2, 5);
        box('#fff497', x + j + lean - 1, y - h - 3, 1, 4);
      }
    }
  }

  // Keep the middle band of sand quiet under the moving feet.
  // Match both borders to still grass. The 108..136 strip loops every 240 pixels.
  box('#9cc044', 0, 107, 240, 31);
  for (let x = 0; x < 240; x++) {
    const a = (2 * Math.PI * x) / 240;
    const top = 114 + Math.round(1.3 * Math.sin(3 * a) + Math.sin(10 * a)) + pick(2);
    const bottom = 131 + Math.round(1.5 * Math.sin(2 * a) + Math.cos(8 * a)) + pick(2);
    box('#b5ad46', x, top - 1, 1, bottom - top + 2);
    box('#e6ad55', x, top, 1, bottom - top);
    box('#f4c973', x, top + 1 + pick(2), 1, bottom - top - 3 - pick(2));
  }
  for (let i = 0; i < 120; i++) {
    box(i % 2 ? '#e9b35f' : '#ffdd8e', pick(240), i % 3 ? 116 + pick(4) : 127 + pick(5), 1 + pick(4));
  }

  function tuft(x: number, y: number) {
    box('#72962c', x - 3, y, 7);
    for (const j of [-3, 0, 3]) {
      const h = j ? 3 : 5;
      box('#47752c', x + j, y - h, 2, h);
      box('#bcd73b', x + j - Math.sign(j), y - h, 2, h - 1);
      box('#e0ea5b', x + j, y - h, 2, 2);
    }
  }
  for (let i = 0; i < 75; i++) {
    const x = pick(240);
    const y = 67 + pick(39);
    box('#8aae37', x, y, 3);
    box('#b7d34d', x - 1, y - 1, 2);
    if (i % 6 === 0) tuft(x, y);
  }

  // Reuse the region's date palm. Rasterise at native size before scaling to retain crisp leaves.
  const stamp = c.canvas.ownerDocument.createElement('canvas');
  stamp.width = stamp.height = 64;
  const pen = stamp.getContext('2d');
  if (pen) {
    palm(pen);
    for (const [x, y, size] of [
      [208, 77, 42],
      [21, 84, 58],
      [228, 93, 60],
      [4, 95, 40],
    ] as const) {
      patch('#5e8428', x + 7, y - 2, 17, 5);
      patch('#406a27', x + 2, y - 1, 10, 3);
      c.drawImage(stamp, x - size / 2, y - size, size, size);
    }
  }

  function flowers(x: number, y: number) {
    patch('#64862b', x + 2, y, 10, 2);
    for (const j of [0, -6, 5]) {
      const top = y - (j ? 4 : 9);
      patch('#2d5922', x + j, top + 1, 5, 4);
      patch('#699525', x + j - 1, top, 4, 3);
      box('#b7d943', x + j - 3, top - 2, 3, 2);
      box('#d95570', x + j, top - 4, 3, 5);
      box('#ff8795', x + j - 1, top - 3, 5, 3);
      box('#ffef97', x + j, top - 3, 2, 2);
    }
  }
  flowers(18, 99);
  flowers(223, 105);
  for (const x of [0, 29, 48, 81, 103, 140, 172, 202, 236]) tuft(x, 143 + pick(16));
  flowers(12, 153);
  flowers(37, 160);
  flowers(197, 156);
  flowers(222, 160);
  c.restore();
}
