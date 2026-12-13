import { guardPose, runningStep } from './guardMotion.ts';
import { horsePose, gallopFoot, smooth, type Move } from './horseMotion.ts';
/** Side-on 64px study. Feet meet the baseline at (32, 58). The scene owns shadows. */
export function stride(mounted: boolean): number {
  return mounted ? 28 : 20;
}

// Contact occupies exactly half a turn. During swing the foot eases forward,
// with the toe clearing the ground before the next heel strike.
export function footAt(mounted: boolean, phase: number) {
  const t = phase - Math.floor(phase);
  const length = stride(mounted);
  const u = Math.max(0, 2 * t - 1);
  return {
    x: length * (0.25 - t + u * u * (3 - 2 * u)),
    lift: (mounted ? 5 : 3) * Math.sin(u * Math.PI) ** 2,
  };
}

const helmet = [
  '..........xx',
  '.........xYGx',
  '.........xGOx',
  '........xxGOxx',
  '......xxWWGYCCxx',
  '.....xWWCbGObbbcxx',
  '....xWCCbbGObbbddx',
  '...xWCbbbYGGOdddddxx',
  '..xWbbbbbbGOdddxWWCx',
  '.xxbbbddddxxWWWCCCTx',
  'xWWWWWCCCCCCCTTTTxx',
  'xWCCCCCTTxxxxxxxxx',
  '.xTTxxxRRSSSSSSSSx',
  '..xxHHRSSxxSSSSxxx',
  '..xHHRSSSxxSSSSxxx',
  '..xdRSSSSxxSSSSxxx',
  '..xddRRSSSSSSSSSSx',
  '..xdddRRSSSSSSSSRx',
  '...xxddHRRRRRRRRx',
  '.....xxxxxxxxxxx',
];
const coat = [
  '....xxxxxxxxxxxx',
  '..xxccbbbbbbbbddxx',
  '.xcbbbbbdddddddddDx',
  'xbbbddddddGGGGOODDx',
  'xbdddddDDDDDDDDDTTx',
  'xddDCWWWWWWWGGCTTx',
  'xDDDCWWWWWGGGCTTTx',
  '...xCTCCGGGCCCTTx',
  '...xHHHHHGGGHHHHx',
  '..xOWTTWWWWWCCCTTx',
  '..xbWTWWWWWWCCCTTx',
  '.xbbTCWWWWWWCCTTTTx',
  '.xbdGGGGGGGGGGGGOOx',
  'xdddDbbbbbbbbbbbbdx',
  'xxxxxxxxxxxxxxxxxxx',
];
const buckler = [
  '....xxxxxxx',
  '..xxYYGGGGOxx',
  '.xYGxxxxxxxGOx',
  '.xGxccccbbbxOx',
  'xYxbcbGbbbdDxOx',
  'xGxbbGGGbbddxOx',
  'xGxbGGYYGbbdxOx',
  'xGxGGGYGOGGdxOx',
  'xGxbbGOOGdddxOx',
  'xOxbbdGOddddxHx',
  'xOxdddOddddDxHx',
  '.xOxddddDDDxHx',
  '.xOOxxxxxxxOHx',
  '..xxOOOOOOHxx',
  '....xxxxxxx',
];
const sabre = [
  '..............xx',
  '.............xWx',
  '.............xWx',
  '............xWWx',
  '............xWMx',
  '...........xWWMx',
  '..........xWWMx',
  '.........xWWMMx',
  '........xWWMMx',
  '.......xWWMMx',
  '......xWWMMx',
  '.xx..xWWMMx',
  'xYGxxWWMMx',
  'xOGGxWMMx',
  '.xOGGxMx',
  '..xOGGx',
  '.xxHxOGx',
  'xSSHxxGOx',
  'xRSRx.xx',
  'xHRx',
];
// Cream folds over a fluted steel cap. The rider keeps his own silhouette at map scale.
const riderHead = [
  '..........xx',
  '.........xYGx',
  '.........xGOx',
  '........xxGOxx',
  '......xxMWYGMMxx',
  '.....xMWMcGGbMMdx',
  '....xWMccGYYGbbddx',
  '...xWWcccGOGGddddxx',
  '..xxWWWWWCCGGCCCCWWx',
  '.xWWCCCCWWYGOWWWWCCx',
  '.xCCTTWWWGGYGGCCCTx',
  '..xTTCCbbddGGdddxx',
  '...xxHHxRSSSGSSSSx',
  '...xHHRSSSxxxSSxx',
  '...xHHRSSSSxxSSSxx',
  '...xdHHRSSSSSSSSSx',
  '...xddHHRRHHHHHHx',
  '....xddHHHHSSSRHx',
  '.....xxHHhhHHHHHx',
  '.......xxHHHHHHx',
  '.........xxxxxx',
];
const horseHead = [
  '...xx....xx',
  '...xLx..xLx',
  '..xxRLxxxHx',
  '.xHHHHLLLLxx',
  'xHHHHLLOOGGLx',
  'xHHHLLLGGGGLx',
  'xHHLLLGLxxxWHx',
  'xHLLLGLRxxWLLx',
  'xLLLGLRRRRRLLLx',
  'xLLGLRRRRRRRLGLx',
  'xRRGGLRRRRRRGLLLx',
  'xRRRGGLRRRRGLLxLx',
  'xRRHHGGOOOGRRRRHx',
  'xRHHHHxxxxHHHHHx',
  'xHHHHHx...xxxxx',
  'xHHHHHx',
];
const barrel = [
  '...............................xxx',
  '..............................xHHHx',
  '.............................xHHHHHx',
  '............................xHhHLLLHx',
  '...........................xHhHLLLRRHx',
  '..........................xHHHLLLRRRHx',
  '.....xxxxxxxxxxxxxxxxxxxxxxHHLLLRRRRHx',
  '...xxLLLLLLLLLLLLLLLLLLLLLLLLLLRRRRRHx',
  '..xLLLSSSSLLLLLLLLLLLLLLLLLLLRRRRRRHx',
  '.xLLSSLLLLLLLLLLLLLLLLLLLLLLRRRRRRRHx',
  '.xLSLLLLLLLLLLLLLLLLLLLLLLLRRRRRRRHx',
  'xLLLLLLLLLLLLLLLLLLLLLLLLLRRRRRRRRHx',
  'xLLLLLLLLLLLLLLLLLLLLLLLLRRRRRRRRHx',
  'xLLLLLLLRRRRRRRRRRRRRRRRRRRRRRRRRHx',
  'xRLLLLLRRRRRRRRRRRRRRRRRRRRRRRRRRHx',
  'xRRLLLRRRRRRRRRRRRRRRRRRRRRRRRRRHx',
  '.xRRRRRRRRRRRRRRRRRRRRRRRRRRRRRHx',
  '.xHRRRRRRRRRRRRRRRRRRRRRRRRRRRHx',
  '..xHHHRRRRRRRRRRRRRRRRRRRRHHHHx',
  '...xHHHHHHHHHHHHHHHHHHHHHHHHHx',
  '....xxxxxxxxxxxxxxxxxxxxxxxxx',
];
const saddle = [
  '..xxxxxxxxxxxxxxxxxxx',
  '.xHLLLLLLLLLLLLLLLRHHx',
  '.xHHHHHHHHHHHHHHHHHHHx',
  'xYGGGGGGGGGGGGGGGGGGOx',
  'xGcccccccccccccccccbOx',
  'xGbbGbbbbbbbbbbbGbbdOx',
  'xGbGYGbbbbbbbbbGYGbdOx',
  'xGbbGbbbbbbbbbbbGbbdOx',
  'xGbbbbbbGGGGbbbbbbddOx',
  'xGbbbbbbGYYGbbbbbbddOx',
  '.xGddddddGGdddddddOOx',
  '..xGGdddddddddddOOxx',
  '...xxGGdddddddOOxx',
  '.....xxGGdddOOxx',
  '.......xxGOOxx',
  '.........xxx',
];

