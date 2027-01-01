/**
 * Battle replay view types & public effect sanitizer (shared by `GET /battles/:id` and `/shared/:token`).
 * Never exposes the seed or kingdom stores.
 */
import type { BattleAlly } from '../aid.ts';
import { DUMMY_IDS, type DummyId } from '../config/arena.ts';
import type { LootHalf } from '../inbox/inbox.ts';
import type { AssaultLog } from './assault/orders.ts';
import type { DenLog } from './den/orders.ts';
import type { CombatHexLog } from './hex/types.ts';
import type { CombatRanksLog } from './ranks/types.ts';

export interface ReplaySideView {
  /** Kingdom name; null = bandits (march) or training dummy. */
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
  /** Target was a protected core region (loot only, the region stays). */
  readonly core?: boolean;
  /** Core loot shield was up, so nothing was taken. */
  readonly lootShielded?: boolean;
  /** Why the loot was less than it could be (`lootNotes`). */
  readonly lootHalf?: LootHalf;
  readonly lootMax?: boolean;
  /** Defenders that found room in a connected region after an occupation. */
  readonly retreated?: number;
  /** Defenders that found no room and were lost. */
  readonly lostInRetreat?: number;
  /** Fallen defenders who came back after a held defence. */
  readonly wounded?: number;
  /** Allied soldiers who fought beside a side. */
  readonly allies?: readonly BattleAlly[];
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
  readonly log: CombatHexLog | CombatRanksLog | AssaultLog | DenLog;
  /** Objective points this battle paid the viewer. */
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
  if (e.lootHalf === 'away' || e.lootHalf === 'empty') out.lootHalf = e.lootHalf;
  if (e.lootMax === true) out.lootMax = true;
  if (typeof e.burned === 'string') out.burned = e.burned;
  if (e.core === true) out.core = true;
  if (e.lootShielded === true) out.lootShielded = true;
  for (const k of ['retreated', 'lostInRetreat', 'wounded'] as const) {
    const v = e[k];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = Math.floor(v);
  }
  if (Array.isArray(e.allies)) {
    const allies = (e.allies as Partial<BattleAlly>[]).flatMap((a): BattleAlly[] =>
      (a.side === 'attacker' || a.side === 'defender') &&
      typeof a.name === 'string' &&
      typeof a.unit === 'string' &&
      typeof a.count === 'number' &&
      typeof a.left === 'number'
        ? [{ side: a.side, name: a.name, unit: a.unit, count: a.count, left: a.left }]
        : [],
    );
    if (allies.length) out.allies = allies;
  }
  if (typeof e.dummy === 'string' && (DUMMY_IDS as readonly string[]).includes(e.dummy))
    out.dummy = e.dummy as DummyId;
  return out;
}

/** A battle that was fought and drawn on this phone: always today's ranks. */
export type RanksReplayView = BattleReplayView & { readonly log: CombatRanksLog };
