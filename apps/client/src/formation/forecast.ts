/**
 * Plan preview in the formation editor (batch 2): a one-line matchup forecast from a cheap heuristic over the
 * shared sim config (unit hp and attack, the ×1.5 counters, healers), and the three built-in attack presets.
 * Only a hint for the player: the server's sim decides every battle (architecture rule 4).
 */
import {
  ALL_SIM_UNITS,
  BATTLE_SIM,
  COUNTERS_V3,
  DUMMY_ARMIES,
  expandTemplate,
  expandTemplateV5,
  SIM_UNITS,
  type FormationCell,
  type FormationCellV5,
  type SimCounts,
  type SimUnit,
  type SimV5Arena,
  type TemplateCell,
} from '@mamalik/shared';
import { isCombatV4 } from '../rules.ts';
import { presetTemplateV5 } from './draftV5.ts';
import { arDigits } from '../digits.ts';
import { UNIT_AR } from '../arena/narration.ts';

/** What is known of the other side. */
export interface ForecastEnemy {
  /** Head count per unit when known (a watchtower's report, a seen garrison); null = not known. */
  readonly units: SimCounts | null;
  /** Rough head count when only that is known (a warning without a watchtower). */
  readonly approx: number | null;
  /** The defender's fort level when the enemy defends (attack mode). */
  readonly fortLevel?: number;
}

export type ForecastTier = 'empty' | 'unknown' | 'strong' | 'ahead' | 'even' | 'behind' | 'weak';

export interface Forecast {
  readonly tier: ForecastTier;
  /** My strength over theirs (1 = even); null when unknown. */
  readonly ratio: number | null;
  /** My best counter on them, and theirs on me (unit → unit), by soldiers involved. */
  readonly myCounter: { readonly from: SimUnit; readonly to: SimUnit } | null;
  readonly theirCounter: { readonly from: SimUnit; readonly to: SimUnit } | null;
  /** The enemy mix was guessed from a head count. */
  readonly rough: boolean;
}

/** Heuristic weights (presentation only, never read by the sim). */
export const FORECAST = {
  /** Effective hit points of a defender per fort level (fences, then walls soak blows). */
  fortHp: [1, 1.15, 1.35, 1.45] as readonly number[],
  /** Rounds a healer's work counts for. */
  healRounds: 8,
  /** Tier edges on the strength ratio. */
  strong: 1.6,
  ahead: 1.15,
  behind: 0.87,
  weak: 0.6,
} as const;

const total = (c: SimCounts): number => ALL_SIM_UNITS.reduce((n, u) => n + (c[u] ?? 0), 0);

const hasCavalry = (a: SimCounts, b: SimCounts): boolean => (a.cavalry ?? 0) > 0 || (b.cavalry ?? 0) > 0;

const unitCounters = (u: SimUnit, v3: boolean): readonly SimUnit[] => {
  if (v3) return COUNTERS_V3[u] ?? [];
  const b = BATTLE_SIM.counters[u];
  return b ? [b] : [];
};

/** The "balanced" dummy's mix, scaled to a head count: the guess when only the size is known. */
export function guessMix(approx: number): SimCounts {
  const base: SimCounts = {};
  for (const s of DUMMY_ARMIES.balanced.side.squads) base[s.unit] = (base[s.unit] ?? 0) + s.size;
  const sum = total(base) || 1;
  const out: SimCounts = {};
  for (const u of SIM_UNITS) if (base[u]) out[u] = Math.round(((base[u] ?? 0) * approx) / sum);
  return out;
}

/** Damage per round a side deals into another, with counters weighted by how much of the target they hit. */
function damageInto(from: SimCounts, into: SimCounts): number {
  const n = total(into) || 1;
  const v3 = hasCavalry(from, into);
  let out = 0;
  for (const u of ALL_SIM_UNITS) {
    const men = from[u] ?? 0;
    if (!men) continue;
    const beats = unitCounters(u, v3);
    const share = Math.min(1, beats.reduce((s, b) => s + (into[b] ?? 0), 0) / n);
    out += men * BATTLE_SIM.units[u].attack * (1 + (BATTLE_SIM.counterMultiplier - 1) * share);
  }
  return out;
}

