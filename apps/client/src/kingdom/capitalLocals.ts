import { ellipse, pigment as p } from '../ui/sceneArt.ts';
import { line, polygon } from './capitalArt.ts';
import type { IsoPoint } from './capitalIso.ts';

export const LOCAL_WIDTH = 24;
export const LOCAL_HEIGHT = 32;
export type LocalRole = 'carrier' | 'yard';
type Pose = 'loaded' | 'walk' | 'work';
type Facing = 'near' | 'far';

const STEP_MS = 125;
const WORK_MS = 1100;
const WALK_MS_PER_CELL = 1050;

export function localRoute(role: LocalRole, col: number, row: number, span: number) {
  const [first, ...stops]: [IsoPoint, ...IsoPoint[]] =
    role === 'carrier'
      ? [
          [1.29, -0.87],
          [1.29, -1.31],
          [-1.29, -1.31],
          [-1.29, 1.36],
          [0.04, 1.36],
          [0.04, span * 0.49 + 0.17],
        ]
      : [
          [-span * 0.4, span * 0.49],
          [span * 0.54, span * 0.49],
          [span * 0.54, span * 0.27],
        ];
  const start: IsoPoint = [col + first[0], row + first[1]];
  let from = start;
  const legs = stops.map(([x, y]) => {
    const to: IsoPoint = [col + x, row + y];
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const leg = { from, dx, dy, duration: Math.hypot(dx, dy) * WALK_MS_PER_CELL };
    from = to;
    return leg;
  });
  return { start, finish: from, legs, journey: legs.reduce((sum, leg) => sum + leg.duration, 0) };
}

export function localPose(
  role: LocalRole,
  route: ReturnType<typeof localRoute>,
  time: number,
  still: boolean,
) {
  const { start, finish, legs, journey } = route;
  if (still) return { point: finish, facing: 'near' as const, flip: false, pose: 'work' as const, frame: 1 };
  const phase = time % (journey * 2 + WORK_MS * 2);
  if (phase >= journey && phase < journey + WORK_MS) {
    const frame = Math.floor((phase - journey) / (role === 'yard' ? 210 : 360));
    return {
      point: finish,
      facing: 'near' as const,
      flip: role === 'carrier',
      pose: 'work' as const,
      frame: role === 'yard' ? ([0, 1, 2, 1, 0, 1][frame] ?? 1) : Math.min(2, frame),
    };
  }
  const outbound = phase < journey;
  const walking = outbound ? phase : phase - journey - WORK_MS;
  let remaining = outbound ? walking : journey - walking;
  if (remaining <= 0 && !outbound) {
    return {
      point: start,
      facing: 'near' as const,
      flip: false,
      pose: role === 'carrier' ? ('loaded' as const) : ('walk' as const),
      frame: 0,
    };
  }
  for (const leg of legs) {
    if (remaining <= leg.duration) {
      const t = remaining / leg.duration;
      const direction = outbound ? 1 : -1;
      return {
        point: [leg.from[0] + leg.dx * t, leg.from[1] + leg.dy * t] as const,
        facing: direction * (leg.dx + leg.dy) >= 0 ? ('near' as const) : ('far' as const),
        flip: direction * (leg.dx - leg.dy) < 0,
        pose: outbound && role === 'carrier' ? ('loaded' as const) : ('walk' as const),
        frame: Math.floor(walking / STEP_MS) % 4,
      };
    }
    remaining -= leg.duration;
  }
  return { point: finish, facing: 'near' as const, flip: false, pose: 'work' as const, frame: 0 };
}

export const LOCAL_FRAMES: readonly { role: LocalRole; pose: Pose; facing: Facing; frame: number }[] = (
  ['carrier', 'yard'] as const
).flatMap((role) => [
  ...(['near', 'far'] as const).flatMap((facing) =>
    (role === 'carrier' ? (['loaded', 'walk'] as const) : (['walk'] as const)).flatMap((pose) =>
      [0, 1, 2, 3].map((frame) => ({ role, pose, facing, frame })),
    ),
  ),
  ...[0, 1, 2].map((frame) => ({ role, pose: 'work' as const, facing: 'near' as const, frame })),
]);

export const localFrame = (role: LocalRole, pose: Pose, facing: Facing, frame: number) =>
  `${role}-${pose}-${facing}-${frame}`;

export function paintLocal(
  c: CanvasRenderingContext2D,
  { role, pose, facing, frame }: (typeof LOCAL_FRAMES)[number],
) {
  const working = pose === 'work';
  const near = facing === 'near';
  const loaded = pose === 'loaded' || (working && role === 'carrier' && frame === 0);
  const stride = working ? 0 : ([-3, 0, 3, 0][frame] ?? 0);
  const bend = working && frame !== 0 ? 3 : 0;
  const lift = frame % 2 === 0 && !working ? 1 : 0;
  const cloth = role === 'carrier' ? p.rust : p.olive;
  c.save();
  c.globalAlpha = 0.28;
  ellipse(c, p.umber, 3, 1, 7.1, 2.6);
  c.restore();
  line(c, p.night, 2, [
    [-2, -8],
    [-2, -3],
    [-2 - stride, lift - 1],
  ]);
  line(c, p.walnut, 2.1, [
    [2, -8],
    [2 + stride * 0.46, -4],
    [3 + stride, 0],
  ]);
  polygon(
    c,
    cloth,
    [
      [-4, -15 + bend],
      [1 + bend, -17 + bend],
      [4 + bend, -13 + bend],
      [4, -6],
      [-4, -8],
    ],
    0.7,
  );
  line(c, p.walnut, 1.2, [
    [-3, -10],
    [4, -9],
  ]);
  const hand = 5 + (working ? frame * 1.8 : -stride * 0.37);
  line(c, p.stone, 1.8, [
    [near ? 3 : -3, -15 + bend],
    [hand - 2, -12 + bend],
    [hand, -11 + bend],
  ]);
  ellipse(c, near ? p.adobe : p.shadow, 1.5 + bend, -19 + bend, 3.4, 4.2);
  ellipse(c, role === 'carrier' ? p.parchment : p.wheat, 1 + bend, -22 + bend, 4.3, 2.7);
  if (near) ellipse(c, p.ink, 3.9 + bend, -19.2 + bend, 0.55, 0.55);
  if (loaded) {
    ellipse(c, p.wood, -5, -16, 5.8, 6.7);
    ellipse(c, p.wheat, -6, -17, 4.3, 5.6);
    line(c, p.sand, 1.1, [
      [-7, -22],
      [-4, -19],
    ]);
  } else if (working && role === 'carrier') {
    ellipse(c, p.umber, 8, -1, 3.6, 2);
    ellipse(c, p.wheat, 8, -4, 3.4, 3.6);
  }
  if (role === 'yard') {
    line(c, p.walnut, 1.3, [
      [hand - 1, -16 + bend],
      [hand * 0.83 + 1, -2],
    ]);
    line(c, p.wheat, 2.1, [
      [hand * 0.83 - 1, -1],
      [hand * 0.83 + 3, -2],
    ]);
  }
}
