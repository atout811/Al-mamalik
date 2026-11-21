import Phaser from 'phaser';
import {
  isUnitId,
  UNITS,
  wavesFromMap,
  type ApproachSide,
  type AttackDraft,
  type ScoutSnapshot,
  type TargetPriority,
  type UnitCounts,
  type UnitId,
} from '@mamalik/shared';
import type { Block, CustomCtx } from '../ui/panel/blocks.ts';

const unitName = (id: string) => (isUnitId(id) ? UNITS[id].nameAr : id);
const SIDE_NAMES: Record<ApproachSide, string> = { N: 'شمال', E: 'شرق', S: 'جنوب', W: 'غرب' };
const PRIORITIES: readonly { id: TargetPriority; nameAr: string }[] = [
  { id: 'gate', nameAr: 'البوابة' },
  { id: 'weakest_wall', nameAr: 'أضعف سور' },
  { id: 'towers', nameAr: 'الأبراج' },
];
const RETREATS = [0, 0.25, 0.5, 0.75] as const;
const MAX_WAVE = 3;
const FILL: Record<string, number> = {
  wall_wood: 0xa07a45,
  wall_stone: 0x9a9a92,
  gate: 0xd6ab4f,
  tower: 0xc8c0ae,
  moat: 0x4f86a8,
};

/** The picker's state. `waveOf` is the wave number of each unit type (all 0 = one wave). */
export interface PlannerState {
  side: ApproachSide;
  waveOf: Partial<Record<UnitId, number>>;
  priority: TargetPriority;
  retreat: number;
}
export const initialPlanner = (): PlannerState => ({ side: 'S', waveOf: {}, priority: 'gate', retreat: 0 });

/** Planner state → the draft `buildAttackPlan` turns into the plan the march command carries. */
export const draftFromPlanner = (s: PlannerState, known: boolean): AttackDraft =>
  known
    ? {
        side: s.side,
        waves: wavesFromMap(s.waveOf),
        targetPriority: s.priority,
        ...(s.retreat > 0 ? { retreatLossShare: s.retreat } : {}),
      }
    : { side: s.side, waves: [] };

const CELL = 10;
const PAD = 34;
const SIZE = 20 * CELL + PAD * 2;
const MAP_SCALE = 1.2;

/** The target as last seen, drawn in the scene: tap an arrow to choose the side the army comes from. */
function drawPlan(
  ctx: CustomCtx,
  snapshot: ScoutSnapshot | null,
  side: ApproachSide,
  pick: (s: ApproachSide) => void,
) {
  const { scene, parent, w } = ctx;
  const k = Math.min(MAP_SCALE, (w - 8) / SIZE);
  const ox = (w - SIZE * k) / 2;
  const g = scene.add.graphics();
  parent.add(g);
  const X = (v: number) => ox + v * k;
  const Y = (v: number) => v * k;
  g.fillStyle(0x1b1410, 0.55).fillRect(X(PAD), Y(PAD), 20 * CELL * k, 20 * CELL * k);
  g.lineStyle(2, 0xd6ab4f, 1).strokeRect(X(PAD), Y(PAD), 20 * CELL * k, 20 * CELL * k);
  if (snapshot) {
    for (const p of snapshot.pieces) {
      g.fillStyle(FILL[p.kind] ?? 0x888888, 1).fillRect(
        X(PAD + p.col * CELL),
        Y(PAD + p.row * CELL),
        CELL * k,
        CELL * k,
      );
    }
  }
  const mid = SIZE / 2;
  const tri = (s: ApproachSide, pts: number[]) => {
    const t = scene.add.triangle(
      0,
      0,
      X(pts[0] as number),
      Y(pts[1] as number),
      X(pts[2] as number),
      Y(pts[3] as number),
      X(pts[4] as number),
      Y(pts[5] as number),
      side === s ? 0xf2c14e : 0x7a6a50,
    );
    t.setOrigin(0, 0).setStrokeStyle(2, 0x1b1410);
    // Triangle geometry is relative to the shape's own box; use a padded rectangle as the touch area.
    t.setInteractive(
      new Phaser.Geom.Rectangle(
        Math.min(X(pts[0] as number), X(pts[2] as number), X(pts[4] as number)) - 8,
        Math.min(Y(pts[1] as number), Y(pts[3] as number), Y(pts[5] as number)) - 8,
        Math.abs(
          Math.max(X(pts[0] as number), X(pts[2] as number), X(pts[4] as number)) -
            Math.min(X(pts[0] as number), X(pts[2] as number), X(pts[4] as number)),
        ) + 16,
        Math.abs(
          Math.max(Y(pts[1] as number), Y(pts[3] as number), Y(pts[5] as number)) -
            Math.min(Y(pts[1] as number), Y(pts[3] as number), Y(pts[5] as number)),
        ) + 16,
      ),
      Phaser.Geom.Rectangle.Contains,
    );
    t.on('pointerup', () => {
      if (!ctx.scrolled()) pick(s);
    });
    parent.add(t);
  };
  tri('N', [mid - 14, PAD - 6, mid + 14, PAD - 6, mid, PAD - 26]);
  tri('S', [mid - 14, SIZE - PAD + 6, mid + 14, SIZE - PAD + 6, mid, SIZE - PAD + 26]);
  tri('W', [PAD - 6, mid - 14, PAD - 6, mid + 14, PAD - 26, mid]);
  tri('E', [SIZE - PAD + 6, mid - 14, SIZE - PAD + 6, mid + 14, SIZE - PAD + 26, mid]);
}

