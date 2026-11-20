/**
 * Learning loop (M2 step 6): rule-based lessons, attacker hints and heat, all derived from a sim v2 log.
 * Pure functions, no AI. Text is Egyptian Arabic like the rest of the report.
 */
import { FORTS } from '../config/fortify.ts';
import { SIEGE } from '../config/siege.ts';
import { UNIT_IDS, UNITS } from '../config/units.ts';
import { GRID } from '../kingdom/capitalGrid.ts';
import type { ApproachSide, SiegeLog } from './types.ts';

export interface Cell {
  readonly col: number;
  readonly row: number;
}

/** One insight; `focus` is the cell the "fix it" button opens the editor on. */
export interface Lesson {
  readonly id: 'breach' | 'side' | 'towers' | 'traps' | 'held';
  readonly textAr: string;
  readonly focus?: Cell;
}

export interface HeatCell extends Cell {
  readonly kind: string;
  /** Damage this piece took from attackers. */
  readonly wallDamage: number;
  readonly breached: boolean;
  /** Damage a tower dealt from this cell. */
  readonly towerDamage: number;
  readonly towerKills: number;
  /** Damage a trap dealt from this cell. */
  readonly trapDamage: number;
}

const SIDE_AR: Record<ApproachSide, string> = { N: 'الشمال', E: 'الشرق', S: 'الجنوب', W: 'الغرب' };
const MID = Math.floor(GRID / 2);
const secs = (t: number): string => `${Math.round(t / 2)}`;
const key = (c: number, r: number): string => `${c},${r}`;

export function sideOfCell(col: number, row: number): ApproachSide {
  const dx = col - (GRID - 1) / 2;
  const dy = row - (GRID - 1) / 2;
  if (Math.abs(dy) >= Math.abs(dx)) return dy < 0 ? 'N' : 'S';
  return dx < 0 ? 'W' : 'E';
}

/** The middle of a side's edge: where to look when the lesson is about a whole side. */
export function sideCentre(side: ApproachSide): Cell {
  return side === 'N'
    ? { col: MID, row: 1 }
    : side === 'S'
      ? { col: MID, row: GRID - 2 }
      : side === 'W'
        ? { col: 1, row: MID }
        : { col: GRID - 2, row: MID };
}

interface HeatAcc {
  kind: string;
  col: number;
  row: number;
  wallDamage: number;
  breached: boolean;
  towerDamage: number;
  towerKills: number;
  trapDamage: number;
}

/** Per-cell damage, breaches, tower damage/kills and trap damage up to `upTo` (default: the whole battle). */
export function siegeHeat(log: SiegeLog, upTo: number = log.endTick): HeatCell[] {
  const cells = new Map<string, HeatAcc>();
  const cell = (col: number, row: number, kind: string): HeatAcc => {
    let c = cells.get(key(col, row));
    if (!c) {
      c = { kind, col, row, wallDamage: 0, breached: false, towerDamage: 0, towerKills: 0, trapDamage: 0 };
      cells.set(key(col, row), c);
    }
    return c;
  };
  for (const e of log.events) {
    if (e.t > upTo) break;
    if (e.type === 'wall_hit') cell(e.col, e.row, e.kind).wallDamage += e.damage;
    else if (e.type === 'breach') cell(e.col, e.row, e.kind).breached = true;
    else if (e.type === 'shoot' && e.tower) {
      const c = cell(e.tower.col, e.tower.row, 'tower');
      c.towerDamage += e.damage;
      if (e.left === 0) c.towerKills += 1;
    } else if (e.type === 'trap') cell(e.col, e.row, e.kind).trapDamage += e.damage;
  }
  return [...cells.values()];
}

/** First piece that fell, if any. */
function firstBreach(log: SiegeLog) {
  for (const e of log.events) if (e.type === 'breach') return e;
  return undefined;
}

const near = (a: Cell, b: Cell, range: number) => Math.abs(a.col - b.col) + Math.abs(a.row - b.row) <= range;

