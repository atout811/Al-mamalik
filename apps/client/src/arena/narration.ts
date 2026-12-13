/**
 * The one narration line under the arena header, in Egyptian Arabic (GDD §8 "مشهد المعركة"), plus the
 * result card's words. Pure functions of the log; digits are Arabic-Indic.
 */
import {
  isSimV4Log,
  type AnySimLog,
  type SimAbilityId,
  type SimEvent,
  type SimLog,
  type SimSideId,
  type SimSynergyId,
  type SimUnit,
  type SimV4Event,
  type SimV4Log,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { KeyMoment } from './moments.ts';
import type { SideLosses } from './timeline.ts';
import { asLegacy } from './v5Adapter.ts';

/** Squad names (plural, as a group of soldiers). */
export const UNIT_AR: Record<SimUnit, string> = {
  levy: 'حشد',
  swordsman: 'سيافة',
  spearman: 'رماحة',
  archer: 'رماة',
  healer: 'حكما',
  catapult: 'مجانيق',
  cavalry: 'فرسان',
};

export const ABILITY_AR: Readonly<Record<SimAbilityId, string>> = {
  cleave: 'شق الصف',
  brace: 'حائط الرماح',
  volley: 'وابل سهام',
  massMend: 'إسعاف ميداني',
};

export const SYNERGY_AR: Readonly<Record<SimSynergyId, string>> = {
  phalanx: 'تلاحم',
  guardedBackline: 'حماية',
  healerSanctuary: 'حرم الحكيم',
};

export const PIECE_AR = { fence: 'السياج', wall: 'السور', tower: 'البرج' } as const;

export type MomentKind = 'crit' | 'broken' | 'rout' | 'wiped' | 'collapse' | 'ability';

export interface Narration {
  readonly text: string;
  /** A special moment the scene stages (ribbon, pause). */
  readonly moment: MomentKind | null;
}

/** Verbs follow the army, never the player, so the line reads right whatever the player's gender. */
const army = (name: string): string => (name.startsWith('جيش') ? name : `جيش ${name}`);

export type SideNames = Readonly<Record<SimSideId, string>>;

function castDescription(
  cast: { readonly ability: SimAbilityId; readonly targets: readonly number[] },
  caster: string,
): string {
  switch (cast.ability) {
    case 'cleave':
      return `${caster} نفّذوا ${ABILITY_AR.cleave}!`;
    case 'brace':
      return `${caster} ثبتوا في ${ABILITY_AR.brace}!`;
    case 'volley':
      return `${caster} أطلقوا ${ABILITY_AR.volley}!`;
    case 'massMend':
      return `${caster} قدّموا ${ABILITY_AR.massMend} لـ${arDigits(cast.targets.length)} فرق`;
  }
}

/** The line for round `round` (1-based). */
export function narrateRound(log: SimLog, round: number, names: SideNames): Narration {
  const events = log.rounds[round - 1] ?? [];
  const squad = (id: number) => log.squads[id];
  const who = (id: number) => {
    const s = squad(id);
    return s ? `${UNIT_AR[s.unit]} ${names[s.side]}` : 'فرقة';
  };

  // Combat V2: a side's cohesion hit zero (the battle ends this round). Never in a version 4 log.
  const collapse = events.find((e) => e.t === 'break');
  if (collapse && collapse.t === 'break')
    return { text: `صفوف ${army(names[collapse.side])} انهارت`, moment: 'collapse' };

  for (const e of events)
    if ((e.t === 'hit' || e.t === 'wall') && e.broken) {
      const piece = log.pieces[e.piece ?? -1];
      return {
        text: `${piece ? PIECE_AR[piece.kind] : 'السور'} وقع! ${who(e.s)} فتحوا الطريق`,
        moment: 'broken',
      };
    }
  // A crit is told only when it finishes a squad off (it is ~5% of hits: telling every one is noise).
  const dying = new Set(events.flatMap((e) => (e.t === 'die' ? [e.s] : [])));
  const crit = events
    .filter((e) => e.t === 'hit' && e.crit && dying.has(e.to))
    .sort((a, b) => (b.t === 'hit' ? b.kill : 0) - (a.t === 'hit' ? a.kill : 0))[0];
  if (crit && crit.t === 'hit')
    return {
      text: `ضربة قاضية! ${who(crit.s)} خلّصوا على ${who(crit.to)}`,
      moment: 'crit',
    };
  const rout = events.find((e) => e.t === 'rout');
  if (rout && rout.t === 'rout') return { text: `${who(rout.s)} انهاروا وهربوا من الساحة`, moment: 'rout' };
  const die = events.find((e) => e.t === 'die');
  if (die) return { text: `${who(die.s)} اتبادوا عن آخرهم`, moment: 'wiped' };

  const cast = events.find((e): e is Extract<SimEvent, { t: 'cast' }> => e.t === 'cast');
  if (cast) return { text: castDescription(cast, who(cast.s)), moment: 'ability' };

  const hits = events.filter((e) => e.t === 'hit');
  const firstClash =
    hits.length > 0 && log.rounds.slice(0, round - 1).every((r) => !r.some((e) => e.t === 'hit'));
  if (firstClash) return { text: 'الجيشين اشتبكوا!', moment: null };
  const chargeHit = hits.find(
    (e): e is Extract<SimEvent, { t: 'hit' }> => e.t === 'hit' && Boolean(e.charge),
  );
  if (chargeHit) return { text: `${who(chargeHit.s)} اندفعوا على ${who(chargeHit.to)}!`, moment: null };
  if (events.some((e) => e.t === 'enter')) return { text: 'الاحتياط نزل مكان اللي وقعوا', moment: null };
  if (hits.length > 0) {
    const kills: Record<SimSideId, number> = { attacker: 0, defender: 0 };
    for (const h of hits) if (h.t === 'hit') kills[squad(h.s)?.side ?? 'attacker'] += h.kill;
    if (kills.attacker === kills.defender) return { text: 'الجولة متوازنة بين الجيشين', moment: null };
    const ahead: SimSideId = kills.attacker > kills.defender ? 'attacker' : 'defender';
    if (events.some((e) => e.t === 'heal') && kills[ahead] < 3)
      return { text: 'الحكما بيداووا الجرحى', moment: null };
    return { text: `${army(names[ahead])} بيضغط جامد`, moment: null };
  }
  if (events.some((e) => e.t === 'heal')) return { text: 'الحكما بيداووا الجرحى', moment: null };
  if (events.some((e) => e.t === 'wall')) return { text: 'بيخبطوا في الحصن', moment: null };
  if (events.some((e) => e.t === 'move')) return { text: 'الجيشين بيقربوا من بعض', moment: null };
  return { text: 'الجيشين واقفين يستنوا', moment: null };
}

/** Terrain lines (sim v3): each kind told once per battle, never two within this many rounds. */
export const TERRAIN_LINE_GAP = 3;
export type TerrainLineKind = 'wade' | 'ford' | 'cover' | 'high';

/**
 * The battle's terrain moments for the narration line: crossing the river under arrows, taking the ford,
 * trees shielding a squad, archers shooting from the mountain. Never over a round that has a big moment
 * (a piece falling, a crit wipe, a rout, a squad wiped); each kind once; at least TERRAIN_LINE_GAP rounds
 * apart. Returns round → line. Version 2 logs have none of these events, so they get none.
 */
export function terrainLines(log: SimLog, names: SideNames): Map<number, string> {
  const out = new Map<number, string>();
  const told = new Set<TerrainLineKind>();
  const wet = new Set<number>();
  let last = -Infinity;
  const squad = (id: number) => log.squads[id];
  const who = (id: number) => {
    const s = squad(id);
    return s ? `${UNIT_AR[s.unit]} ${names[s.side]}` : 'فرقة';
  };
  log.rounds.forEach((events, i) => {
    const round = i + 1;
    for (const e of events) if (e.t === 'wade') wet.add(e.s);
    const found: [TerrainLineKind, string][] = [];
    for (const e of events) {
      if (e.t === 'hit' && wet.has(e.to) && squad(e.s)?.unit === 'archer')
        found.push(['wade', `${who(e.to)} بيعدّوا النهر تحت السهام`]);
      if (e.t === 'ford')
        found.push(['ford', `${army(names[squad(e.s)?.side ?? 'attacker'])} عدّى من المخاضة`]);
      if (e.t === 'hit' && e.cover) found.push(['cover', `الشجر حمى ${who(e.to)}`]);
      if (e.t === 'hit' && e.high) found.push(['high', `${who(e.s)} من فوق الجبل`]);
    }
    for (const e of events) if (e.t === 'dry' || e.t === 'die' || e.t === 'rout') wet.delete(e.s);
    if (round - last < TERRAIN_LINE_GAP) return;
    const pick = found.find(([kind]) => !told.has(kind));
    if (!pick || narrateRound(log, round, names).moment) return;
    told.add(pick[0]);
    out.set(round, pick[1]);
    last = round;
  });
  return out;
}

/** A big ribbon moment: at most `MOMENT_MAX` per battle, never two within `MOMENT_GAP` rounds. */
export const MOMENT_MAX = 2;
export const MOMENT_GAP = 3;

/**
 * Picks the battle's ribbon moments by importance: a wall or tower falling (3), a fence falling (2), a squad
 * wiped by a crit (2.5). Earlier rounds win ties. Returns round → ribbon text.
 */
export function pickMoments(log: SimLog): Map<number, string> {
  const found: { round: number; weight: number; text: string }[] = [];
  log.rounds.forEach((events, i) => {
    const round = i + 1;
    if (events.some((e) => e.t === 'break')) found.push({ round, weight: 4, text: 'الصفوف انهارت!' });
    for (const e of events)
      if ((e.t === 'hit' || e.t === 'wall') && e.broken) {
        const kind = log.pieces[e.piece ?? -1]?.kind ?? 'wall';
        found.push({ round, weight: kind === 'fence' ? 2 : 3, text: `${PIECE_AR[kind]} وقع!` });
      }
    const dying = new Set(events.flatMap((e) => (e.t === 'die' ? [e.s] : [])));
    if (events.some((e) => e.t === 'hit' && e.crit && dying.has(e.to)))
      found.push({ round, weight: 2.5, text: 'ضربة قاضية!' });
  });
  found.sort((a, b) => b.weight - a.weight || a.round - b.round);
  const picked = new Map<number, string>();
  for (const m of found) {
    if (picked.size >= MOMENT_MAX) break;
    if ([...picked.keys()].some((r) => Math.abs(r - m.round) < MOMENT_GAP)) continue;
    picked.set(m.round, m.text);
  }
  return picked;
}

export const openingLine = (place: string): string => `المعركة بدأت في ${place}`;

export interface V4NarrationCue {
  readonly tMs: number;
  readonly text: string;
  readonly moment: MomentKind | null;
}

/**
 * Continuous Arabic narration cues for Combat V4 (`sim_version` 7), timestamped to `SimV4Event`s and
 * rate-limited so minor combat chatter never flickers or overrides big moments.
 */
export function buildV4NarrationCues(log: SimV4Log, names: SideNames): V4NarrationCue[] {
  const cues: V4NarrationCue[] = [];
  const squad = (id: number) => log.squads[id];
  const who = (id: number) => {
    const s = squad(id);
    return s ? `${UNIT_AR[s.unit]} ${names[s.side]}` : 'فرقة';
  };

  const toldTerrain = new Set<TerrainLineKind>();
  const wet = new Set<number>();
  let firstClash = false;
  let lastMajorT = -Infinity;
  let lastMinorT = -Infinity;
  let lastTerrainT = -Infinity;
  let recentKills: Record<SimSideId, number> = { attacker: 0, defender: 0 };
  let windowStartT = 0;

  const pushMajor = (tMs: number, text: string, moment: MomentKind) => {
    cues.push({ tMs, text, moment });
    lastMajorT = tMs;
  };
  const pushMinor = (tMs: number, text: string) => {
    if (tMs - lastMajorT < 900 || tMs - lastMinorT < 1800) return;
    cues.push({ tMs, text, moment: null });
    lastMinorT = tMs;
  };
  const pushTerrain = (tMs: number, kind: TerrainLineKind, text: string) => {
    if (toldTerrain.has(kind)) return;
    if (tMs - lastMajorT < 900 || tMs - lastTerrainT < 2500) return;
    toldTerrain.add(kind);
    cues.push({ tMs, text, moment: null });
    lastTerrainT = tMs;
    lastMinorT = tMs;
  };

  for (let i = 0; i < log.events.length; i++) {
    const e = log.events[i];
    if (!e) continue;
    if (e.t - windowStartT >= 1500) {
      recentKills = { attacker: 0, defender: 0 };
      windowStartT = e.t;
    }

    switch (e.kind) {
      case 'break':
        pushMajor(e.t, `صفوف ${army(names[e.side])} انهارت`, 'collapse');
        break;
      case 'wall':
        if (e.broken) {
          const piece = log.pieces[e.piece];
          pushMajor(e.t, `${piece ? PIECE_AR[piece.kind] : 'السور'} وقع! ${who(e.s)} فتحوا الطريق`, 'broken');
        } else {
          pushMinor(e.t, 'بيخبطوا في الحصن');
        }
        break;
      case 'death': {
        const critHit = log.events.some(
          (h): h is Extract<SimV4Event, { kind: 'hit' }> =>
            h.kind === 'hit' && h.t === e.t && h.target === e.s && Boolean(h.crit),
        );
        if (critHit) {
          const killer = log.events.find(
            (h): h is Extract<SimV4Event, { kind: 'hit' }> =>
              h.kind === 'hit' && h.t === e.t && h.target === e.s && Boolean(h.crit),
          );
          if (killer) {
            pushMajor(e.t, `ضربة قاضية! ${who(killer.s)} خلّصوا على ${who(e.s)}`, 'crit');
          } else {
            pushMajor(e.t, `${who(e.s)} اتبادوا عن آخرهم`, 'wiped');
          }
        } else {
          pushMajor(e.t, `${who(e.s)} اتبادوا عن آخرهم`, 'wiped');
        }
        wet.delete(e.s);
        break;
      }
      case 'rout':
        pushMajor(e.t, `${who(e.s)} انهاروا وهربوا من الساحة`, 'rout');
        wet.delete(e.s);
        break;
      case 'cast':
        pushMajor(e.t, castDescription(e, who(e.s)), 'ability');
        break;
      case 'wade':
        wet.add(e.s);
        break;
      case 'dry':
        wet.delete(e.s);
        break;
      case 'ford':
        pushTerrain(e.t, 'ford', `${army(names[squad(e.s)?.side ?? 'attacker'])} عدّى من المخاضة`);
        break;
      case 'enter':
        pushMinor(e.t, 'الاحتياط نزل مكان اللي وقعوا');
        break;
      case 'move':
        if (!firstClash) pushMinor(e.t, 'الجيشين بيقربوا من بعض');
        break;
      case 'heal':
        pushMinor(e.t, 'الحكما بيداووا الجرحى');
        break;
      case 'hit': {
        if (e.broken && e.piece !== undefined) {
          const piece = log.pieces[e.piece];
          pushMajor(e.t, `${piece ? PIECE_AR[piece.kind] : 'السور'} وقع! ${who(e.s)} فتحوا الطريق`, 'broken');
          break;
        }
        if (wet.has(e.target) && squad(e.s)?.unit === 'archer') {
          pushTerrain(e.t, 'wade', `${who(e.target)} بيعدّوا النهر تحت السهام`);
        } else if (e.cover) {
          pushTerrain(e.t, 'cover', `الشجر حمى ${who(e.target)}`);
        } else if (e.high) {
          pushTerrain(e.t, 'high', `${who(e.s)} من فوق الجبل`);
        }
        recentKills[squad(e.s)?.side ?? 'attacker'] += e.killed;
        if (!firstClash && e.dmg > 0) {
          firstClash = true;
          cues.push({ tMs: e.t, text: 'الجيشين اشتبكوا!', moment: null });
          lastMinorT = e.t;
          break;
        }
        if (e.charge) {
          pushMinor(e.t, `${who(e.s)} اندفعوا على ${who(e.target)}!`);
          break;
        }
        if (recentKills.attacker !== recentKills.defender) {
          const ahead: SimSideId = recentKills.attacker > recentKills.defender ? 'attacker' : 'defender';
          pushMinor(e.t, `${army(names[ahead])} بيضغط جامد`);
        }
        break;
      }
      case 'attack':
      case 'cohesion':
      case 'synergy':
      case 'charge':
      case 'end':
        break;
    }
  }
  return cues;
}

/** Returns the active Arabic narration line at `tMs` (scrub-safe). */
export function narrateV4At(cues: readonly V4NarrationCue[], tMs: number, fallback: string): string {
  let active = fallback;
  for (const c of cues) {
    if (c.tMs > tMs) break;
    active = c.text;
  }
  return active;
}

/** Big line of the result card. */
export function resultTitle(any: AnySimLog, names: SideNames): string {
  const log = asLegacy(any);
  const s = log.summary;
  if (s.winner === 'defender' && s.reason === 'timeout') {
    if (isSimV4Log(log)) {
      return `${army(names.defender)} صمد ${arDigits(Math.ceil(log.durationMs / 1000))} ثانية`;
    }
    return `${army(names.defender)} صمد ${arDigits(s.rounds)} جولة`;
  }
  return `${army(names[s.winner])} كسب`;
}

/** A factual terminal reason and one recorded event, not an inferred explanation of victory. */
export function resultEvidence(any: AnySimLog): string {
  const log = asLegacy(any);
  const reason =
    log.summary.reason === 'timeout'
      ? 'الوقت خلص والمدافع صمد'
      : log.summary.reason === 'undefended'
        ? 'الأرض من غير دفاع'
        : log.summary.reason === 'broken'
          ? 'صفوف الطرف الخاسر انهارت'
          : 'الطرف الخاسر خرج من المعركة';
  const broken = log.summary.brokenPieces.length;
  if (broken) return `${reason} • تحطم ${arDigits(broken)} حواجز`;
  const routed = isSimV4Log(log)
    ? log.events.filter((e) => e.kind === 'rout').length
    : log.rounds.flat().filter((e) => e.t === 'rout').length;
  if (routed) return `${reason} • انسحاب ${arDigits(routed)} فرق`;
  return reason;
}

export function lossLine(l: SideLosses): string {
  const parts = [`خسر ${arDigits(l.lost)}`];
  if (l.fled > 0) parts.push(`هرب ${arDigits(l.fled)}`);
  return parts.join(' · ');
}

const RESOURCE_AR: Record<string, string> = {
  food: 'أكل',
  wood: 'خشب',
  stone: 'حجر',
  iron: 'حديد',
  gold: 'دهب',
};

const BUILDING_AR: Record<string, string> = {
  farmland: 'المزرعة',
  forest: 'الحطّابة',
  quarry: 'المحجر',
  iron_mine: 'منجم الحديد',
  pasture: 'المرعى',
  gold_vein: 'منجم الدهب',
  barracks: 'الثكنة',
  fort: 'الحصن',
  watchtower: 'برج المراقبة',
  houses: 'البيوت',
  storehouse: 'المخزن',
};

/** What the result did (GDD §8 "النتيجة"), one line, or null when nothing changed hands. */
export function effectLine(
  effect: {
    readonly occupied?: boolean;
    readonly loot?: Readonly<Record<string, number>>;
    readonly burned?: string;
    readonly dummy?: string;
  },
  winner: SimSideId,
  kind: 'march' | 'training',
  attackerSurvivors?: number,
): string {
  if (kind === 'training') return 'تدريب: مفيش خساير بجد، جرّب تشكيلة تانية';
  if (winner === 'defender')
    return attackerSurvivors === 0
      ? 'الهجوم اتصد ومحدش من الجيش المهاجم رجع'
      : 'الهجوم اتصد والجيش رجع باللي فاضل منه';
  if (effect.occupied) return 'الإقليم اتاخد وبقى ملك المهاجم';
  if (effect.burned) return `اتحرق: ${BUILDING_AR[effect.burned] ?? effect.burned} نزل مستوى`;
  const loot = Object.entries(effect.loot ?? {}).filter(([, n]) => n > 0);
  if (loot.length)
    return `اتنهب: ${loot.map(([r, n]) => `${arDigits(n)} ${RESOURCE_AR[r] ?? r}`).join('، ')}`;
  return 'المهاجم كسب المعركة';
}

// ---------------------------------------------------------------------------------------------- key moments

/** The short banner across the arena for a staged moment (batch 2). */
export function momentBanner(any: AnySimLog, m: KeyMoment): string {
  const log = asLegacy(any);
  switch (m.kind) {
    case 'firstBlood':
      return 'أول فرقة وقعت!';
    case 'counterKill':
      return 'ضربة مضادة!';
    case 'critKill':
      return 'ضربة قاضية!';
    case 'abilityTurn': {
      if (isSimV4Log(log)) {
        const atT = m.tMs ?? 0;
        const cast = log.events.find(
          (e): e is Extract<SimV4Event, { kind: 'cast' }> =>
            e.kind === 'cast' && e.s === m.squad && Math.abs(e.t - atT) <= 50,
        );
        return cast ? `${ABILITY_AR[cast.ability]}!` : 'قدرة خاصة!';
      }
      const round = log.rounds[m.round - 1] ?? [];
      const cast = round.find(
        (e): e is Extract<SimEvent, { t: 'cast' }> => e.t === 'cast' && e.s === m.squad,
      );
      return cast ? `${ABILITY_AR[cast.ability]}!` : 'قدرة خاصة!';
    }
    case 'breach':
      return `${PIECE_AR[log.pieces[m.piece ?? -1]?.kind ?? 'wall']} وقع!`;
    case 'healerDown':
      return 'الحكما وقعوا!';
    case 'routCascade':
      return 'الصفوف بتنهار!';
    case 'lastStand':
      return 'آخر فرقة واقفة!';
    case 'comeback':
      return 'قلبوا المعركة!';
    case 'collapse':
      return 'الصفوف انهارت!';
  }
}

/** The narration line for a staged moment's round/timestamp (it wins over the usual line). */
export function momentLine(any: AnySimLog, m: KeyMoment, names: SideNames): string {
  const log = asLegacy(any);
  const who = (id: number | null) => {
    const s = id === null ? undefined : log.squads[id];
    return s ? `${UNIT_AR[s.unit]} ${names[s.side]}` : 'فرقة';
  };
  const killer = (id: number | null): string | null => {
    if (id === null) return null;
    if (isSimV4Log(log)) {
      const atT = m.tMs ?? 0;
      const hits = log.events.filter(
        (e): e is Extract<SimV4Event, { kind: 'hit' }> =>
          e.kind === 'hit' &&
          e.target === id &&
          e.t <= atT &&
          atT - e.t <= 1000 &&
          (m.kind !== 'counterKill' || Boolean(e.counter)),
      );
      const best = hits.sort((a, b) => (a.t === atT ? 1 : 0) - (b.t === atT ? 1 : 0) || b.dmg - a.dmg).at(-1);
      return best ? who(best.s) : null;
    }
    const round = log.rounds[m.round - 1] ?? [];
    const hits = round.filter(
      (e): e is Extract<SimEvent, { t: 'hit' }> =>
        e.t === 'hit' && e.to === id && (m.kind !== 'counterKill' || Boolean(e.counter)),
    );
    const best = hits.sort((a, b) => (b.t === 'hit' ? b.dmg : 0) - (a.t === 'hit' ? a.dmg : 0))[0];
    return best ? who(best.s) : null;
  };
  switch (m.kind) {
    case 'firstBlood': {
      const k = killer(m.squad);
      return k ? `أول دم: ${k} وقّعوا ${who(m.squad)}` : `أول دم: ${who(m.squad)} خرجوا من الساحة`;
    }
    case 'counterKill': {
      const k = killer(m.squad);
      return k ? `${k} كسروا ${who(m.squad)}: ضربة مضادة` : `${who(m.squad)} وقعوا قدام اللي بيكسرهم`;
    }
    case 'critKill': {
      const k = killer(m.squad);
      return k ? `ضربة قاضية! ${k} خلّصوا على ${who(m.squad)}` : `ضربة قاضية على ${who(m.squad)}`;
    }
    case 'abilityTurn': {
      if (isSimV4Log(log)) {
        const atT = m.tMs ?? 0;
        const cast = log.events.find(
          (e): e is Extract<SimV4Event, { kind: 'cast' }> =>
            e.kind === 'cast' && e.s === m.squad && Math.abs(e.t - atT) <= 50,
        );
        return cast ? castDescription(cast, who(m.squad)) : `${who(m.squad)} نفّذوا قدرة خاصة!`;
      }
      const round = log.rounds[m.round - 1] ?? [];
      const cast = round.find(
        (e): e is Extract<SimEvent, { t: 'cast' }> => e.t === 'cast' && e.s === m.squad,
      );
      return cast ? castDescription(cast, who(m.squad)) : `${who(m.squad)} نفّذوا قدرة خاصة!`;
    }
    case 'breach': {
      const piece = PIECE_AR[log.pieces[m.piece ?? -1]?.kind ?? 'wall'];
      return `${piece} وقع! ${who(m.squad)} فتحوا الطريق`;
    }
    case 'healerDown':
      return `${who(m.squad)} وقعوا، ومفيش حد يداوي الجرحى`;
    case 'routCascade':
      return `${army(names[m.side])} بيتفرط: فرقة ورا التانية بتهرب`;
    case 'lastStand':
      return `${army(names[m.side])} فاضل له فرقة واحدة: ${UNIT_AR[log.squads[m.squad ?? -1]?.unit ?? 'levy']}`;
    case 'comeback':
      return `${army(names[m.side])} قلب المعركة بعد ما كان متأخر!`;
    case 'collapse':
      return `صفوف ${army(names[m.side])} انهارت`;
  }
}