const hitPoints = (c: SimCounts, fortLevel = 0): number =>
  ALL_SIM_UNITS.reduce((n, u) => n + (c[u] ?? 0) * BATTLE_SIM.units[u].hp, 0) *
  (FORECAST.fortHp[fortLevel] ?? FORECAST.fortHp.at(-1) ?? 1);

const healing = (c: SimCounts): number =>
  (c.healer ?? 0) * BATTLE_SIM.units.healer.heal * FORECAST.healRounds;

/** The counter pairing with the most soldiers on both ends (my unit → their unit), or null. */
function bestCounter(from: SimCounts, into: SimCounts): { from: SimUnit; to: SimUnit } | null {
  const v3 = hasCavalry(from, into);
  let best: { from: SimUnit; to: SimUnit; n: number } | null = null;
  for (const u of ALL_SIM_UNITS) {
    for (const beats of unitCounters(u, v3)) {
      const n = Math.min(from[u] ?? 0, into[beats] ?? 0);
      if (n > 0 && (!best || n > best.n)) best = { from: u, to: beats, n };
    }
  }
  return best ? { from: best.from, to: best.to } : null;
}

/**
 * Mine against theirs. Strength = how fast I wear down their hit points over how fast they wear down mine
 * (healers buy back some). `mineDefends`: my side sits in the region (their fort level is then mine).
 */
export function forecastMatchup(
  mine: SimCounts,
  enemy: ForecastEnemy | null,
  opts: { mineDefends: boolean; myFortLevel?: number } = { mineDefends: false },
): Forecast {
  const known = enemy?.units && total(enemy.units) > 0 ? enemy.units : null;
  const theirs = known ?? (enemy?.approx ? guessMix(enemy.approx) : null);
  if (total(mine) === 0)
    return { tier: 'empty', ratio: null, myCounter: null, theirCounter: null, rough: false };
  if (!theirs) return { tier: 'unknown', ratio: null, myCounter: null, theirCounter: null, rough: false };
  const myFort = opts.mineDefends ? (opts.myFortLevel ?? 0) : 0;
  const theirFort = opts.mineDefends ? 0 : (enemy?.fortLevel ?? 0);
  const myRate = damageInto(mine, theirs) / Math.max(1, hitPoints(theirs, theirFort) + healing(theirs));
  const theirRate = damageInto(theirs, mine) / Math.max(1, hitPoints(mine, myFort) + healing(mine));
  const ratio = theirRate > 0 ? myRate / theirRate : myRate > 0 ? 9 : 1;
  const tier: ForecastTier =
    ratio >= FORECAST.strong
      ? 'strong'
      : ratio >= FORECAST.ahead
        ? 'ahead'
        : ratio > FORECAST.behind
          ? 'even'
          : ratio > FORECAST.weak
            ? 'behind'
            : 'weak';
  return {
    tier,
    ratio,
    myCounter: bestCounter(mine, theirs),
    theirCounter: bestCounter(theirs, mine),
    rough: !known,
  };
}

const TIER_AR: Record<Exclude<ForecastTier, 'unknown' | 'empty'>, string> = {
  strong: 'كفتك أرجح بكتير',
  ahead: 'كفتك أرجح',
  even: 'متكافئين تقريبًا',
  behind: 'كفتهم أرجح',
  weak: 'كفتهم أرجح بكتير',
};