/** Draw the attack: the target as last seen, side arrows, wave order, target priority, retreat share. */
export function plannerBlocks(
  snapshot: ScoutSnapshot | null,
  army: UnitCounts,
  value: PlannerState,
  onChange: (next: PlannerState) => void,
): Block[] {
  const ids = (Object.keys(army) as UnitId[]).filter((u) => (army[u] ?? 0) > 0);
  const set = (patch: Partial<PlannerState>) => onChange({ ...value, ...patch });
  const cycle = (u: UnitId) => {
    const next = ((value.waveOf[u] ?? 0) + 1) % MAX_WAVE;
    set({ waveOf: { ...value.waveOf, [u]: next } });
  };
  const out: Block[] = [
    {
      k: 'custom',
      h: Math.round(SIZE * MAP_SCALE) + 6,
      sig: `${value.side}|${snapshot?.seenAt ?? 'none'}`,
      draw: (ctx) => drawPlan(ctx, snapshot, value.side, (side) => set({ side })),
    },
    {
      k: 'text',
      tone: 'muted',
      size: 14,
      text: snapshot
        ? `آخر مرة شفناها: ${new Date(snapshot.seenAt).toLocaleString('ar-EG-u-nu-latn')}`
        : 'مفيش كشف للعاصمة دي. تقدر تختار الجهة بس (الشمال فوق والشرق يمين).',
    },
    { k: 'text', text: `الجهة: ${SIDE_NAMES[value.side]}` },
  ];
  if (snapshot) {
    const waveCount = Math.max(1, ...ids.map((u) => (value.waveOf[u] ?? 0) + 1));
    out.push({ k: 'text', text: 'اضغط على الوحدة لتغيير موجتها:', tone: 'muted', size: 14 });
    for (let w = 0; w < waveCount + (waveCount < MAX_WAVE ? 1 : 0); w++) {
      const here = ids.filter((u) => (value.waveOf[u] ?? 0) === w);
      out.push({ k: 'text', text: `موجة ${w + 1}`, size: 16 });
      if (here.length > 0)
        out.push({
          k: 'chips',
          items: here.map((u) => ({ label: `${unitName(u)} ${army[u]}`, on: true, onTap: () => cycle(u) })),
        });
    }
    out.push(
      { k: 'text', text: 'الهدف الأول:', size: 15, tone: 'muted' },
      {
        k: 'chips',
        items: PRIORITIES.map((p) => ({
          label: p.nameAr,
          on: value.priority === p.id,
          onTap: () => set({ priority: p.id }),
        })),
      },
      { k: 'text', text: 'الانسحاب:', size: 15, tone: 'muted' },
      {
        k: 'chips',
        items: RETREATS.map((r) => ({
          label: r === 0 ? 'قاتل للنهاية' : `انسحب عند خسارة ${Math.round(r * 100)}%`,
          on: value.retreat === r,
          onTap: () => set({ retreat: r }),
        })),
      },
    );
  }
  return out;
}