const turban = [
  '......xxxxxxxxx',
  '....xxWWWWWWCCCxxx',
  '..xxWWWWCCCCTTTTCCxx',
  '.xWWWWCCCTTTCCWWWWWxx',
  'xWWCCCTTCCWWWWWWCCCCx',
  'xCCTTCCWWWWWWCCCCCTTx',
  'xTTWWWWWWCCCCCTTTbbbx',
  'xWWWWWCCCCTTbbbbbddx',
  '.xCCCCTTbbbbbbbbddx',
  '..xTTbbbbbddddddxx',
  '...xxxxxxxxxxxxx',
];
const hood = [
  '............xxxxxx',
  '........xxxxccbbcxx',
  '.....xxxccbbbbbbbdxx',
  '...xxccbbbbbbbdGGGGx',
  '..xcbbbbbbbdGGGddxxx',
  '.xcbbbbbbdGGddxxx',
  '.xbbbbbbdGddxx',
  'xbbbbbbdGddx',
  'xbbbbbdGddx',
  'xbbbbbdGddx',
  '.xbbbdGddx',
  '.xbbbdGdddx',
  '..xbbbdGddx',
  '..xddbbddddxx',
  '...xddddddDDxx',
  '...xxDDDDDxxxx',
];
const ironCap = [
  '.......xxxxxxx',
  '.....xxWWWWMMMxx',
  '....xWWWWMMMMMddx',
  '...xWWWMMMMMdddddxx',
  '..xWWMMMMMddddddDDx',
  '..xMMMMMddddddDDDDx',
  '.xxxxxxxxxxxxxxxxxxx',
  'xccccccbbbbbbbbbbbdx',
  'xbbbGGbbbbbbbbbdddx',
  '.xddGGdddddddddDDx',
  '..xxxxxxxxxxxxxxx',
];
const pouch = [
  '..xxxxxxxxxx',
  '.xLLLLRRRRHHx',
  'xLSSSSSSLLRRHx',
  'xLLLRRRRRRRRHx',
  'xRRRRxxxxHHHHx',
  'xHxxxYGGOxxxHx',
  'xLLLRxOOxRRRHx',
  'xLRRRxxxxRRHHx',
  'xRRRRRRRHHHHHx',
  '.xHHHHHHHHHHx',
  '..xxxxxxxxxx',
];
const shield = [
  'xxxxxxxxxxxxxxxx',
  'xYGGGGGGGGGGGGOx',
  'xGccccccbbbbbdOx',
  'xGcbbbbbbbbbbdOx',
  'xGbbbbGGbbbbbDOx',
  'xGbbbGYYGbbbbDOx',
  'xGbbGYYYYGbbbDOx',
  'xGbbbGYYGbbbdDOx',
  'xGbbbbGGbbdddDOx',
  'xGbbbbbbbddddDOx',
  'xGdbbbbbddddDDOx',
  'xGdddddddddDDDOx',
  '.xGdddddddDDDOx',
  '.xGdddddDDDDDOx',
  '..xGddDDDDDDOx',
  '...xGDDDDDDOx',
  '....xGGDDOOx',
  '.....xxGOxx',
  '.......xx',
];
const flask = [
  '...xxxxxx',
  '...xCTTTx',
  '..xxGGGOxx',
  '..xWCCCTTx',
  '...xWCCx',
  '..xxWWCxx',
  '.xWWWWWCCx',
  'xWWaaaWWCCx',
  'xWaWaaaaaCx',
  'xWaaaaaaaCx',
  'xWaaaaaaveCx',
  '.xaaaaaveex',
  '..xvvvveex',
  '...xxxxxx',
];
const bow = [
  '...xx',
  '..xGYx',
  '..xOGxx',
  '...xHLxx',
  '...xHxLxx',
  '...xHxxLx',
  '...xH.xRLx',
  '...xH.xRLx',
  '...xH..xRLx',
  '...xH..xRLx',
  '...xH...xRLx',
  '...xH...xRLx',
  '...xH...xGGx',
  '...xH...xOOx',
  '...xH...xHHx',
  '...xH...xHHx',
  '...xH...xGGx',
  '...xH...xRLx',
  '...xH...xRLx',
  '...xH..xRLx',
  '...xH..xRLx',
  '...xH.xRLx',
  '...xH.xRLx',
  '...xHxxLx',
  '...xHxLxx',
  '...xHLxx',
  '..xOGxx',
  '..xGYx',
  '...xx',
];
function tint(color: string, target: number, amount: number) {
  const n = parseInt(color.slice(1), 16);
  const rgb = [16, 8, 0].map((shift) => Math.round((1 - amount) * ((n >> shift) & 255) + amount * target));
  return 'rgb(' + rgb.join(',') + ')';
}