/** Up to three things the defender can act on, most important first. Never empty. */
export function defenderLessons(log: SiegeLog): Lesson[] {
  const out: Lesson[] = [];
  const towers = log.structures.filter((s) => s.kind === 'tower');
  const breach = firstBreach(log);
  const reach = SIEGE.range.archer;

  if (breach) {
    const at = { col: breach.col, row: breach.row };
    const towersNear = towers.filter((t) => near(t, at, reach) && !(t.col === at.col && t.row === at.row));
    const archersNear = log.squads.filter(
      (s) => s.side === 'defender' && s.unit === 'archer' && near(s, at, reach),
    );
    const cover =
      towersNear.length + archersNear.length === 0
        ? 'ومفيش برج ولا رماة بيغطوه'
        : `وكان عليه ${towersNear.length} برج و${archersNear.length} فرقة رماة بس`;
    out.push({
      id: 'breach',
      textAr: `${FORTS[breach.kind].nameAr} ${SIDE_AR[sideOfCell(at.col, at.row)]} (${at.col},${at.row}) وقع في ${secs(breach.t)} ث ${cover}.`,
      focus: at,
    });
  }

  const sideTowers = towers.filter((t) => sideOfCell(t.col, t.row) === log.side).length;
  if ((breach || log.outcome === 'attacker_won') && sideTowers === 0) {
    out.push({
      id: 'side',
      textAr: `الجيش جه من ${SIDE_AR[log.side]} ومفيش ولا برج على الجهة دي.`,
      focus: sideCentre(log.side),
    });
  }

  const dealt = towers.reduce((n, t) => n + t.damageDealt, 0);
  if (towers.length === 0) {
    out.push({
      id: 'towers',
      textAr: 'مفيش أبراج: الرماة على السور هم الوحيدين اللي بيضربوا من بعيد.',
      focus: sideCentre(log.side),
    });
  } else if (dealt === 0) {
    out.push({
      id: 'towers',
      textAr: 'الأبراج ما ضربتش حد: الجيش عدّى بعيد عن مداها.',
      focus: { col: towers[0]?.col ?? MID, row: towers[0]?.row ?? MID },
    });
  } else if (towers.length >= 2) {
    const top = [...towers].sort((a, b) => b.damageDealt - a.damageDealt)[0];
    const share = top ? Math.round((top.damageDealt / dealt) * 100) : 0;
    if (top && share >= 40)
      out.push({
        id: 'towers',
        textAr: `البرج (${top.col},${top.row}) عمل ${share}% من ضرر الأبراج، والباقي كان بعيد عن القتال.`,
        focus: { col: top.col, row: top.row },
      });
  }

  const traps = log.structures.filter((s) => s.kind === 'spikes' || s.kind === 'oil');
  const trapDamage = log.events.reduce((n, e) => (e.type === 'trap' ? n + e.damage : n), 0);
  if (traps.length > 0 && trapDamage === 0) {
    out.push({
      id: 'traps',
      textAr: 'الفخاخ ما اشتغلتش خالص: حطها على الطريق اللي الجيش بيمشي فيه.',
      focus: { col: traps[0]?.col ?? MID, row: traps[0]?.row ?? MID },
    });
  }

  if (out.length === 0) {
    const hit = [...log.structures].sort((a, b) => b.damageTaken - a.damageTaken)[0];
    out.push({
      id: 'held',
      textAr:
        hit && hit.damageTaken > 0
          ? `الدفاع صمد. أكتر قطعة اتضربت: ${FORTS[hit.kind].nameAr} (${hit.col},${hit.row}) — قوّيها قبل الهجوم الجاي.`
          : 'الدفاع صمد من غير ما السور يتخدش.',
      ...(hit && hit.damageTaken > 0 ? { focus: { col: hit.col, row: hit.row } } : {}),
    });
  }
  return out.slice(0, 3);
}