/** The editor's one line. `enemyLabel`: what is known in words, for the unknown and rough cases. */
export function forecastLine(f: Forecast, enemy: ForecastEnemy | null): string {
  if (f.tier === 'empty') return 'التوقع: حط فرق على الساحة الأول';
  if (f.tier === 'unknown')
    return enemy?.approx === 0 ? `الكشّاف شاف حوالي ${arDigits(0)} عسكري` : 'التوقع: العدو مش معروف';
  const head = `التوقع: ${TIER_AR[f.tier]}`;
  const size = f.rough && enemy?.approx ? ` (حوالي ${arDigits(enemy.approx)} عسكري)` : '';
  const losing = f.tier === 'behind' || f.tier === 'weak';
  const c = losing ? (f.theirCounter ?? f.myCounter) : (f.myCounter ?? f.theirCounter);
  if (!c || f.rough) return head + size;
  const mineFirst = c === f.myCounter;
  const tail = mineFirst
    ? `${UNIT_AR[c.from]} بتوعك بيكسروا ${UNIT_AR[c.to]}`
    : `${UNIT_AR[c.from]} بتوعهم بيكسروا ${UNIT_AR[c.to]} بتوعك`;
  return `${head} · ${tail}`;
}

// ---------------------------------------------------------------------------------------------- presets

export type AttackPresetId = 'wedge' | 'wall' | 'pincer';

export interface AttackPreset {
  readonly id: AttackPresetId;
  readonly nameAr: string;
  /** Column 0 = my front line, next to the enemy. Shares are per unit (≤ 1 each). */
  readonly cells: readonly TemplateCell[];
}

const c = (unit: SimUnit, share: number, col: number, row: number): TemplateCell => ({
  unit,
  share,
  col,
  row,
});

/** Three attack shapes. Units the army lacks leave their cells to the fill rule's leftovers. */
export const ATTACK_PRESETS: readonly AttackPreset[] = [
  {
    // A point in the middle lane, shoulders behind, archers and healers last.
    id: 'wedge',
    nameAr: 'إسفين',
    cells: [
      c('swordsman', 0.6, 0, 2),
      c('spearman', 0.5, 1, 1),
      c('spearman', 0.5, 1, 3),
      c('levy', 1, 1, 2),
      c('archer', 0.5, 2, 1),
      c('archer', 0.5, 2, 3),
      c('healer', 1, 2, 2),
      c('swordsman', 0.4, 1, 0),
    ],
  },
  {
    // One long front line across all five lanes, archers and healers behind its middle.
    id: 'wall',
    nameAr: 'سور',
    cells: [
      c('levy', 0.5, 0, 0),
      c('swordsman', 0.5, 0, 1),
      c('spearman', 1, 0, 2),
      c('swordsman', 0.5, 0, 3),
      c('levy', 0.5, 0, 4),
      c('archer', 0.5, 1, 1),
      c('archer', 0.5, 1, 3),
      c('healer', 1, 1, 2),
    ],
  },
  {
    // Strong flanks forward, the middle held back: the enemy walks into a pocket.
    id: 'pincer',
    nameAr: 'كمّاشة',
    cells: [
      c('swordsman', 0.5, 0, 0),
      c('swordsman', 0.5, 0, 4),
      c('levy', 0.5, 0, 1),
      c('levy', 0.5, 0, 3),
      c('spearman', 1, 1, 2),
      c('archer', 0.5, 2, 1),
      c('archer', 0.5, 2, 3),
      c('healer', 1, 2, 2),
    ],
  },
];

/** A preset filled from the army's soldiers (the shared fill rule, attack board). */
export function applyPreset(id: AttackPresetId, army: SimCounts): FormationCell[] {
  const p = ATTACK_PRESETS.find((x) => x.id === id);
  return p ? expandTemplate(p.cells, army, { kind: 'attack', fullDeployment: isCombatV4() }) : [];
}

/** Combat V5: the same preset on the target's arena (rows spread over the band, columns step back from the front). */
export function applyPresetV5(id: AttackPresetId, army: SimCounts, arena: SimV5Arena): FormationCellV5[] {
  const p = ATTACK_PRESETS.find((x) => x.id === id);
  return p ? expandTemplateV5(arena, 'attacker', presetTemplateV5(arena, 'attacker', p.cells), army) : [];
}
