import { WIND_POSES } from './motion.ts';
/** Original 128 px citadel. The gate meets the approach at (64,125). */
export function castle(c: CanvasRenderingContext2D, frame: number): void {
  const ink = '#381e19',
    umber = '#784125',
    shade = '#b76e36',
    ochre = '#e99d4e',
    sand = '#ffc975',
    sun = '#ffe39e',
    light = '#fff3c9';
  const navy = '#102b59',
    blue = '#2055aa',
    sky = '#4984da',
    gold = '#ffce29';
  function rect(color: string, x: number, y: number, w = 1, h = 1) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function oval(color: string, x: number, y: number, w: number, h = w) {
    for (let i = -h; i <= h; i++) {
      const r = Math.round(w * Math.sqrt(1 - (i / (h + 0.2)) ** 2));
      rect(color, x - r, y + i, 2 * r + 1);
    }
  }
  function diamond(x: number, y: number, r: number) {
    for (let i = -r; i <= r; i++) {
      const d = r - Math.abs(i);
      rect(gold, x - d, y + i, 2 * d + 1);
    }
  }
  function bead(x: number, y: number, r: number) {
    oval(ink, x, y, r + 1);
    oval('#c3720e', x, y, r);
    oval(gold, x - 1, y - 1, r - 1);
    rect(light, x - 1, y - 2, 1, 2);
  }
  function block(x: number, y: number, w: number, h: number) {
    rect(ink, x - 1, y - 1, w + 2, h + 2);
    rect(shade, x, y, w, h);
    rect(sand, x, y, w - 3, h - 1);
    rect(sun, x, y, 2, h - 1);
    rect(light, x, y, w - 1);
    for (let j = 6; j < h - 1; j += 6) {
      rect(ochre, x + 1, y + j, w - 4);
      for (let i = j % 12 ? 4 : 8; i < w - 3; i += 10) rect(ochre, x + i, y + j - 5, 1, 5);
    }
  }
  function windowAt(x: number, y: number) {
    rect(ochre, x - 2, y + 1, 5, 7);
    rect(ink, x - 2, y + 2, 5, 5);
    rect(ink, x - 1, y + 1, 3);
    rect(ink, x, y);
    rect(light, x - 2, y + 8, 5);
  }
  // Stepped outer walls seen behind the main hall.
  for (const x of [18, 84]) {
    block(x, 38, 26, 72);
    block(x + 2, 34, 7, 6);
    block(x + 16, 32, 7, 8);
    rect(umber, x + 1, 43, 24, 13);
    block(x + 5, 47, 17, 52);
    windowAt(x + 10, 51);
    windowAt(x + 17, 51);
    windowAt(x + 13, 92);
  }
  block(43, 34, 42, 45);
  for (const x of [49, 64, 79]) {
    windowAt(x, 46);
    for (let i = 0; i < 4; i++) rect(shade, x + (i % 2), 48 + i);
    rect(sun, x - 4, 42, 1, 13);
  }
  // Dome with a stepped gold lattice and reflected light.
  oval(umber, 64, 38, 22, 5);
  oval(sun, 64, 37, 22, 5);
  for (let y = 15; y <= 40; y++) {
    const r = Math.round(21 * Math.sqrt(1 - ((y - 33) / 18.4) ** 2));
    rect(ink, 63 - r, y, 2 * r + 3);
    for (let u = -r; u <= r; u++) {
      const t = y - 28;
      if (y > 37 && Math.abs(u) > (40 - y) * 6 + 4) continue;
      const lit = (u + 8) ** 2 + (t + 4) ** 2;
      const tone = lit < 24 ? '#72a1ef' : lit < 115 ? sky : u > 15 || y > 36 ? navy : blue;
      const braid = (u + t - 7) % 14 === 0 || (u - t - 7) % 14 === 0 || Math.abs(u) + Math.abs(t) === 3;
      rect(braid ? gold : tone, 64 + u, y);
    }
  }
  rect(ink, 60, 41, 9);
  bead(64, 13, 4);
  bead(64, 8, 3);
  bead(64, 4, 2);

  // The gold emblem stays clear as the fly ripples.
  rect(ink, 86, 11, 4, 36);
  rect(shade, 87, 12, 2, 34);
  rect(sun, 87, 12, 1, 34);
  bead(88, 11, 3);
  for (let i = 0; i < 23; i++) {
    const y = 14 + Math.round((Math.sin(i * 0.28 - (frame * Math.PI * 2) / WIND_POSES) * i) / 19);
    const notch = Math.max(0, i - 16);
    rect(ink, 90 + i, y, 1, 14);
    rect(i < 2 || i === 22 ? navy : blue, 90 + i, y + 1, 1, 12);
    if (notch) {
      rect(ink, 90 + i, y + 7 - notch, 1, 2 * notch);
      c.clearRect(90 + i, y + 8 - notch, 1, 2 * notch - 2);
    }
  }
  diamond(97, 21, 4);
  block(41, 59, 46, 58);
  for (let x = 41; x <= 81; x += 10) block(x, 55, 6, 6);
  rect(sun, 41, 60, 46, 3);
  rect(shade, 41, 63, 46);
  for (let x = 48; x <= 81; x += 11) windowAt(x, 66);
  rect(blue, 44, 76, 41, 14);
  for (let x = 46; x <= 82; x += 6) diamond(x, 79, 2);

  // Two curved flanking towers. Their mosaic bands follow the wall.
  for (const x of [17, 111]) {
    for (let dx = -14; dx <= 14; dx++) {
      const d = Math.abs(dx);
      const y = 65 + Math.round(Math.sqrt(1 - (dx / 14) ** 2) * 5);
      rect(ink, x + dx, y, 1, 48);
      if (d === 14) continue;
      const face = dx > 10 ? shade : dx > 6 ? ochre : dx < -5 ? sun : sand;
      rect(face, x + dx, y, 1, 46);
      for (let j = 16; j < 46; j += 7) {
        rect(dx > 6 ? shade : ochre, x + dx, y + j);
        if ((dx + j) % 9 === 0) rect(ochre, x + dx, y + j - 5, 1, 5);
      }
      rect(light, x + dx, y + 9);
      rect(dx > 9 ? navy : blue, x + dx, y + 10, 1, 6);
      const tip = 2 - Math.abs(((dx + 15) % 6) - 3);
      if (tip >= 0) rect(gold, x + dx, y + 13 - tip, 1, 2 * tip + 1);
    }
    oval(ink, x, 70, 15, 8);
    oval(sun, x, 70, 14, 7);
    oval(umber, x, 69, 11, 4);
    for (const dx of [-12, -6, 0, 6, 12]) {
      const dy = Math.round((dx * dx) / 27);
      block(x + dx - 2, 61 + dy, 5, 5);
      block(x + dx - 2, 73 - dy, 5, 5);
    }
    windowAt(x, 94);
  }
  // Alternating stone voussoirs above a double oak door.
  for (let i = -19; i <= 19; i++) {
    const top = 81 + Math.round(18 - Math.sqrt(18 ** 2 - Math.min(18, Math.abs(i)) ** 2));
    rect(ink, 64 + i, top, 1, 118 - top);
    if (Math.abs(i) === 19) continue;
    rect(sun, 64 + i, top + 1, 1, 116 - top);
    for (let j = top + 3; j < 117; j++) {
      const course =
        j < 100
          ? Math.floor(((Math.atan2(i, 100 - j) + Math.PI / 2) * 9) / Math.PI)
          : Math.floor((j - 100) / 5);
      rect(course % 2 === 0 ? blue : sun, 64 + i, j);
    }
    if (Math.abs(i) > 12) continue;
    const arch = 90 + Math.round(10 * (i / 12) ** 2);
    rect(ink, 64 + i, arch, 1, 117 - arch);
    if (i !== 0 && Math.abs(i) < 12) {
      rect(i % 4 === 0 ? umber : shade, 64 + i, arch + 2, 1, 114 - arch);
      if (i % 4 === 1 || i % 4 === -3) rect(ochre, 64 + i, arch + 6, 1, 109 - arch);
    }
  }
  for (const x of [59, 69]) {
    bead(x, 106, 3);
    oval(gold, x, 106, 3);
    oval(umber, x, 106, 1);
    rect(light, x - 2, 104, 2);
  }
  for (let j = 0; j < 3; j++) block(51 - j * 2, 118 + j * 3, 26 + j * 4, 2);
  // Flowering shrubs and jars at the entrance.
  for (const s of [-1, 1]) {
    const x = 64 + 33 * s;
    oval('#253419', x, 113, 10, 8);
    for (const [a, b] of [
      [-6, 1],
      [-4, -4],
      [0, 2],
      [1, -6],
      [6, -1],
      [5, 4],
      [-3, 5],
    ] as const) {
      oval('#47762a', x + a, 113 + b, 3);
      oval('#93b933', x + a - 1, 112 + b, 1);
      if (b < 3) {
        oval('#e44c75', x + a, 112 + b, 2);
        rect('#ffc2b0', x + a - 1, 111 + b, 2, 2);
      }
    }
    const jar = 64 + 24 * s;
    oval(ink, jar, 116, 5, 6);
    oval(shade, jar, 116, 4, 5);
    oval(sand, jar - 1, 115, 3);
    rect(sun, jar - 3, 114, 2, 2);
    oval(ink, jar, 110, 4, 2);
    rect(sand, jar - 3, 109, 7, 3);
    rect(ink, jar - 2, 109, 5, 2);
  }
}
