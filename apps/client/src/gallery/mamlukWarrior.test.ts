import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { mamlukize, type Pixels } from './mamlukWarrior.ts';

// Minimal decoder for the pack's 8-bit RGBA, non-interlaced PNGs.
function readPng(path: string): Pixels {
  const file = readFileSync(path);
  let width = 0,
    height = 0;
  const chunks: Buffer[] = [];
  for (let at = 8; at < file.length;) {
    const length = file.readUInt32BE(at);
    const type = file.toString('ascii', at + 4, at + 8);
    const body = file.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) throw new Error('Unsupported PNG ' + path);
    } else if (type === 'IDAT') chunks.push(body);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const data = new Uint8ClampedArray(width * height * 4);
  const stride = width * 4;
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x] ?? 0;
      const a = x >= 4 ? (data[y * stride + x - 4] ?? 0) : 0;
      const b = y > 0 ? (data[(y - 1) * stride + x] ?? 0) : 0;
      const c = x >= 4 && y > 0 ? (data[(y - 1) * stride + x - 4] ?? 0) : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a),
        pb = Math.abs(p - b),
        pc = Math.abs(p - c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter ?? 0] ?? 0;
      data[y * stride + x] = (v + pred) & 255;
    }
  }
  return { data, width, height };
}

const sheet = (faction: string) =>
  readPng(`${__dirname}/../../public/assets/ts/Units/${faction} Units/Warrior/Warrior_Run.png`);
const count = (p: Pixels, x0: number, test: (c: number, a: number) => boolean) => {
  let n = 0;
  for (let y = 0; y < p.height; y++)
    for (let x = x0; x < x0 + 192; x++) {
      const i = (y * p.width + x) * 4;
      const c = ((p.data[i] ?? 0) << 16) | ((p.data[i + 1] ?? 0) << 8) | (p.data[i + 2] ?? 0);
      if (test(c, p.data[i + 3] ?? 0)) n++;
    }
  return n;
};

describe.each(['Blue', 'Red', 'Yellow', 'Purple'])('Mamluk warrior (%s)', (faction) => {
  const blue = sheet('Blue');
  const before = sheet(faction);
  const after = mamlukize(blue, before);
  it('replaces the kite shield, cream helm and green blade in every frame', () => {
    for (let f = 0; f < blue.width / 192; f++) {
      const x0 = f * 192;
      expect(count(after, x0, (c, a) => a === 255 && c === 0xefe1ab)).toBe(0);
      expect(count(after, x0, (c, a) => a === 255 && [0xd4edc2, 0x9cbeaa, 0x688c8a].includes(c))).toBe(0);
      expect(count(after, x0, (c, a) => a === 255 && c === 0xf0bd4f)).toBeGreaterThan(20);
      expect(count(after, x0, (c, a) => a === 255 && c === 0xf6f9fc)).toBeGreaterThan(10);
    }
  });
  it('keeps the figure about the same size and leaves the ground shadow alone', () => {
    for (let f = 0; f < blue.width / 192; f++) {
      const solid = (p: Pixels) => count(p, f * 192, (_c, a) => a === 255);
      expect(solid(after) / solid(before)).toBeGreaterThan(0.7);
      expect(solid(after) / solid(before)).toBeLessThan(1.3);
      const shadow = (p: Pixels) => count(p, f * 192, (_c, a) => a > 0 && a < 255);
      expect(shadow(after)).toBe(shadow(before));
    }
  });
});
