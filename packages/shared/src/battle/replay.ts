/**
 * What the arena replay needs (step 6): the battle's report and its log. Shared by the participants' route
 * (`GET /battles/:id`) and the public share link (`/shared/:token`). Never the seed, never kingdom stores.
 */
import { z } from 'zod';
import { ARENA, DUMMY_IDS, SIM_TERRAINS, type DummyId } from '../config/arena.ts';
import { ALL_SIM_UNITS, BATTLE_SIM, type SimTerrain } from '../config/battleSim.ts';
import { BATTLE_SIM_V5 } from '../config/battleSimV5.ts';
import { FORMATION_V5 } from '../config/formation.ts';
import type { AnySimLog, SimSide } from './index.ts';

export interface ReplaySideView {
  /** Kingdom name; null = bandits (march) or the training dummy. */
  readonly name: string | null;
  /** Player colour index (docs/visual-language.md), null = neutral. */
  readonly color: number | null;
}

/** The result's visible effect (GDD §8 "النتيجة"); only the outcome, never the defender's remaining store. */
export interface ReplayEffectView {
  readonly occupied?: boolean;
  readonly loot?: Readonly<Record<string, number>>;
  /** The building burned one level (a site kind or slot building id). */
  readonly burned?: string;
  /** Training: which dummy army. */
  readonly dummy?: DummyId;
  /** Combat V6: the target was a protected core region (loot only, the region stays). */
  readonly core?: boolean;
  /** Combat V6: the core loot shield was up, so nothing was taken. */
  readonly lootShielded?: boolean;
  /** Combat V6: defenders that found room in a connected region after an occupation. */
  readonly retreated?: number;
  /** Combat V6: defenders that found no room and were lost. */
  readonly lostInRetreat?: number;
}

/** An objective that paid out of one battle (the viewer's own; from the score ledger). */
export interface ReplayObjectiveView {
  readonly kind: string;
  readonly points: number;
}

export interface BattleReplayView {
  readonly id: string;
  readonly kind: 'march' | 'training';
  /** Region name; null in the training arena. */
  readonly regionName: string | null;
  readonly attacker: ReplaySideView;
  readonly defender: ReplaySideView;
  readonly winner: 'attacker' | 'defender';
  readonly goal: 'occupy' | 'raid' | null;
  readonly effect: ReplayEffectView;
  readonly foughtAt: number;
  readonly log: AnySimLog;
  /** Combat V6: objective points this battle paid the viewer (empty or missing otherwise). */
  readonly objectives?: readonly ReplayObjectiveView[];
}

/** Keeps only the effect fields a replay may show. */
export function publicEffect(raw: unknown): ReplayEffectView {
  const e = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: { -readonly [K in keyof ReplayEffectView]: ReplayEffectView[K] } = {};
  if (typeof e.occupied === 'boolean') out.occupied = e.occupied;
  if (e.loot && typeof e.loot === 'object') {
    const loot: Record<string, number> = {};
    for (const [k, v] of Object.entries(e.loot as Record<string, unknown>))
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) loot[k] = Math.floor(v);
    out.loot = loot;
  }
  if (typeof e.burned === 'string') out.burned = e.burned;
  if (e.core === true) out.core = true;
  if (e.lootShielded === true) out.lootShielded = true;
  for (const k of ['retreated', 'lostInRetreat'] as const) {
    const v = e[k];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = Math.floor(v);
  }
  if (typeof e.dummy === 'string' && (DUMMY_IDS as readonly string[]).includes(e.dummy))
    out.dummy = e.dummy as DummyId;
  return out;
}

const DeploymentSquadSchema = z.strictObject({
  unit: z.enum(ALL_SIM_UNITS),
  size: z.number().int().min(1),
  col: z
    .number()
    .int()
    .min(0)
    .max(BATTLE_SIM.board.cols - 1)
    .nullable(),
  row: z
    .number()
    .int()
    .min(0)
    .max(BATTLE_SIM.board.rows - 1)
    .nullable(),
});

const TrainingV5SquadSchema = z.strictObject({
  unit: z.enum(ALL_SIM_UNITS),
  size: z.number().int().min(1),
  x: z
    .number()
    .int()
    .min(0)
    .max(BATTLE_SIM_V5.arena.width - 1),
  y: z
    .number()
    .int()
    .min(0)
    .max(BATTLE_SIM_V5.arena.height - 1),
});

/** The wire format also accepts full deployment and V5 free-form squads. The server selects the rules from the season. */
export const TrainingDeploymentCommand = z.strictObject({
  dummy: z.enum(DUMMY_IDS),
  terrain: z.enum(SIM_TERRAINS as [SimTerrain, ...SimTerrain[]]).default('plain'),
  /** Omitted = the standard sample army (formations arrive in step 8). */
  squads: z
    .union([
      z
        .array(DeploymentSquadSchema)
        .min(1)
        .max(BATTLE_SIM.board.cols * BATTLE_SIM.board.rows)
        .refine(
          (s) => {
            const cells = s.filter((q) => q.col !== null && q.row !== null).map((q) => `${q.col},${q.row}`);
            return cells.length > 0 && new Set(cells).size === cells.length;
          },
          { message: 'squads need at least one board cell and no shared cells' },
        )
        .refine((s) => s.every((q) => (q.col === null) === (q.row === null)), {
          message: 'reserve squads have both col and row null',
        }),
      z.array(TrainingV5SquadSchema).min(1).max(FORMATION_V5.maxSquads),
    ])
    .optional(),
});
export const TrainingCommand = TrainingDeploymentCommand.refine(
  ({ squads }) =>
    !squads ||
    (squads.every((s) => 'col' in s) &&
      squads.length <= BATTLE_SIM.maxSquads &&
      squads.every((s) => s.size <= ARENA.trainingSquadMax)),
  { message: 'formation exceeds legacy training limits' },
);
export type TrainingCommand = z.infer<typeof TrainingDeploymentCommand>;

/** The army used when the training command brings no formation of its own. */
export const SAMPLE_FORMATION: SimSide = {
  squads: [
    { unit: 'levy', size: 20, col: 0, row: 0 },
    { unit: 'swordsman', size: 15, col: 0, row: 1 },
    { unit: 'spearman', size: 15, col: 0, row: 2 },
    { unit: 'swordsman', size: 15, col: 0, row: 3 },
    { unit: 'levy', size: 20, col: 0, row: 4 },
    { unit: 'archer', size: 15, col: 1, row: 1 },
    { unit: 'archer', size: 15, col: 1, row: 3 },
    { unit: 'healer', size: 8, col: 1, row: 2 },
  ],
};
