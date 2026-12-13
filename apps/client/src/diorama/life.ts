import { WALK_POSES, WIND_POSES } from './motion.ts';
/** Original pixel frames for the riverbank. All coordinates are native texture pixels. */
const ink = '#381d19';
const dye: Record<string, string> = {
  X: ink,
  H: '#713818',
  L: '#c07936',
  O: '#ed9d3c',
  G: '#ffca22',
  Y: '#fff58a',
  W: '#fff9df',
  C: '#ffe0ae',
  T: '#d59b73',
  S: '#ffba6b',
  R: '#dc7437',
  B: '#19396c',
  b: '#2863a3',
};
const porter = [
  '.....XXXXXXXX',
  '....XWWWWWWCCXX',
  '...XWWWWWWCCWWCX',
  '..XWWWCCCTWWWWCX',
  '..XWCCCTWWWWCCCX',
  '..XCCWWWWCCTTTXX',
  '..XTWWCCCXXXXXX',
  '...XTCXXRSSSSX',
  '....XXHRSXSXSX',
  '....XRRSSXSXSX',
  '.....XRSSSSSSX..XXXXX',
  '......XRRRSSX.XXGYGGGX',
  '.....XbXXXXX.XGYGGYOGX',
  '....XbWWXBBXXGGOGGGGGX',
  '...XbbWCWXBXHOOOOOOLHX',
  '...XbBCWWCXRXLOLLOLHX',
  '...XBBTCCSSSXLLHLHLHX',
  '...XXXWWCCTTXHLLLHHX',
  '....XCWWWWCCXXXXXXX',
  '...XCTCCCCCTTX',
  '....XXXXXXXXX',
];

function boot(c: CanvasRenderingContext2D, x: number, y: number, front: boolean): void {
  c.fillStyle = ink;
  c.fillRect(x, y, 4, 4);
  c.fillRect(x + 1, y + 1, 5, 3);
  c.fillStyle = front ? '#975026' : '#66351f';
  c.fillRect(x + 1, y, 2, 3);
  c.fillRect(x + 2, y + 2, 3, 1);
}

/** 24 × 24. Planted feet trade places during the two passing poses. */
export function worker(c: CanvasRenderingContext2D, frame: number): void {
  const phase = (frame * 2 * Math.PI) / WALK_POSES;
  const stride = Math.round(2.8 * Math.cos(phase));
  const lift = Math.round(2 * Math.sin(phase));
  c.save();
  boot(c, 7 + stride, 20 + Math.min(0, lift), false);
  boot(c, 7 - stride, 20 - Math.max(0, lift), true);
  porter.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const color = dye[row.charAt(x)];
      if (!color) continue;
      c.fillStyle = color;
      c.fillRect(x, y, 1, 1);
    }
  });
  c.restore();
}

/** 48 × 48. A lateen sail fills outward between a fixed yard and a fixed tack. */
export function boat(c: CanvasRenderingContext2D, frame: number): void {
  const wind = Math.sin((frame * 2 * Math.PI) / WIND_POSES);
  const foamShift = Math.round(1.5 + 1.5 * wind);
  c.save();
  function strip(x: number, y: number, length: number, color: string, h = 1): void {
    c.fillStyle = color;
    c.fillRect(x, y, length, h);
  }
  const foam = '#dcf8f0',
    water = '#65dfdb';
  strip(7, 39, 33, '#116679', 3);
  strip(13, 42, 19, '#116679', 2);
  strip(1 + foamShift, 38, 9, water);
  strip(8 + foamShift, 42, 12, foam);
  strip(21 + foamShift, 43, 9, water);
  strip(32 + foamShift, 41, 6, foam);
  strip(39, 37 - Math.round(wind), 6, foam, 2);
  strip(3, 35 + Math.round(wind), 3, foam);
  strip(29, 3, 5, ink, 31);
  strip(30, 4, 2, '#ae6128', 28);
  strip(30, 5, 1, '#ffce6d', 26);
  strip(28, 2, 7, ink, 4);
  strip(30, 3, 3, '#fcba48', 2);
  strip(34, 1, 4, ink, 4);
  strip(35, 2, 2, '#e39540', 2);
  // Scanlines trace the curved leading edge. Keep a folded ochre hem by the mast.
  for (let y = 4; y <= 30; y++) {
    const t = (y - 4) / 26;
    const billow = Math.sin(Math.PI * t);
    const left = Math.round(33 - 27 * t - (5 + wind) * billow);
    const right = Math.round(36 - 6 * t - 3 * billow);
    strip(left, y, right - left, ink);
    if (y < 6 || y === 30) continue;
    const w = right - left - 3;
    strip(left + 2, y, w, '#eeb676');
    if (w > 3) strip(left + 2, y, w - 2, '#ffe4a7');
    if (w > 6) strip(left + 2, y, Math.floor((w - 4) * 0.74), '#fff4cc');
    if (y > 19) strip(right - 4, y, 1, '#d39351');
  }
  // Upturned bow, stepped gunwale and a narrow stripe catching sunlight.
  strip(16, 30, 18, ink, 4);
  strip(18, 31, 10, '#8e461e', 2);
  strip(19, 31, 6, '#d77b2d');
  for (let x = 5; x <= 41; x++) {
    const lift = Math.floor(Math.max(0, x - 24) ** 2 / 43);
    const y = 33 - lift;
    const bottom = 41 - Math.floor(Math.max(0, 15 - x) ** 2 / 21) - Math.floor(Math.max(0, x - 27) ** 2 / 22);
    strip(x, y, 1, ink, bottom - y);
    if (x < 7 || x > 39) continue;
    strip(x, y + 1, 1, '#88431e', bottom - y - 3);
    strip(x, y + 1, 1, x < 23 ? '#ffcf74' : '#eca045', 2);
    strip(x, y + 3, 1, '#b86221');
  }
  c.restore();
}