/** Up to four pointers for the attacker: where the army died or broke through, and what to bring or change. */
export function attackerHints(log: SiegeLog): string[] {
  const hints: string[] = [];
  const army = log.squads.filter((s) => s.side === 'attacker');
  const ours = new Set(army.map((s) => s.id));
  const hasSiege = army.some((s) => UNITS[s.unit].class === 'siege');
  const breach = firstBreach(log);
  let towerDmg = 0;
  let trapDmg = 0;
  let allDmg = 0;
  const lastCell = new Map<string, Cell>(army.map((s) => [s.id, { col: s.col, row: s.row }]));
  const deaths: Cell[] = [];
  for (const e of log.events) {
    if (e.type === 'move') lastCell.set(e.squad, { col: e.col, row: e.row });
    else if (e.type === 'shoot' || e.type === 'melee') {
      if (ours.has(e.target)) {
        allDmg += e.damage;
        if (e.type === 'shoot' && e.tower) towerDmg += e.damage;
      }
    } else if (e.type === 'trap') {
      allDmg += e.damage;
      trapDmg += e.damage;
    } else if (e.type === 'squad_lost' && e.side === 'attacker') {
      const c = lastCell.get(e.squad);
      if (c) deaths.push(c);
    }
  }
  const sideName = SIDE_AR[log.side];

  if (log.outcome === 'attacker_won') {
    hints.push(
      breach
        ? `نجحت: ${FORTS[breach.kind].nameAr} (${breach.col},${breach.row}) وقع في ${secs(breach.t)} ث. جرّب نفس الجهة في الإعادة التدريبية.`
        : 'نجحت في المعركة دي من غير ما تهدم قطعة.',
    );
    if (allDmg > 0 && towerDmg / allDmg >= 0.3)
      hints.push('الأبراج أكلت جزء كبير منك حتى وانت كسبت: ابدأ بالمنجنيق (مداه أطول من البرج).');
    return hints;
  }

  if (!hasSiege)
    hints.push('ما جبتش معدات حصار: الأسوار الحجر محتاجة منجنيق أو كبش، والسلالم للأسوار الخشب.');
  if (deaths.length > 0) {
    const mean = {
      col: Math.round(deaths.reduce((n, c) => n + c.col, 0) / deaths.length),
      row: Math.round(deaths.reduce((n, c) => n + c.row, 0) / deaths.length),
    };
    const loss = headCount(log, 'attackerAfter') === 0 ? 'الجيش اتباد' : 'خسرت فرق';
    hints.push(
      `${loss} حوالين (${mean.col},${mean.row}) على جهة ${SIDE_AR[sideOfCell(mean.col, mean.row)]}: جرب تقرب من جهة تانية غير ${sideName}.`,
    );
  }
  const gate = log.structures.find((s) => s.kind === 'gate');
  if (gate && sideOfCell(gate.col, gate.row) === log.side)
    hints.push(`جيت من ${sideName} وهي جهة البوابة، وفيها أقوى دفاع. الجهة اللي من غير بوابة أضعف عادة.`);
  if (allDmg > 0 && towerDmg / allDmg >= 0.4)
    hints.push(
      `الأبراج عملت ${Math.round((towerDmg / allDmg) * 100)}% من خسايرك: المنجنيق مداه 6 والبرج 5، ابدأ بيه.`,
    );
  if (allDmg > 0 && trapDmg / allDmg >= 0.2)
    hints.push(
      'الفخاخ أخدت منك كتير. الكشافة بتكشف الأسوار والأبراج بس، مش الفخاخ: ابعت موجة رخيصة الأول تفتح الطريق.',
    );
  if (log.ending === 'time_up') hints.push('الوقت خلص: قسّم الموجات أسرع وروح للهدف على طول.');
  if (hints.length === 0) hints.push('الدفاع كان أقوى: جيب جيش أكبر أو بدّل الجهة.');
  return hints.slice(0, 4);
}

const OUTCOME_AR = { attacker_won: 'القلعة وقعت', defender_won: 'الدفاع صمد' } as const;
const headCount = (log: SiegeLog, side: 'attackerAfter' | 'defenderAfter') =>
  UNIT_IDS.reduce((n, id) => n + (log[side][id] ?? 0), 0);

/** Before/after lines for a rematch of the same attack against an edited layout. */
export function rematchLines(before: SiegeLog, after: SiegeLog): string[] {
  const lines = [
    `قبل: ${OUTCOME_AR[before.outcome]} — باقي ${headCount(before, 'defenderAfter')} مدافع و${headCount(before, 'attackerAfter')} مهاجم.`,
    `بعد: ${OUTCOME_AR[after.outcome]} — باقي ${headCount(after, 'defenderAfter')} مدافع و${headCount(after, 'attackerAfter')} مهاجم.`,
  ];
  if (before.outcome === 'attacker_won' && after.outcome === 'defender_won')
    lines.push('التعديل نفع: نفس الهجوم اتصدّ.');
  else if (before.outcome === after.outcome)
    lines.push(
      after.outcome === 'attacker_won' ? 'لسه القلعة بتقع: صلّح نقطة تانية.' : 'الدفاع صمد في الحالتين.',
    );
  else lines.push('التعديل خلّى الدفاع أضعف.');
  return lines;
}
