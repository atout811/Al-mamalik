import { guardPose, runningStep, type GuardMove } from './guardMotion.ts';
import { footAt } from './soldiers.ts';

// Three-quarter portrait. The brow and cheek are deliberately asymmetric.
const head = [
  '.........xx',
  '........xYGx',
  '........xGOx',
  '......xxMGGMxx',
  '.....xWMmYYmmmxx',
  '....xWMmmGGOmmnxx',
  '...xWMMmmGGOmnnnx',
  '..xxWWMMMYYMMnnnxx',
  '.xWWWWCCCGGGCCCWWWx',
  'xWWCCCCTGYYGTTCCWWx',
  'xCCTTWWWGbbGWWWCCTx',
  '.xWWCCbbbGGbbCCTTx',
  '..xTTnnxxxxTTxxxx',
  '..xnnhRSSSSSSSSRx',
  '..xnmhSxxxxRSSxxx',
  '..xnnRSWCxxSSCWxx',
  '..xnmRSSSSSSCSSRx',
  '..xnnHRRRSSTTRRRx',
  '...xnhHRRxxxxhhhx',
  '...xnmhxxxRSSRhxx',
  '....xnhhhxxxxxhhx',
  '.....xxhhhhhhhhx',
  '.......xxhhhhxx',
  '.........xxxx',
];
const torso = [
  '.....xxxxxxxxxxxxxxxx',
  '...xxccbbbGGbbddddddxx',
  '..xccbbbbGYYGddddddDnnx',
  '.xcbdddddbGGbbDDDnnmMMx',
  'xGGGGOODDbbbbddnnMMMMmx',
  'xMWMMmmGGGGGGOOOMmmnmnx',
  'xnmmmmmnmMMmnmMMmnmnnx',
  '.xnnnnnmnmmnmnmmnmnmnx',
  '..xDbbnnMMmnmMMmnmmnx',
  '..xDbbnnmmnmnmmnmnmnx',
  '...xDbHhhhhGGGGhhhhhx',
  '...xDbRRHHGYbbYGHHHHx',
  '...xDbhhhhOGGGGOhhhhx',
  '..xDdbbmmmbbbbmmmmnnnx',
  '..xDdbbnmnGbbGnmnmnnnx',
  '.xDddbbmmmGbbGmmmmmnnnx',
  '.xDdbbbnnnGddGnnnnnnnnx',
  'xDdbbGGGGGGddGGGGGGGGOx',
  'xDDdddhhhxGOOGxhhhhhhx',
  '.xxxxx....xxxx.xxxxxx',
];
const shield = [
  '......xxxxxxx',
  '....xxYGGGGOOxx',
  '...xYGGxxxxxxGOx',
  '..xYGxccbbbbdxGOx',
  '.xYGxcbbbbbbddxGOx',
  '.xGxcbGbbGbbbGdxOx',
  'xYGxbbbbGYGbbddxGOx',
  'xGxbbbbGYWYGbdddxOx',
  'xGxbbGGYWMWYGGddxOx',
  'xGxbGYYWMmMWYYGdxOx',
  'xGxbbGGYWMWYGGddxOx',
  'xGxbbbbGYWYGbdddxOx',
  'xOGxbbbbGYGbbddxOOx',
  '.xOxdbGbbGbbbGdxOx',
  '.xOGxddbbbbbddxGOx',
  '..xOGxdddddddxGOx',
  '...xOGGxxxxxxGOx',
  '....xxOGGGGOOxx',
  '......xxxxxxx',
];
const blade = [
  '..............xx',
  '.............xWx',
  '.............xWx',
  '............xWWx',
  '............xWMx',
  '...........xWWMx',
  '...........xWWMx',
  '..........xWWMmx',
  '.........xWWMMx',
  '........xWWMMmx',
  '.......xWWMMmx',
  '......xWWMMmx',
  '.....xWWMMmx',
  '....xWWMMmx',
  '...xWWMMmx',
  'xx.xWMMmx',
  'xYGxMMmx',
  'xOGGxmx',
  '.xxGGx.xx',
  '..xHGGGYx',
  '.xHHxxGGx',
  'xSSSRxxx',
  'xRRRHx',
  '.xxxx',
];
const boot = [
  'xxxxxxxx',
  'xRRHHHHx',
  'xGGOOOOx',
  'xRHhhhhx',
  'xRHhhhhxx',
  'xRRHHHHHHxx',
  'xHHRRRRRHHHx',
  'xxxxxxxxxxxx',
];
export function drawGuard(
  c: CanvasRenderingContext2D,
  color: string,
  phase: number,
  move: GuardMove = 'walk',
) {
  const n = parseInt(color.slice(1), 16);
  const shade = (v: number) =>
    'rgb(' +
    [16, 8, 0].map((s) => Math.round(((n >> s) & 255) * (1 - Math.abs(v)) + 255 * Math.max(0, v))).join(',') +
    ')';
  const palette: Record<string, string> = {
    x: '#261a24',
    h: '#45252a',
    H: '#71312b',
    R: '#b65d36',
    S: '#f5a15c',
    T: '#d7864d',
    C: '#ffdc9a',
    W: '#fffbea',
    M: '#bbd7de',
    m: '#6a889f',
    n: '#394762',
    Y: '#fff5a0',
    G: '#ffc442',
    O: '#bb6b25',
    c: shade(0.36),
    b: color,
    d: shade(-0.3),
    D: shade(-0.59),
  };
  function box(x: number, y: number, w: number, h: number, k: string) {
    const dye = palette[k];
    if (!dye) return;
    c.fillStyle = dye;
    c.fillRect(Math.round(x), Math.round(y), w, h);
  }
  function stamp(rows: string[], x: number, y: number) {
    rows.forEach((line, j) => {
      for (let i = 0; i < line.length; i++) box(x + i, y + j, 1, 1, line.charAt(i));
    });
  }
  // Stamp each rigid part about its own joint. Sample the grid backwards to keep outlines solid.
  function turn(rows: string[], x: number, y: number, cx: number, cy: number, r: number) {
    if (r === 0) {
      stamp(rows, x - cx, y - cy);
      return;
    }
    const co = Math.cos(r),
      si = Math.sin(r);
    const radius = Math.ceil(Math.hypot(Math.max(...rows.map((row) => row.length)), rows.length));
    for (let j = -radius; j <= radius; j++)
      for (let i = -radius; i <= radius; i++) {
        const row = rows[Math.round(cy + j * co - i * si)];
        const key = row?.[Math.round(cx + i * co + j * si)];
        if (key && key !== '.') box(x + i, y + j, 1, 1, key);
      }
  }
  function link(x: number, y: number, endX: number, endY: number, width: number, k: string) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(endX - x), Math.abs(endY - y))));
    for (let i = 0; i <= n; i++)
      box(x + ((endX - x) * i) / n - width / 2, y + ((endY - y) * i) / n - width / 2, width, width, k);
  }
  const a = phase * 2 * Math.PI;
  const m = guardPose(move, phase);
  const walk = move === 'walk';
  const sway = Math.cos(a - 0.24);
  const bob = m.dy;
  const lean = m.dx + (walk ? Math.round(0.72 * Math.sin(a)) : 0);
  const pivotX = 31 + lean,
    pivotY = 41 + bob;
  const joint = (dx: number, dy: number) =>
    [
      Math.round(pivotX + dx * Math.cos(m.tilt) - dy * Math.sin(m.tilt)),
      Math.round(pivotY + dx * Math.sin(m.tilt) + dy * Math.cos(m.tilt)),
    ] as const;
  const [shoulderX, shoulderY] = joint(-6, -16);
  for (let i = 0; i < 23; i++) {
    const flutter = Math.sin(a - i * 0.22) * i * (m.running ? 0.2 : walk ? 0.16 : 0.075);
    const y = Math.min(56, shoulderY + Math.round(i * (m.running ? 0.08 : walk ? 0.49 : 0.64) + flutter));
    const height = Math.min(58 - y, 19 - Math.floor(i * 0.48) - Math.max(0, i - 18));
    const x = shoulderX - i;
    box(x, y, 1, height, 'x');
    if (i === 22 || height < 4) continue;
    box(x, y + 1, 1, height - 2, 'D');
    box(x, y + 1, 1, Math.floor(height * 0.58), 'b');
    box(x, y + 1, 1, 2, 'c');
    box(x, y + height - 3, 1, 1, 'G');
  }
  for (const near of [false, true]) {
    const t = phase + (near ? 0 : 0.5);
    const step = walk
      ? footAt(false, t)
      : m.running
        ? runningStep(t, move === 'charge' ? 42 : 38)
        : { x: (near ? -5 : 6) + m.fall * (near ? 6 : 10), lift: 0 };
    const x = (near ? 26 : 28) + Math.round(step.x * (walk ? 1.25 : 1));
    const y = 50 - Math.round(step.lift * (walk ? 1.32 : 1));
    if (walk) {
      for (let j = 0; j < 9; j++) {
        const xx = Math.round(
          (near ? 25 : 29) + ((x - (near ? 25 : 29)) * j) / 8 + Math.sin((j * Math.PI) / 8) * step.lift * 0.8,
        );
        box(xx, y - 8 + j, 8, 2, 'x');
        box(xx + 1, y - 8 + j, 6, 1, near ? 'm' : 'n');
      }
    } else {
      const hip = pivotX + (near ? -4 : 4);
      const knee = (hip + x + 4) / 2 + step.lift * 0.85 + 2 + m.block * 2;
      const ky = Math.min(53, 46 + Math.round(bob * 0.6 - step.lift * 0.85));
      for (const w of [8, 6]) {
        const dye = w === 8 ? 'x' : near ? 'm' : 'n';
        link(hip, pivotY, knee, ky, w, dye);
        link(knee, ky, x + 4, y + 2, w, dye);
      }
    }
    stamp(boot, x, y);
  }
  const arm = Math.round(1.75 * sway);
  const lift = Math.round(1.2 * Math.cos(a - 0.45));
  const [sx, sy] = joint(7, -10);
  const [hx, hy] = joint(
    16 + (walk ? arm : m.running ? 3 * sway : 0) + m.strike * 6 - m.wind * 7 - m.fall * 13,
    -7 +
      (walk ? lift : m.running ? 3 * Math.sin(a) : Math.sin(a)) +
      -m.strike * 4 -
      m.wind * 12 -
      m.block * 6,
  );
  link(sx, sy, hx, hy, 8, 'x');
  link(sx, sy, hx, hy, 6, 'b');
  stamp(['xYGGGx', 'xGMMmx', 'xGnnmx', 'xGMMmx', 'xGnnmx', 'xOOOGx'], hx - 6, hy - 3);
  turn(
    blade,
    hx,
    hy,
    1,
    21,
    (move === 'charge' ? 0.91 : m.running ? 0.31 + 0.21 * sway : 0) -
      m.wind * 1.06 +
      m.strike * 1.23 -
      m.block * 0.56 -
      m.hit * 0.7 +
      m.fall * 1.0,
  );
  turn(torso, pivotX, pivotY, 11, 15, m.tilt);
  const [neckX, neckY] = joint(3, -15);
  turn(head, neckX, neckY, 10, 21, m.tilt * 0.76 - m.fall * 0.34);
  const [bx, by] = joint(
    -9 - (walk ? arm : m.running ? 3 * sway : 0) + m.block * 22 - m.recoil * 5 - m.strike * 2,
    -6 - (walk ? lift : 0) - m.block * 5 - m.fall * 7,
  );
  turn(shield, bx, Math.min(49, by), 9, 9, 0);
}