export type SoldierAction = Move | 'block' | 'shoot' | 'heal' | 'cast' | 'ready';
const drawnBow = bow.map((row, j) => (j >= 4 && j <= 24 ? row.slice(0, 3) + '..' + row.slice(5) : row));

export function drawSoldier(
  ctx: CanvasRenderingContext2D,
  mounted: boolean,
  color: string,
  phase: number,
  role: 'swordsman' | 'levy' | 'archer' | 'spearman' | 'healer' = 'swordsman',
  first = false,
  action?: SoldierAction,
): void {
  const paint: Record<string, string> = {
    x: '#351d20',
    h: '#57252a',
    H: '#783723',
    R: '#b35129',
    L: '#de7831',
    S: '#ffb865',
    W: '#fff9dd',
    C: '#ffdb9c',
    T: '#d39162',
    M: '#8db2c4',
    a: '#42e7ad',
    v: '#0a9886',
    e: '#116063',
    Y: '#fff597',
    G: '#ffcb2b',
    O: '#d27a1a',
    c: tint(color, 255, 0.37),
    b: color,
    d: tint(color, 12, 0.32),
    D: tint(color, 12, 0.56),
  };
  // Rasterize rotated costume pieces on the same pixel grid as the horse.
  // Inverse sampling avoids holes between adjacent pixels at diagonal angles.
  let tilt = 0,
    ox = 0,
    oy = 0,
    cos = 1,
    sin = 0;
  function orient(a: number, x: number, y: number, dx: number, dy: number) {
    tilt = a;
    cos = Math.cos(a);
    sin = Math.sin(a);
    ox = dx - x * cos + y * sin;
    oy = dy - x * sin - y * cos;
  }
  function box(x: number, y: number, w: number, h: number, key: string) {
    // Loose cloth settles on the same ground line as the boots.
    const dye = paint[key];
    if (!dye) return;
    ctx.fillStyle = dye;
    if (!tilt) {
      ctx.fillRect(Math.round(x + ox), Math.round(y + oy), w, h);
      return;
    }
    x = Math.round(x);
    y = Math.round(y);
    const tx = ox + x * cos - y * sin,
      ty = oy + x * sin + y * cos;
    const left = Math.floor(tx + Math.min(0, w * cos) + Math.min(0, -h * sin));
    const right = Math.ceil(tx + Math.max(0, w * cos) + Math.max(0, -h * sin));
    const up = Math.floor(ty + Math.min(0, w * sin) + Math.min(0, h * cos));
    const down = Math.ceil(ty + Math.max(0, w * sin) + Math.max(0, h * cos));
    for (let j = up; j < down; j++)
      for (let i = left; i < right; i++) {
        const a = i + 0.5 - tx,
          b = j + 0.5 - ty;
        const u = a * cos + b * sin,
          v = b * cos - a * sin;
        if (u >= 0 && u < w && v >= 0 && v < h) ctx.fillRect(i, mounted ? j : Math.min(57, j), 1, 1);
      }
  }
  function stamp(rows: string[], x: number, y: number) {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) box(x + i, y + j, 1, 1, row.charAt(i));
    });
  }
  function limb(x: number, y: number, toX: number, toY: number, w: number, shade: string) {
    const steps = Math.ceil(Math.max(Math.abs(toX - x), Math.abs(toY - y), 1));
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      box(x + u * (toX - x), y + u * (toY - y), w, 2, shade);
    }
  }
  const angle = 2 * Math.PI * phase;
  const swing = Math.cos(angle);
  const bob = Math.round(Math.cos(2 * angle));
  const extra = action === 'ready' || action === 'cast' || action === 'heal' || action === 'shoot';
  const motion = mounted && action && !extra && action !== 'block' ? horsePose(action, phase) : undefined;
  const footMotion =
    !mounted && action && action !== 'walk'
      ? guardPose(extra ? 'idle' : action === 'trot' ? 'run' : action, phase)
      : undefined;
  const gather =
    action === 'ready' || action === 'cast' || action === 'heal' || action === 'shoot'
      ? smooth(phase, 0, 0.36) - smooth(phase, 0.58, 0.95)
      : 0;
  const shoot = action === 'shoot' || (role === 'archer' && action === 'strike');
  const release = shoot ? smooth(phase, 0.08, 0.39) - smooth(phase, 0.44, 0.52) : 0;
  const heal = action === 'heal' || action === 'cast';
  const trot = mounted && !first;
  // Compression peaks at mid-stance. The rider follows the saddle a fraction later.
  const beat = angle * 2;
  const top = motion
    ? 3 + motion.rider
    : footMotion
      ? 17
      : trot
        ? 3 + Math.round(1.25 * Math.sin(beat - 0.55))
        : (mounted ? 4 : 17) + bob;
  ctx.save();
  if (mounted) {
    const base = 26 + (motion ? motion.body : trot ? Math.round(1.65 * Math.sin(beat)) : bob);
    // Diagonally opposite hooves share a beat in the trot.
    for (const near of [false, true]) {
      for (const fore of [false, true]) {
        const fold = motion?.fall ?? 0;
        const foot = motion?.running
          ? gallopFoot(phase, fore, near, action === 'charge' ? 54 : 50)
          : motion?.still
            ? { x: (near ? 1 : -1) * (3 + fold * 3), lift: 0 }
            : footAt(true, phase + (near ? 0 : 0.5) + (fore ? 0 : trot && action !== 'walk' ? 0.5 : 0.25));
        const root = fore ? 40 : 17;
        const x = root + Math.round(foot.x);
        const y = 55 - Math.round(foot.lift * (trot ? 1.35 : 1));
        const knee = root + Math.round(foot.x * 0.55 + (fore ? 1 : -1) * (1 + foot.lift * 0.7));
        const ky = 49 + Math.round(5 * fold) - Math.round(foot.lift * (trot ? 0.95 : 0.6));
        limb(root - 1, base + 15, knee, ky, 6, 'x');
        limb(knee + 1, ky, x + 1, y, 4, 'x');
        limb(root, base + 16, knee + 1, ky, 4, near ? 'R' : 'H');
        limb(knee + 2, ky, x + 2, y, 2, near ? 'L' : 'h');
        box(x, y, 6, 3, 'x');
        box(x + 1, y, 4, 1, near ? 'T' : 'H');
      }
      if (!near) {
        // Anchor the tail even at its widest swing.
        box(11, base + 8, 7, 5, 'x');
        box(12, base + 9, 6, 3, 'H');
        for (let i = 0; i < 19; i++) {
          if (base + 10 + i > 58) break;
          const tx = trot
            ? 10 - Math.round(7 * Math.sin(i * 0.083) + 1.7 * Math.sin(beat - i * 0.2))
            : 9 - Math.round(6 * Math.sin(i * 0.1) + 2 * Math.sin(angle - i * 0.16));
          box(tx, base + 8 + i, 6, 2, 'x');
          box(tx + 1, base + 8 + i, 3, 1, 'H');
        }
        stamp(barrel, 12, base);
      }
    }
    const nod = motion
      ? Math.round(Math.sin(angle - 0.6) * 1.5 + motion.fall * 8 - motion.hit * 3)
      : trot
        ? Math.round(1.3 * Math.sin(beat - 0.8))
        : Math.round(swing);
    if (trot) {
      for (let i = 0; i < 10; i++) {
        const x = 44 - i + Math.round(Math.cos(beat - i * 0.4));
        box(x - 3, base - 2 + i, 7, 3, 'x');
        box(x - 2, base - 2 + i, 4, 1, 'H');
      }
    }
    stamp(horseHead, 45, base - 4 + nod);
    if (trot) {
      stamp(['.xxxx', 'xYGGGx', 'xGbbOx', '.xGOx', '..xx'], 49, base + nod);
      // Scalloped barding follows the hindquarters.
      stamp(
        [
          '.xxxxxxxxxx',
          'xYGGGGGGGGG',
          'xGccbbbbbbb',
          'xGcbddbbddd',
          'xGbddGGbddd',
          'xGbdGYYGddd',
          'xGdddGGdddd',
          'xOddddddddD',
          '.xGGGOOGGGx',
          '..xxxGOxxx',
          '.....xx',
        ],
        13,
        base + 9,
      );
    }
    stamp(saddle, 19, base + 6);
    limb(36, base + 4, 51, base + 9 + (trot ? nod : 0), 1, 'x');
    if (motion) {
      orient(motion.lean, 31, base + 7, 31 - 16 * motion.fall, base + 7 + 5 * motion.fall);
    }
    stamp(coat, 22, top + 17);
    limb(27, base + 6, 31, base + 10, 6, 'x');
    limb(28, base + 6, 32, base + 10, 4, 'C');
    box(31, base + 10, 6, 7, 'x');
    box(32, base + 10, 4, 5, 'H');
    box(32, base + 10, 4, 1, 'G');
    box(32, base + 15, 8, 3, 'x');
    box(33, base + 15, 6, 1, 'R');
    box(32, base + 18, 6, 1, 'G');
  } else {
    for (const near of [false, true]) {
      const step = phase + (near ? 0 : 0.5);
      const foot = footMotion
        ? footMotion.running
          ? runningStep(step, action === 'charge' ? 42 : 38)
          : { x: (near ? -4 : 4) + (near ? 5 : 11) * footMotion.fall, lift: 0 }
        : footAt(false, step);
      const x = (near ? 27 : 30) + Math.round(foot.x),
        y = 53 - Math.round(foot.lift);
      if (footMotion) {
        const hip = (near ? 26 : 32) + footMotion.dx;
        const knee = Math.round((hip + x) / 2 + foot.lift * 0.83 + 2 + footMotion.block * 2);
        const ky = Math.min(54, 49 + Math.round(footMotion.dy * 0.45 - foot.lift * 0.8));
        for (const edge of [true, false]) {
          const offset = edge ? 0 : 1,
            width = edge ? 7 : 5,
            key = edge ? 'x' : near ? 'T' : 'H';
          limb(hip + offset, Math.min(53, 45 + footMotion.dy), knee + offset, ky, width, key);
          limb(knee + offset, ky, x + offset, y, width, key);
          // A folded leg is horizontal and needs vertical thickness as it settles.
          if (footMotion.fall > 0) {
            const thickness = Math.round(footMotion.fall * (edge ? 4 : 3));
            for (let k = 1; k <= thickness; k++) {
              limb(hip + offset, 53 - k, knee + offset, ky - k, width, key);
              limb(knee + offset, ky - k, x + offset, y - k, width, key);
            }
          }
        }
      } else {
        limb(near ? 26 : 32, top + 29, x, y, 7, 'x');
        limb(near ? 27 : 33, top + 29, x + 1, y, 5, near ? 'T' : 'H');
      }
      box(x, y - 1, 7, 6, 'x');
      box(x + 2, y + 2, 7, 3, 'x');
      box(x + 1, y, 5, 3, near ? 'R' : 'H');
      box(x + 1, y + 3, 7, 1, near ? 'H' : 'h');
    }
    if (footMotion) {
      const pivotY = 45 + footMotion.dy - 10 * footMotion.fall;
      orient(footMotion.tilt - 0.09 * gather, 31, 45, 31 + footMotion.dx, pivotY);
    }
    stamp(coat, 22, top + 17);
  }
  if (!mounted && role !== 'swordsman') {
    const m = footMotion;
    const strike = m?.strike ?? 0,
      wind = m?.wind ?? 0,
      block = m?.block ?? 0;
    const attack = shoot ? gather : heal ? gather : strike;
    const swingX = Math.round(swing * (m?.running ? 4 : m?.fall ? 0 : 2));
    const raise = heal
      ? gather * (action === 'heal' ? 10 : 6)
      : shoot
        ? gather * 4
        : action === 'ready'
          ? 5 * gather
          : 0;
    const lift = Math.round((m?.running ? 2.5 : 1.2) * Math.sin(angle + 0.3) - raise - 3 * wind - 2 * block);
    // Loose sash trails the shoulder.
    for (let i = 0; i < 15 - 12 * (m?.fall ?? 0); i++) {
      const y =
        top +
        17 +
        Math.round(
          i * (m?.running ? -0.18 : 0.2) + Math.sin(angle - i * 0.2) * i * (m?.running ? 0.28 : 0.18),
        );
      box(24 - i, y, 1, 6, 'x');
      box(24 - i, y + 1, 1, 4, 'b');
      box(24 - i, y + 1, 1, 1, 'c');
      box(24 - i, y + 4, 1, 1, 'd');
    }
    const arm =
      (role === 'spearman' ? Math.round(swing) : swingX) +
      Math.round(attack * (role === 'levy' ? 9 : 5) - wind * 3 + gather * 2);
    const packShift = footMotion ? swingX - Math.round(8 * footMotion.fall) : arm;
    limb(37, top + 23, 43 + arm, top + 22 + lift, 5, 'x');
    limb(37, top + 22, 43 + arm, top + 21 + lift, 4, 'b');
    stamp(helmet.slice(12), 21, top + 12);
    if (role === 'levy') {
      stamp(turban, 21, top + 2);
      stamp(pouch, 16 - packShift + Math.round(block * 19), top + 21 - lift - Math.round(block * 7));
      limb(29 - packShift, top + 21 - lift, 35, top + 20, 2, 'H');
      box(41 + arm, top + 21 + lift, 6, 6, 'x');
      box(42 + arm, top + 22 + lift, 4, 3, 'S');
      box(42 + arm, top + 25 + lift, 3, 1, 'R');
    } else if (role === 'spearman') {
      stamp(ironCap, 21, top + 3);
      const shieldX = 15 - packShift + Math.round(17 * block - 4 * (m?.recoil ?? 0));
      stamp(shield, shieldX, top + 16 + lift);
      const saved = [tilt, ox, oy] as const;
      const pole = 45 + arm;
      const tip = top - 14 + lift;
      const axis = top + 22 + lift;
      const pitch = 1.29 * strike + 0.78 * block + 0.34 * gather + (action === 'charge' ? 0.96 : 0);
      if (pitch) orient(tilt + pitch, pole, axis, ox + pole * cos - axis * sin, oy + pole * sin + axis * cos);
      box(pole - 1, tip + 8, 4, 43, 'x');
      box(pole, tip + 9, 2, 41, 'H');
      box(pole, tip + 9, 1, 40, 'L');
      stamp(
        [
          '...x',
          '..xWx',
          '..xWx',
          '.xWWMx',
          '.xWWMx',
          'xWWWMMx',
          'xWWMMMx',
          '.xWMMx',
          '..xxx',
          '.xYGGx',
          '.xGOOx',
          '..xxx',
        ],
        pole - 3,
        tip,
      );
      for (let i = 0; i < 14; i++) {
        const y = tip + 11 + Math.round(i * 0.23 + Math.sin(angle - i * 0.2) * i * 0.12);
        const h = 8 - Math.floor(i * 0.43);
        box(pole - 2 - i, y, 1, h, 'x');
        box(pole - 2 - i, y + 1, 1, h - 2, 'b');
        box(pole - 2 - i, y + 1, 1, 1, 'G');
      }
      orient(saved[0], 0, 0, saved[1], saved[2]);
      if (block) stamp(shield, shieldX, top + 16 + lift);
    } else if (role === 'archer') {
      const q = top + 8 - Math.round(1.6 * Math.sin(angle - 0.32));
      const quiverX = Math.round(14 * (m?.fall ?? 0));
      for (const i of [0, 4, 8]) {
        limb(quiverX + 8 + i, q - 2 + (i % 3), quiverX + 16 + i, q + 12, 2, 'x');
        stamp(['xxx', 'xWx', 'xWWx', '.xGx', '..xx'], quiverX + 6 + i, q - 4 + (i % 3));
      }
      limb(quiverX + 11, q + 6, quiverX + 20, q + 21, 10, 'x');
      limb(quiverX + 12, q + 7, quiverX + 20, q + 20, 8, 'R');
      limb(quiverX + 13, q + 7, quiverX + 21, q + 20, 2, 'L');
      box(quiverX + 11, q + 7, 10, 2, 'G');
      stamp(hood, 19, top + 3);
      if (shoot) {
        const bx = 38 + arm,
          by = top + 8 + lift,
          pull = bx + 3 - Math.round(10 * release);
        stamp(drawnBow, bx, by);
        limb(bx + 3, by + 3, pull, by + 14, 1, 'W');
        limb(pull, by + 14, bx + 3, by + 25, 1, 'W');
        if (phase > 0.09 && phase < 0.56) {
          const trail = pull + Math.round(18 * smooth(phase, 0.44, 0.56));
          box(trail, by + 13, 25, 2, 'h');
          box(trail, by + 13, 24, 1, 'C');
          stamp(['x', 'xWx', 'xMMx', 'xmx', 'x'], trail + 22, by + 11);
        }
        if (phase > 0.08 && phase < 0.72) stamp(['.xxxx', 'xSSSSx', 'xRRRRx', '.xxxx'], pull - 3, by + 12);
      } else stamp(bow, 38 + arm, top + 8 + lift);
      for (let i = 0; i < 8; i++) {
        const dy = top + 31 + lift + i;
        const dx = 42 + arm + Math.round(i * 0.45 * Math.sin(angle - i * 0.24));
        box(dx, dy, 3, 1, 'x');
        box(dx + 1, dy, 1, 1, i < 6 ? 'b' : 'G');
      }
    } else {
      stamp(turban, 21, top + 2);
      stamp(['...xxx', '..xYGx', '.xGGGOx', 'xGGaaGOx', 'xGOavGOx', '.xGOOOx', '..xxxx'], 32, top + 7);
      stamp(
        [
          'xx.........xxx',
          'xWWxxxxxxxWCx',
          'xWWWWWWWWWCx',
          '.xWWWWCCCCTx',
          '..xWWCCCTTx',
          '...xCCCTTx',
          '....xTTTx',
          '.....xxx',
        ],
        26,
        top + 17,
      );
      const kitY = top + 21 - (footMotion ? Math.round(Math.sin(angle)) : lift);
      stamp(pouch, 15 - packShift, kitY);
      box(19 - packShift, kitY + 3, 6, 4, 'W');
      box(21 - packShift, kitY + 2, 2, 6, 'v');
      box(19 - packShift, kitY + 4, 6, 2, 'v');
      stamp(flask, 43 + arm, top + 11 + lift);
      if (heal && phase > 0.15 && phase < 0.86) {
        for (let i = 0; i < 5; i++) {
          const t = (phase - 0.15) * 1.9 - i * 0.1;
          if (t <= 0 || t >= 0.84) continue;
          const x = 47 + arm + Math.round(9 * Math.sin(2.2 * i + t));
          const y = top + 10 + lift - Math.round(t * 15);
          const d = t > 0.63 ? 1 : 2;
          box(x - d, y, d * 2 + 1, 1, 'a');
          box(x, y - d, 1, d * 2 + 1, 'W');
        }
      }
    }
    box(34, top + 14, 2, 3, 'x');
    box(38, top + 14, 1, 3, 'x');
    if (role !== 'levy') {
      const hand = role === 'archer' ? 46 + arm : 43 + arm;
      stamp(['.xxxx', 'xSSSSx', 'xSSSSx', 'xRRRRx', '.xxxx'], hand, top + 21 + lift);
    }
    ctx.restore();
    return;
  }
  // Wind passes from shoulder to cape hem with a small delay.
  for (let i = 0; i < (trot ? 22 : 14); i++) {
    const dy =
      top +
      17 +
      (trot
        ? Math.round(-i * 0.12 + Math.sin(beat - i * 0.23) * i * 0.13)
        : Math.round(i * 0.35 + Math.sin(angle - i * 0.18) * i * 0.14));
    if (motion?.fall && i > 21 - 18 * motion.fall) continue;
    const h = trot ? 14 - Math.floor(i * 0.36) : 10 - Math.floor(i * 0.45);
    box(23 - i, dy, 1, h, 'x');
    if (trot && i === 21) continue;
    box(23 - i, dy + 1, 1, h - 2, 'd');
    box(23 - i, dy + 1, 1, trot ? 3 : 1, 'b');
    if (trot) box(23 - i, dy + 2, 1, 1, 'c');
    box(23 - i, dy + h - 2, 1, 1, 'G');
  }
  if (motion) {
    const handX = 43 + Math.round(7 * motion.strike - 3 * motion.wind);
    const handY = top + 24 + Math.round(3 * motion.strike - 11 * motion.wind);
    limb(36, top + 22, handX, handY, 5, 'x');
    limb(37, top + 22, handX, handY, 3, 'C');
    ctx.save();
    const saved = [tilt, ox, oy] as const;
    orient(tilt + motion.blade, 0, 0, ox + handX * cos - handY * sin, oy + handX * sin + handY * cos);

    stamp(sabre, -2, -18);
    orient(saved[0], 0, 0, saved[1], saved[2]);
    ctx.restore();
  }
  const arm = trot ? Math.round(Math.sin(beat - 0.6)) : mounted ? 0 : Math.round(swing * 2);
  if (!motion) {
    limb(37, top + 23, 42 + arm, top + 23, 4, 'x');
    limb(38, top + 22, 42 + arm, top + 22, 3, 'C');
    stamp(sabre, 40 + arm, top + 6 + Math.round(0.9 * Math.sin(angle + 0.3)));
  }
  stamp(trot ? riderHead : helmet, trot ? 23 : 21, top);
  stamp(buckler, (trot ? 18 : 16) - arm, top + (trot ? 19 : 18) + Math.round(0.6 * Math.cos(angle)));
  ctx.restore();
}
