/**
 * Combat Hex primary deterministic simulator (`sim_version: 11`).
 * Pure and seeded: same formations + terrain + seed = same output, zero `Math.random()`.
 */
import {
  BATTLE_SIM_HEX,
  V6X_TERRAINS,
  V6X_TYPES,
  type BattleSimHexConfig,
  type V6xTerrain,
  type V6xType,
} from '../../config/battleSimHex.ts';
import { LOADOUT_V12, type RelicId } from '../../config/loadoutV12.ts';
import {
  COMBAT_V6_MAX_PER_SIDE,
  type CombatHexLoadout,
  type CombatHexLog,
  type CombatHexLogUnit,
  type CombatV6Fighter,
  type CombatV6Input,
  type CombatV6Result,
  type CombatV6SideResult,
  type CombatV6Survivor,
  type HexCell,
  type HexEvent,
  type HexHitKind,
  type V6xPassiveId,
  type V6xSideId,
  type V6xSkillId,
} from './types.ts';

function validateSide(name: string, fighters: readonly CombatV6Fighter[], cfg: BattleSimHexConfig): void {
  if (!Array.isArray(fighters)) throw new RangeError(`${name}: fighters must be an array`);
  if (fighters.length < 1) throw new RangeError(`${name}: at least 1 fighter is required`);
  if (fighters.length > COMBAT_V6_MAX_PER_SIDE) {
    throw new RangeError(`${name}: at most ${COMBAT_V6_MAX_PER_SIDE} fighters (got ${fighters.length})`);
  }
  fighters.forEach((f, i) => {
    if (!(V6X_TYPES as readonly string[]).includes(f.type)) {
      throw new RangeError(`${name}[${i}]: unknown type ${String(f.type)}`);
    }
    if (!Number.isInteger(f.level) || f.level < cfg.levels.min || f.level > cfg.levels.max) {
      throw new RangeError(`${name}[${i}]: level must be an integer ${cfg.levels.min}-${cfg.levels.max}`);
    }
    if (!Number.isFinite(f.x) || !Number.isFinite(f.y)) {
      throw new RangeError(`${name}[${i}]: x and y must be finite numbers`);
    }
  });
}

export function validateCombatV6Input(input: CombatV6Input, cfg: BattleSimHexConfig = BATTLE_SIM_HEX): void {
  validateSide('attacker', input.attacker, cfg);
  validateSide('defender', input.defender, cfg);
  if (!(V6X_TERRAINS as readonly string[]).includes(input.terrain)) {
    throw new RangeError(`unknown terrain ${String(input.terrain)}`);
  }
  if (typeof input.seed !== 'string' || input.seed.length === 0) {
    throw new RangeError('seed must be a non-empty string');
  }
}

export const HEX_DIRS = {
  even: [
    [-1, -1],
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
  ],
  odd: [
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 0],
  ],
} as const;

export const hexCellX = (p: HexCell): number => p.c + (p.r & 1 ? 0.5 : 0);
export const hexCellY = (p: HexCell): number => p.r * 0.866;

export function hexCellDist(a: HexCell, b: HexCell): number {
  const aq = a.c - ((a.r - (a.r & 1)) >> 1);
  const bq = b.c - ((b.r - (b.r & 1)) >> 1);
  const dq = aq - bq;
  const dr = a.r - b.r;
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
}

const flat = (a: HexCell, b: HexCell): number =>
  Math.hypot(hexCellX(a) - hexCellX(b), hexCellY(a) - hexCellY(b));

export const mirrorHexCell = (f: HexCell, cfg: BattleSimHexConfig = BATTLE_SIM_HEX): HexCell => ({
  c: cfg.cols - 1 - f.c,
  r: cfg.rows - 1 - f.r,
});

/** Maps a hex deploy cell (c: 0..6, r: 6..9, r=6 front) to an integer point in the side's own deploy frame (0..100 x 0..100). */
export function hexCellToOwnFrame(c: number, r: number): { readonly x: number; readonly y: number } {
  return {
    x: Math.round(8 + (c + (r & 1 ? 0.5 : 0)) * 13),
    y: Math.round(14 + (9 - r) * 24),
  };
}

/** All 28 hex deploy cells (c: 0..6, r: 6..9) paired with their own-frame integer (x, y). */
export const HEX_DEPLOY_CELLS: readonly (HexCell & { readonly x: number; readonly y: number })[] = (() => {
  const out: (HexCell & { readonly x: number; readonly y: number })[] = [];
  for (let r = 6; r < 10; r++) {
    for (let c = 0; c < 7; c++) {
      out.push({ c, r, ...hexCellToOwnFrame(c, r) });
    }
  }
  return out;
})();

/** Maps any own-frame (x, y) to the nearest free hex deploy cell (c: 0..6, r: 6..9). */
export function ownFrameToHexCell(x: number, y: number, taken: ReadonlySet<string>): HexCell {
  let best = HEX_DEPLOY_CELLS[0] as HexCell & { readonly x: number; readonly y: number };
  let bd = Infinity;
  for (const cell of HEX_DEPLOY_CELLS) {
    if (taken.has(`${cell.c},${cell.r}`)) continue;
    const d = Math.hypot(cell.x - x, cell.y - y);
    if (d < bd) {
      bd = d;
      best = cell;
    }
  }
  return { c: best.c, r: best.r };
}

/** Maps a world-space fighter coordinate (defender top-left, attacker bottom-right) to a unique own-seat hex cell. */
export function worldToHexCell(x: number, y: number, side: V6xSideId, taken: ReadonlySet<string>): HexCell {
  const ox = side === 'defender' ? x : BATTLE_SIM_HEX.arenaWidth - x;
  const oy = side === 'defender' ? y : BATTLE_SIM_HEX.arenaHeight - y;
  return ownFrameToHexCell(ox, oy, taken);
}

function makeRng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let x = Math.imul(h ^ (h >>> 15), 1 | h);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

interface U {
  id: number;
  inputIndex: number;
  side: V6xSideId;
  type: V6xType;
  level: number;
  at: HexCell;
  hp: number;
  maxHp: number;
  atk: number;
  healAmt: number;
  range: number;
  stepMs: number;
  chargeMult: number;
  alive: boolean;
  freeAt: number;
  target: U | null;
  commit: number;
  tauntedBy: U | null;
  tauntUntil: number;
  guardUntil: number;
  tauntAt: number;
  braceAt: number;
  volleyAt: number;
  sweepAt: number;
  cauldronAt: number;
  antidoteAt: number;
  shredUntil: number;
  burnUntil: number;
  shield: number;
  shieldUntil: number;
  chargeAt: number;
  rideAt: number;
  post: boolean;
  track: Set<number>;
  usedEmber?: boolean;
  pushAt: number;
  walkUntil: number;
  energy: number;
}

interface Pending {
  t: number;
  order: number;
  run: () => void;
}

const emptyCounts = (): Record<V6xType, { start: number; remaining: number; lost: number }> =>
  Object.fromEntries(V6X_TYPES.map((t) => [t, { start: 0, remaining: 0, lost: 0 }])) as Record<
    V6xType,
    { start: number; remaining: number; lost: number }
  >;

const emptyCasts = (): Record<V6xSkillId, number> => ({
  wall: 0,
  sweep: 0,
  brace: 0,
  charge: 0,
  rain: 0,
  cauldron: 0,
  antidote: 0,
});

const emptyPassives = (): Record<V6xPassiveId, number> => ({
  sanad_stop: 0,
  haddam_crack: 0,
  sakhr_shoulder: 0,
  barq_flank: 0,
  watar_eye: 0,
  shoela_oil: 0,
  balsam_bandage: 0,
});

function terrainMult(
  terrain: V6xTerrain,
  type: V6xType,
  stat: 'dmg' | 'chargeDmg' | 'heal' | 'range' | 'speed',
): number {
  let m = 1;
  for (const mod of BATTLE_SIM_HEX.terrains[terrain].mods) {
    if (mod.type === type && mod.stat === stat) m *= mod.mult;
  }
  return m;
}

export function simulateCombatHex(
  input: CombatV6Input,
  cfg: BattleSimHexConfig = BATTLE_SIM_HEX,
  loadout?: CombatHexLoadout,
): { result: CombatV6Result; log: CombatHexLog } {
  validateCombatV6Input(input);
  const hasLoadout = Boolean(loadout?.attackerRelic || loadout?.defenderRelic || loadout?.defenderTrap);
  const sideRelic: Record<V6xSideId, RelicId | undefined> = {
    attacker: loadout?.attackerRelic,
    defender: loadout?.defenderRelic,
  };
  const activeTrap = loadout?.defenderTrap ? { ...loadout.defenderTrap, spent: false } : null;
  const rng = makeRng(input.seed);
  const events: HexEvent[] = [];
  if (sideRelic.attacker) events.push({ t: 0, k: 'relic', side: 'attacker', id: sideRelic.attacker });
  if (sideRelic.defender) events.push({ t: 0, k: 'relic', side: 'defender', id: sideRelic.defender });
  const T = cfg.types;
  const units: U[] = [];

  for (const side of ['attacker', 'defender'] as const) {
    const src = side === 'attacker' ? input.attacker : input.defender;
    const taken = new Set<string>();
    const placed = src.map((f, inputIndex) => {
      const cell = worldToHexCell(f.x, f.y, side, taken);
      taken.add(`${cell.c},${cell.r}`);
      return { f, inputIndex, cell };
    });
    placed.sort((a, b) => a.cell.r - b.cell.r || a.cell.c - b.cell.c || a.inputIndex - b.inputIndex);

    for (const { f, inputIndex, cell } of placed) {
      const p = side === 'attacker' ? cell : mirrorHexCell(cell, cfg);
      const base = T[f.type];
      const lvDiff = f.level - cfg.levels.base;
      const hpDmgScale = 1 + lvDiff * cfg.levels.hpDmgPerLevel;
      const flatScale = 1 + lvDiff * cfg.levels.flatPerLevel;
      const relic = sideRelic[side];
      const isBack = f.type === 'archer' || f.type === 'sapper' || f.type === 'hakim';
      const isFront = f.type === 'shieldbearer' || f.type === 'halberdier' || f.type === 'swordsman';
      const relicHpMult =
        relic === 'mirage_veil' && isBack
          ? LOADOUT_V12.relics.mirage_veil.backlineHpMult
          : relic === 'ember_banner'
            ? LOADOUT_V12.relics.ember_banner.armyHpMult
            : 1;
      const relicStepMult =
        relic === 'iron_tether' && isFront ? LOADOUT_V12.relics.iron_tether.frontlineStepMult : 1;
      const hp = Math.round(base.hp * hpDmgScale * relicHpMult);
      const atk = base.atk * hpDmgScale * terrainMult(input.terrain, f.type, 'dmg');
      const healAmt = (base.heal ?? 0) * flatScale * terrainMult(input.terrain, f.type, 'heal');
      const range = Math.max(1, Math.round(base.range * terrainMult(input.terrain, f.type, 'range')));
      const stepMs = Math.max(
        180,
        Math.round((base.stepMs / terrainMult(input.terrain, f.type, 'speed')) * relicStepMult),
      );
      const chargeMult = cfg.ride.charge.mult * terrainMult(input.terrain, f.type, 'chargeDmg');

      units.push({
        id: units.length,
        inputIndex,
        side,
        type: f.type,
        level: f.level,
        at: p,
        hp,
        maxHp: hp,
        atk,
        healAmt,
        range,
        stepMs,
        chargeMult,
        alive: true,
        freeAt: (f.type === 'cavalry' ? cfg.ride.startAtMs : cfg.startMs) + rng() * cfg.startJitterMs,
        target: null,
        commit: 0,
        tauntedBy: null,
        tauntUntil: 0,
        guardUntil: 0,
        tauntAt: 0,
        braceAt: 0,
        volleyAt: cfg.volley.firstMs + rng() * 1500,
        sweepAt: 0,
        cauldronAt: cfg.shoela.firstMs,
        antidoteAt: cfg.balsam.firstMs,
        shredUntil: 0,
        burnUntil: 0,
        shield: 0,
        shieldUntil: 0,
        chargeAt: 0,
        rideAt: 0,
        track: new Set(),
        pushAt: 0,
        walkUntil: 0,
        energy: cfg.energy.start[f.type],
        post: (f.type === 'shieldbearer' || f.type === 'halberdier') && cell.r >= cfg.rows - cfg.guard.rows,
      });
    }
  }

  const logUnits: CombatHexLogUnit[] = units.map((u) => ({
    id: u.id,
    side: u.side,
    type: u.type,
    level: u.level,
    c: u.at.c,
    r: u.at.r,
    maxHp: u.maxHp,
    energy: u.energy,
  }));

  const key = (p: HexCell) => p.r * cfg.cols + p.c;
  const board: (U | null)[] = new Array<U | null>(cfg.cols * cfg.rows).fill(null);
  for (const u of units) board[key(u.at)] = u;

  const around = (p: HexCell, side: V6xSideId): HexCell[] =>
    [0, 1, 2, 3, 4, 5]
      .map(
        (i) =>
          (p.r & 1 ? HEX_DIRS.odd : HEX_DIRS.even)[(side === 'attacker' ? i : i + 3) % 6] as
            | readonly [-1, -1]
            | readonly [0, -1]
            | readonly [1, 0]
            | readonly [0, 1]
            | readonly [-1, 1]
            | readonly [-1, 0]
            | readonly [1, -1]
            | readonly [1, 1],
      )
      .map(([dc, dr]) => ({ c: p.c + dc, r: p.r + dr }))
      .filter((q) => q.c >= 0 && q.c < cfg.cols && q.r >= 0 && q.r < cfg.rows);

  let t = 0;
  let rage = 0;
  let order = 0;
  const pending: Pending[] = [];
  const later = (ms: number, run: () => void) => pending.push({ t: t + ms, order: order++, run });
  const contact = { attacker: false, defender: false };
  let blows: { s: U; target: U; dmg: number; hit: HexHitKind; noContact?: true; noEnergy?: true }[] = [];

  const totalDamage: Record<V6xSideId, number> = { attacker: 0, defender: 0 };
  const healingDone: Record<V6xSideId, number> = { attacker: 0, defender: 0 };
  const casts = emptyCasts();
  const passiveProcs = emptyPassives();
  let firstCastMs: number | null = null;
  const markCast = (skill: V6xSkillId) => {
    casts[skill] += 1;
    if (firstCastMs === null) firstCastMs = t;
  };

  const charged = (u: U, clock: number) => (cfg.energy.on ? u.energy >= cfg.energy.max : t >= clock);
  const gain = (u: U, n: number) => {
    if (u.alive) u.energy = Math.min(cfg.energy.max, u.energy + n);
  };

  let stageUntil = 0;
  const stageFree = () => !cfg.stage.on || t >= stageUntil;
  const takeStage = (ms: number) => {
    stageUntil = Math.max(stageUntil, t + ms);
  };

  const foes = (u: U) => units.filter((e) => e.alive && e.side !== u.side);
  const allies = (u: U) => units.filter((a) => a.alive && a.side === u.side);
  const isFoot = (u: U) => u.type === 'shieldbearer' || u.type === 'swordsman' || u.type === 'halberdier';
  const isBackline = (u: U) => u.type === 'archer' || u.type === 'sapper' || u.type === 'hakim';
  const rear = (u: U): HexCell[] =>
    around(u.at, u.side).filter((q) => (u.side === 'attacker' ? q.r > u.at.r : q.r < u.at.r));
  const backed = (u: U): boolean =>
    rear(u).some((q) => {
      const a = board[key(q)];
      return !!a && a.side === u.side && isFoot(a);
    });

  const jump = (u: U, to: HexCell): boolean => {
    board[key(u.at)] = null;
    u.at = to;
    board[key(to)] = u;
    let rooted = false;
    if (
      activeTrap &&
      !activeTrap.spent &&
      u.side === 'attacker' &&
      (activeTrap.id === 'quicksand_sigil' || activeTrap.id === 'oil_rune')
    ) {
      const trapCell: HexCell = { c: activeTrap.c, r: activeTrap.r };
      const rad =
        activeTrap.id === 'quicksand_sigil'
          ? LOADOUT_V12.traps.quicksand_sigil.triggerRadius
          : LOADOUT_V12.traps.oil_rune.triggerRadius;
      if (hexCellDist(to, trapCell) <= rad) {
        activeTrap.spent = true;
        events.push({ t, k: 'trap', id: activeTrap.id, at: trapCell, target: u.id });
        if (activeTrap.id === 'quicksand_sigil') {
          stun(u, LOADOUT_V12.traps.quicksand_sigil.rootMs);
          rooted = true;
        } else if (activeTrap.id === 'oil_rune') {
          const burnDur = LOADOUT_V12.traps.oil_rune.burnDurMs;
          const stepMs = Math.round(burnDur / 4);
          const tickDmg = LOADOUT_V12.traps.oil_rune.burnDmgPerSec * 0.9;
          const trapOwner = units.find((x) => x.side === 'defender') as U;
          for (let step = 1; step <= 4; step++) {
            later(step * stepMs, () => {
              for (const victim of units) {
                if (victim.alive && victim.side === 'attacker' && hexCellDist(victim.at, trapCell) <= 1) {
                  victim.burnUntil = Math.max(victim.burnUntil, t + stepMs + 100);
                  blows.push({ s: trapOwner, target: victim, dmg: tickDmg, hit: 'burn', noContact: true });
                }
              }
            });
          }
        }
      }
    }
    return rooted;
  };

  const stun = (u: U, ms: number) => {
    if (!u.alive) return;
    const dur =
      sideRelic[u.side] === 'iron_tether' && isFoot(u)
        ? Math.round(ms * LOADOUT_V12.relics.iron_tether.stunDurationMult)
        : ms;
    u.commit++;
    u.freeAt = Math.max(u.freeAt, t + dur);
    events.push({ t, k: 'stun', s: u.id, ms: dur });
  };

  const commitTo = (u: U, ms: number, run: () => void) => {
    const c = u.commit;
    later(ms, () => {
      if (u.alive && u.commit === c) run();
      else if (u.alive) events.push({ t, k: 'cancel', s: u.id });
    });
  };

  const pendingDmgTo = (e: U): number => {
    let sum = 0;
    for (const b of blows) if (b.target === e) sum += b.dmg;
    return sum;
  };

  const shove = (u: U, e: U) => {
    if (sideRelic[e.side] === 'iron_tether' && isFoot(e)) return;
    if (
      !cfg.push.on ||
      u.type !== 'shieldbearer' ||
      t < u.pushAt ||
      !isFoot(e) ||
      !backed(u) ||
      backed(e) ||
      t < e.walkUntil
    )
      return;
    const shieldNow = t < e.shieldUntil ? e.shield : 0;
    if (e.hp + shieldNow - pendingDmgTo(e) <= 0) return;
    if (u.side === 'attacker' ? e.at.r >= u.at.r : e.at.r <= u.at.r) return;
    const to = rear(e)
      .filter((q) => !board[key(q)])
      .sort((a, b) => flat(b, u.at) - flat(a, u.at))[0];
    if (!to) return;
    const hole = e.at;
    u.pushAt = t + cfg.push.cooldownMs;
    takeStage(cfg.push.stunMs);
    passiveProcs.sanad_stop += 1;
    events.push({ t, k: 'push', s: e.id, by: u.id, from: hole, to, ms: cfg.push.stepMs });
    jump(e, to);
    stun(e, cfg.push.stunMs);
    events.push({ t, k: 'move', s: u.id, from: u.at, to: hole, ms: cfg.push.stepMs });
    jump(u, hole);
    u.walkUntil = t + cfg.push.stepMs;
    u.freeAt = Math.max(u.freeAt, t + cfg.push.stepMs);
    u.commit++;
  };

  const consumeEmber = (s: U): number => {
    if (sideRelic[s.side] === 'ember_banner' && !s.usedEmber) {
      s.usedEmber = true;
      return LOADOUT_V12.relics.ember_banner.firstSkillMult;
    }
    return 1;
  };

  const strike = (s: U, target: U, mult: number, hit: HexHitKind, armorIgnoreOverride?: number) => {
    const roll = 1 - cfg.variance + rng() * cfg.variance * 2;
    const guard = t < target.guardUntil ? cfg.taunt.takenMult : 1;
    const baseArmor = Math.max(
      0,
      T[target.type].armor - (t < target.shredUntil ? cfg.haddam.shredAmount : 0),
    );
    const ignore = armorIgnoreOverride ?? (s.type === 'swordsman' ? cfg.haddam.armorIgnore : 0);
    const armor = baseArmor * (1 - ignore);
    const flatScale = 1 + (s.level - cfg.levels.base) * cfg.levels.flatPerLevel;
    const baseAtk = hit === 'burn' ? cfg.shoela.burnTickDmg * flatScale : s.atk;
    const edge = s.side === 'defender' ? cfg.defenderEdge : 1;
    const dmg = baseAtk * mult * roll * (1 - armor) * guard * edge * (1 + rage * cfg.ragePerStep);
    blows.push({ s, target, dmg, hit });
  };

  const nearestIn = (u: U, list: U[]): U | null => {
    let best: U | null = null;
    let bs = Infinity;
    for (const e of list) {
      const s = hexCellDist(u.at, e.at) * 100 + flat(u.at, e.at) * 10 + e.hp / e.maxHp;
      if (s < bs) {
        bs = s;
        best = e;
      }
    }
    return best;
  };

  const hiddenByMirage = (u: U, e: U): boolean =>
    (u.type === 'archer' || u.type === 'sapper') &&
    t < LOADOUT_V12.relics.mirage_veil.untargetableMs &&
    sideRelic[e.side] === 'mirage_veil' &&
    isBackline(e);

  const pickTarget = (u: U, range: number): U | null => {
    if (t < u.tauntUntil && u.tauntedBy?.alive && hexCellDist(u.at, u.tauntedBy.at) <= range)
      return u.tauntedBy;
    if (u.target?.alive && !hiddenByMirage(u, u.target) && hexCellDist(u.at, u.target.at) <= range)
      return u.target;
    const inReach = foes(u).filter((e) => !hiddenByMirage(u, e) && hexCellDist(u.at, e.at) <= range);
    if (u.type === 'swordsman') {
      const armored = inReach.filter((e) => T[e.type].armor > 0);
      if (armored.length) return nearestIn(u, armored);
    }
    return nearestIn(u, inReach);
  };

  const attack = (u: U, e: U) => {
    const c = T[u.type];
    u.target = e;
    const braced = u.type === 'halberdier' && charged(u, u.braceAt);
    const hit: HexHitKind = braced ? 'brace' : 'attack';
    if (braced) {
      u.braceAt = t + cfg.brace.cooldownMs;
      u.energy = 0;
      markCast('brace');
    }
    events.push({ t, k: 'windup', s: u.id, target: e.id, ms: c.windupMs, hit });
    u.freeAt = t + c.cycleMs * (cfg.cycleJitter ? 1 + (rng() * 2 - 1) * cfg.cycleJitter : 1);
    commitTo(u, c.windupMs, () => {
      if (u.type === 'archer' || u.type === 'sapper') {
        if (!e.alive) {
          events.push({ t, k: 'cancel', s: u.id });
          u.freeAt = t + cfg.retargetMs;
          return;
        }
        const ms = Math.max(120, hexCellDist(u.at, e.at) * cfg.arrowMsPerCell);
        events.push({ t, k: u.type === 'sapper' ? 'flask' : 'arrow', s: u.id, target: e.id, ms });
        later(ms, () => {
          if (e.alive) {
            if (activeTrap && !activeTrap.spent && activeTrap.id === 'mirror_ward' && e.side === 'defender') {
              activeTrap.spent = true;
              events.push({ t, k: 'trap', id: 'mirror_ward', at: e.at, target: u.id });
              if (u.alive) {
                const roll = 1 - cfg.variance + rng() * cfg.variance * 2;
                const guard = t < u.guardUntil ? cfg.taunt.takenMult : 1;
                const armor = Math.max(0, T[u.type].armor - (t < u.shredUntil ? cfg.haddam.shredAmount : 0));
                const edge = cfg.defenderEdge;
                const dmg =
                  u.atk *
                  LOADOUT_V12.traps.mirror_ward.reflectShare *
                  roll *
                  (1 - armor) *
                  guard *
                  edge *
                  (1 + rage * cfg.ragePerStep);
                blows.push({
                  s: e,
                  target: u,
                  dmg,
                  hit: u.type === 'sapper' ? 'flask' : 'attack',
                  noContact: true,
                  noEnergy: true,
                });
              }
              return;
            }
            strike(u, e, 1, 'attack');
            if (u.type === 'sapper') {
              const spot = e.at;
              for (const x of foes(u))
                if (x !== e && hexCellDist(x.at, spot) <= 1) strike(u, x, cfg.shoela.splashMult, 'flask');
            }
          } else events.push({ t, k: 'miss', s: u.id, target: e.id });
        });
        return;
      }
      if (!e.alive || hexCellDist(u.at, e.at) > u.range) {
        events.push({ t, k: 'cancel', s: u.id });
        u.freeAt = t + cfg.retargetMs;
        return;
      }
      const ember = braced ? consumeEmber(u) : 1;
      strike(u, e, (braced ? cfg.brace.mult : 1) * ember, hit);
      if (braced) stun(e, cfg.brace.stunMs);
      shove(u, e);
    });
  };

  const step = (u: U) => {
    const range = u.range;
    const enemies = foes(u);
    const from = new Map<number, HexCell | null>([[key(u.at), null]]);
    const depth = new Map<number, number>([[key(u.at), 0]]);
    const queue: HexCell[] = [u.at];
    let goal: HexCell | null = null;
    let goalFoe: U | null = null;
    let gs = Infinity;
    let close: HexCell | null = null;
    const nowGap = Math.min(...enemies.map((e) => hexCellDist(u.at, e.at)));
    let cs = nowGap * 100;
    for (let i = 0; i < queue.length; i++) {
      const p = queue[i] as HexCell;
      const d = depth.get(key(p)) as number;
      if (d * 100 - 150 > gs) break;
      for (const e of enemies) {
        const gap = hexCellDist(p, e.at);
        if (gap <= range) {
          const s = d * 100 - (e === u.target ? 101 : 0) + flat(u.at, p) * 8 + flat(p, e.at) * 4;
          if (s < gs) {
            gs = s;
            goal = p;
            goalFoe = e;
          }
        } else if (gap < nowGap && d > 0) {
          const s = gap * 100 + d * 10 + flat(p, e.at);
          if (s < cs) {
            cs = s;
            close = p;
          }
        }
      }
      for (const q of around(p, u.side)) {
        const k = key(q);
        if (board[k] || depth.has(k)) continue;
        depth.set(k, d + 1);
        from.set(k, p);
        queue.push(q);
      }
    }
    let p = goal ?? close;
    if (!p) {
      u.freeAt = t + 250;
      return;
    }
    if (goalFoe) u.target = goalFoe;
    for (let b = from.get(key(p)); b && key(b) !== key(u.at); b = from.get(key(p))) p = b;
    if (key(p) === key(u.at)) {
      u.freeAt = t + 250;
      return;
    }
    const ms = u.stepMs;
    events.push({ t, k: 'move', s: u.id, from: u.at, to: p, ms });
    jump(u, p);
    u.walkUntil = t + ms;
    u.freeAt = Math.max(u.freeAt, t + ms);
  };

  const pinned = (e: U, except: U): boolean =>
    e.freeAt > t &&
    e.target !== null &&
    e.target !== except &&
    e.target.alive &&
    hexCellDist(e.at, e.target.at) <= e.range;

  const spearFor = (u: U, at: HexCell): U | undefined =>
    foes(u)
      .filter(
        (e) =>
          e.type === 'halberdier' &&
          charged(e, e.braceAt) &&
          hexCellDist(e.at, at) <= e.range &&
          !pinned(e, u),
      )
      .sort((a, b) => flat(a.at, at) - flat(b.at, at) || a.id - b.id)[0];

  const stopHorse = (u: U, spear: U) => {
    spear.braceAt = t + cfg.brace.cooldownMs;
    spear.energy = 0;
    spear.target = u;
    passiveProcs.sakhr_shoulder += 1;
    events.push({ t, k: 'stopped', s: u.id, by: spear.id });
    strike(spear, u, cfg.ride.stopMult, 'brace');
    stun(u, cfg.ride.stopStunMs);
  };

  const route = (u: U): { path: HexCell[]; cost: number; prey: U } | null => {
    const enemies = foes(u);
    const prey = enemies.filter(isBackline);
    if (!prey.length) return null;
    const risk = (p: HexCell) => {
      let n = 0;
      for (const e of enemies) {
        if (isBackline(e)) continue;
        const d = hexCellDist(p, e.at);
        if (e.type === 'halberdier' && d <= e.range && !pinned(e, u)) n = Math.max(n, cfg.ride.inSpearReach);
        else if (d <= 1) n = Math.max(n, cfg.ride.nearEnemy);
      }
      return n;
    };
    const cost = new Map<number, number>([[key(u.at), 0]]);
    const from = new Map<number, HexCell>();
    const open: HexCell[] = [u.at];
    const done = new Set<number>();
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++)
        if (
          (cost.get(key(open[i] as HexCell)) as number) <
          (cost.get(key(open[bi] as HexCell)) as number) - 1e-9
        )
          bi = i;
      const p = open.splice(bi, 1)[0] as HexCell;
      if (done.has(key(p))) continue;
      done.add(key(p));
      const hit = prey.filter((e) => hexCellDist(p, e.at) <= 1).sort((a, b) => a.hp - b.hp || a.id - b.id)[0];
      if (hit) {
        const path: HexCell[] = [];
        for (let q: HexCell | undefined = p; q && key(q) !== key(u.at); q = from.get(key(q))) path.unshift(q);
        return { path, cost: cost.get(key(p)) as number, prey: hit };
      }
      for (const q of around(p, u.side)) {
        const k = key(q);
        if (board[k] || done.has(k)) continue;
        const c = (cost.get(key(p)) as number) + 1 + risk(q) + (u.track.has(k) ? cfg.ride.backtrack : 0);
        if (c < (cost.get(k) ?? Infinity) - 1e-9) {
          cost.set(k, c);
          from.set(k, p);
          open.push(q);
        }
      }
    }
    return null;
  };

  const go = (u: U): boolean => {
    if (foes(u).some((e) => e.type === 'cavalry' && hexCellDist(e.at, u.at) <= 1)) return false;
    if (foes(u).some((e) => isBackline(e) && hexCellDist(e.at, u.at) <= 1)) return false;
    const way = route(u);
    if (!way || way.cost > cfg.ride.closedAt) {
      if (foes(u).some(isBackline)) events.push({ t, k: 'closed', s: u.id });
      u.rideAt = t + cfg.ride.recheckMs;
      return false;
    }
    u.target = way.prey;
    const ch = cfg.ride.charge;
    const end = way.path.at(-1) as HexCell;
    if (
      charged(u, u.chargeAt) &&
      way.path.length >= ch.minCells &&
      way.path.length <= ch.maxCells &&
      hexCellDist(u.at, end) === way.path.length
    ) {
      u.chargeAt = t + ch.cooldownMs;
      u.energy = 0;
      markCast('charge');
      takeStage(ch.rearMs + ch.msPerCell * ch.maxCells + 200);
      events.push({ t, k: 'rear', s: u.id, target: way.prey.id, ms: ch.rearMs });
      u.freeAt = t + ch.rearMs;
      commitTo(u, ch.rearMs, () => {
        const g2 = route(u);
        if (!g2 || g2.path.length > ch.maxCells || g2.path.length < 1) {
          events.push({ t, k: 'cancel', s: u.id });
          u.freeAt = t;
          return;
        }
        const cut = g2.path.findIndex((p) => spearFor(u, p));
        const qCut =
          activeTrap && !activeTrap.spent && u.side === 'attacker' && activeTrap.id === 'quicksand_sigil'
            ? g2.path.findIndex(
                (p) =>
                  hexCellDist(p, {
                    c: (activeTrap as NonNullable<typeof activeTrap>).c,
                    r: (activeTrap as NonNullable<typeof activeTrap>).r,
                  }) <= LOADOUT_V12.traps.quicksand_sigil.triggerRadius,
              )
            : -1;
        if (qCut >= 0 && (cut < 0 || qCut <= cut)) {
          const to = g2.path[qCut] as HexCell;
          const ms = ch.msPerCell * (qCut + 1);
          events.push({ t, k: 'charge', s: u.id, target: g2.prey.id, from: u.at, to, ms });
          jump(u, to);
          u.target = g2.prey;
          u.freeAt = Math.max(u.freeAt, t + ms + 150);
          return;
        }
        const spear = cut >= 0 ? spearFor(u, g2.path[cut] as HexCell) : undefined;
        if (spear && cfg.energy.on) spear.energy = 0;
        const to = cut >= 0 ? (g2.path[cut] as HexCell) : (g2.path.at(-1) as HexCell);
        const ms = ch.msPerCell * (cut >= 0 ? cut + 1 : g2.path.length);
        events.push({ t, k: 'charge', s: u.id, target: g2.prey.id, from: u.at, to, ms });
        const rooted = jump(u, to);
        u.target = g2.prey;
        u.freeAt = Math.max(u.freeAt, t + ms + 150);
        if (rooted) {
          if (spear?.alive && cfg.energy.on) spear.energy = cfg.energy.max;
          return;
        }
        const chargeCommit = u.commit;
        later(ms, () => {
          if (!u.alive || u.commit !== chargeCommit) {
            if (spear?.alive && cfg.energy.on) spear.energy = cfg.energy.max;
            if (u.alive) events.push({ t, k: 'cancel', s: u.id });
            return;
          }
          if (spear?.alive && hexCellDist(spear.at, u.at) <= spear.range) {
            stopHorse(u, spear);
          } else {
            if (spear?.alive && cfg.energy.on) spear.energy = cfg.energy.max;
            if (g2.prey.alive && hexCellDist(g2.prey.at, u.at) <= 1) {
              u.track.clear();
              strike(u, g2.prey, u.chargeMult * consumeEmber(u), 'charge');
              stun(g2.prey, ch.stunMs);
            }
          }
        });
      });
      return true;
    }
    const to = way.path[0] as HexCell;
    const ms = Math.max(160, Math.round(cfg.ride.stepMs / terrainMult(input.terrain, 'cavalry', 'speed')));
    u.track.add(key(u.at));
    events.push({ t, k: 'move', s: u.id, from: u.at, to, ms, ride: true });
    jump(u, to);
    u.freeAt = Math.max(u.freeAt, t + ms);
    commitTo(u, ms, () => {
      const s = spearFor(u, u.at);
      if (s) stopHorse(u, s);
    });
    return true;
  };

  const ride = (u: U): boolean => {
    if (t < u.rideAt) return false;
    if (!contact[u.side] && t < cfg.ride.waitMs) {
      const near = foes(u).some((e) => hexCellDist(e.at, u.at) <= 2);
      const foot = units.some((a) => a.alive && a.side === u.side && isFoot(a));
      if (near || !foot) return near ? false : go(u);
      u.freeAt = t + 100;
      return true;
    }
    return go(u);
  };

  const taunt = (u: U): boolean => {
    if (!stageFree()) return false;
    const near = foes(u).filter((e) => hexCellDist(e.at, u.at) <= cfg.taunt.radius);
    if (near.length < 2 || units.some((a) => a.alive && a.side === u.side && a.guardUntil > t)) return false;
    u.tauntAt = t + cfg.taunt.cooldownMs;
    u.energy = 0;
    markCast('wall');
    takeStage(cfg.stage.tauntMs);
    u.guardUntil = t + cfg.taunt.ms;
    u.freeAt = t + cfg.taunt.castMs;
    for (const e of near) {
      e.tauntedBy = u;
      e.tauntUntil = t + cfg.taunt.ms;
    }
    events.push({ t, k: 'taunt', s: u.id, targets: near.map((e) => e.id), ms: cfg.taunt.ms });
    return true;
  };

  const sweep = (u: U): boolean => {
    if (!stageFree()) return false;
    const near = foes(u).filter((e) => hexCellDist(e.at, u.at) <= 1);
    if (near.length < 2 && !near.some((e) => e.type === 'shieldbearer')) return false;
    const primary = nearestIn(u, near) as U;
    u.target = primary;
    u.sweepAt = t + cfg.haddam.cooldownMs;
    u.energy = 0;
    markCast('sweep');
    takeStage(cfg.stage.sweepMs);
    events.push({ t, k: 'windup', s: u.id, target: primary.id, ms: cfg.haddam.windupMs, hit: 'sweep' });
    u.freeAt = t + T.swordsman.cycleMs * (cfg.cycleJitter ? 1 + (rng() * 2 - 1) * cfg.cycleJitter : 1);
    commitTo(u, cfg.haddam.windupMs, () => {
      const hitFoes = foes(u).filter((e) => hexCellDist(e.at, u.at) <= 1);
      if (!hitFoes.length) {
        events.push({ t, k: 'cancel', s: u.id });
        u.freeAt = t + cfg.retargetMs;
        return;
      }
      events.push({ t, k: 'sweep', s: u.id, targets: hitFoes.map((e) => e.id), ms: cfg.haddam.shredMs });
      const ember = consumeEmber(u);
      for (const e of hitFoes) {
        e.shredUntil = Math.max(e.shredUntil, t + cfg.haddam.shredMs);
        strike(u, e, cfg.haddam.sweepMult * ember, 'sweep');
      }
    });
    return true;
  };

  const volley = (u: U): boolean => {
    if (!stageFree()) return false;
    const v = cfg.volley;
    const enemies = foes(u).filter((e) => !hiddenByMirage(u, e));
    let best: U | null = null;
    let bs = v.minEnemies - 0.5;
    for (const e of enemies) {
      if (hexCellDist(u.at, e.at) > v.range) continue;
      const s = enemies.filter((x) => hexCellDist(x.at, e.at) <= 1).length - flat(u.at, e.at) * 0.01;
      if (s > bs) {
        bs = s;
        best = e;
      }
    }
    if (!best) return false;
    const at = best.at;
    u.volleyAt = t + v.cooldownMs;
    u.energy = 0;
    markCast('rain');
    takeStage(v.aimMs + v.fallMs + cfg.stage.afterMs);
    u.freeAt = t + T.archer.cycleMs;
    events.push({ t, k: 'aim', s: u.id, at, ms: v.aimMs });
    commitTo(u, v.aimMs, () => {
      events.push({ t, k: 'volley', s: u.id, at, ms: v.fallMs });
      const ember = consumeEmber(u);
      later(v.fallMs, () => {
        for (const e of foes(u)) if (hexCellDist(e.at, at) <= 1) strike(u, e, v.mult * ember, 'volley');
      });
    });
    return true;
  };

  const cauldron = (u: U): boolean => {
    if (!stageFree()) return false;
    const sh = cfg.shoela;
    const enemies = foes(u).filter((e) => !hiddenByMirage(u, e));
    let best: U | null = null;
    let bs = sh.minEnemies - 0.5;
    for (const e of enemies) {
      if (hexCellDist(u.at, e.at) > sh.range) continue;
      const s = enemies.filter((x) => hexCellDist(x.at, e.at) <= 1).length - flat(u.at, e.at) * 0.01;
      if (s > bs) {
        bs = s;
        best = e;
      }
    }
    if (!best) return false;
    const at = best.at;
    u.cauldronAt = t + sh.cooldownMs;
    u.energy = 0;
    markCast('cauldron');
    takeStage(sh.aimMs + sh.fallMs + cfg.stage.afterMs);
    u.freeAt = t + T.sapper.cycleMs;
    events.push({ t, k: 'aim', s: u.id, at, ms: sh.aimMs });
    commitTo(u, sh.aimMs, () => {
      events.push({ t, k: 'cauldron', s: u.id, at, ms: sh.fallMs, durMs: sh.burnDurMs });
      const ember = consumeEmber(u);
      const ticks = Math.max(1, Math.floor(sh.burnDurMs / sh.burnTickMs));
      for (let i = 0; i < ticks; i++) {
        later(sh.fallMs + i * sh.burnTickMs, () => {
          for (const e of foes(u)) {
            if (hexCellDist(e.at, at) <= 1) {
              e.burnUntil = Math.max(e.burnUntil, t + sh.burnTickMs + 100);
              strike(u, e, ember, 'burn', sh.burnArmorIgnore);
            }
          }
        });
      }
    });
    return true;
  };

  const antidote = (u: U): boolean => {
    if (!stageFree()) return false;
    const b = cfg.balsam;
    const friends = allies(u);
    let best: U | null = null;
    let bs = 0;
    for (const a of friends) {
      if (hexCellDist(u.at, a.at) > u.range) continue;
      const group = friends.filter((x) => hexCellDist(x.at, a.at) <= b.radius);
      const missing = group.reduce((n, x) => n + (x.maxHp - x.hp), 0);
      const burning = group.some((x) => t < x.burnUntil);
      if (missing < b.minMissing && !burning) continue;
      const score = missing + (burning ? 200 : 0);
      if (score > bs) {
        bs = score;
        best = a;
      }
    }
    if (!best) return false;
    const at = best.at;
    const targets = friends.filter((x) => hexCellDist(x.at, at) <= b.radius);
    u.antidoteAt = t + b.cooldownMs;
    u.energy = 0;
    markCast('antidote');
    takeStage(cfg.stage.antidoteMs);
    u.freeAt = t + T.hakim.cycleMs;
    events.push({ t, k: 'antidote', s: u.id, at, targets: targets.map((x) => x.id), ms: b.shieldMs });
    const flatScale =
      (1 + (u.level - cfg.levels.base) * cfg.levels.flatPerLevel) *
      terrainMult(input.terrain, 'hakim', 'heal');
    const healVal = b.heal * flatScale;
    const shieldVal = b.shield * flatScale;
    commitTo(u, b.castMs, () => {
      for (const a of targets) {
        if (!a.alive) continue;
        const before = a.hp;
        a.hp = Math.min(a.maxHp, a.hp + healVal);
        const healed = Math.round(a.hp - before);
        healingDone[u.side] += healed;
        a.shield = Math.max(a.shield, shieldVal);
        a.shieldUntil = Math.max(a.shieldUntil, t + b.shieldMs);
        a.burnUntil = 0;
        a.shredUntil = 0;
        events.push({
          t,
          k: 'heal',
          s: u.id,
          target: a.id,
          amount: healed,
          hp: Math.ceil(a.hp),
          kind: 'antidote',
        });
      }
    });
    return true;
  };

  const healAlly = (u: U): boolean => {
    const friends = allies(u).filter((a) => a.hp < a.maxHp && hexCellDist(u.at, a.at) <= u.range);
    if (!friends.length) return false;
    friends.sort(
      (a, b) => a.hp / a.maxHp - b.hp / b.maxHp || (a === u ? 1 : 0) - (b === u ? 1 : 0) || a.id - b.id,
    );
    const ally = friends[0] as U;
    const c = T.hakim;
    u.target = ally;
    events.push({ t, k: 'windup', s: u.id, target: ally.id, ms: c.windupMs, hit: 'attack' });
    u.freeAt = t + c.cycleMs * (cfg.cycleJitter ? 1 + (rng() * 2 - 1) * cfg.cycleJitter : 1);
    commitTo(u, c.windupMs, () => {
      if (!ally.alive || hexCellDist(u.at, ally.at) > u.range) {
        events.push({ t, k: 'cancel', s: u.id });
        u.freeAt = t + cfg.retargetMs;
        return;
      }
      const before = ally.hp;
      ally.hp = Math.min(ally.maxHp, ally.hp + u.healAmt);
      const healed = Math.round(ally.hp - before);
      healingDone[u.side] += healed;
      if (cfg.energy.on) gain(u, cfg.energy.perHit.hakim);
      events.push({
        t,
        k: 'heal',
        s: u.id,
        target: ally.id,
        amount: healed,
        hp: Math.ceil(ally.hp),
        kind: 'heal',
        ...(cfg.energy.on ? { es: Math.round(u.energy) } : {}),
      });
    });
    return true;
  };

  const stepHakim = (u: U) => {
    const friends = allies(u).filter((a) => a !== u);
    if (!friends.length) {
      u.freeAt = t + 250;
      return;
    }
    const hurt = friends.filter((a) => a.hp < a.maxHp);
    const pool = hurt.length ? hurt : friends;
    pool.sort(
      (a, b) =>
        a.hp / a.maxHp - b.hp / b.maxHp || hexCellDist(u.at, a.at) - hexCellDist(u.at, b.at) || a.id - b.id,
    );
    const goalAlly = pool[0] as U;
    if (hexCellDist(u.at, goalAlly.at) <= u.range) {
      u.freeAt = t + 250;
      return;
    }
    const from = new Map<number, HexCell | null>([[key(u.at), null]]);
    const depth = new Map<number, number>([[key(u.at), 0]]);
    const queue: HexCell[] = [u.at];
    let goal: HexCell | null = null;
    for (let i = 0; i < queue.length; i++) {
      const p = queue[i] as HexCell;
      const d = depth.get(key(p)) as number;
      if (hexCellDist(p, goalAlly.at) <= u.range) {
        goal = p;
        break;
      }
      for (const q of around(p, u.side)) {
        const k = key(q);
        if (board[k] || depth.has(k)) continue;
        depth.set(k, d + 1);
        from.set(k, p);
        queue.push(q);
      }
    }
    if (!goal) {
      u.freeAt = t + 250;
      return;
    }
    let p = goal;
    for (let b = from.get(key(p)); b && key(b) !== key(u.at); b = from.get(key(p))) p = b;
    if (key(p) === key(u.at)) {
      u.freeAt = t + 250;
      return;
    }
    const ms = u.stepMs;
    events.push({ t, k: 'move', s: u.id, from: u.at, to: p, ms });
    jump(u, p);
    u.walkUntil = t + ms;
    u.freeAt = Math.max(u.freeAt, t + ms);
  };

  const decide = (u: U) => {
    if (u.type === 'hakim') {
      if (charged(u, u.antidoteAt) && antidote(u)) return;
      if (healAlly(u)) return;
      stepHakim(u);
      return;
    }
    if (u.type === 'cavalry' && ride(u)) return;
    if (u.type === 'shieldbearer' && charged(u, u.tauntAt) && taunt(u)) return;
    if (u.type === 'swordsman' && charged(u, u.sweepAt) && sweep(u)) return;
    if (u.type === 'archer' && charged(u, u.volleyAt) && volley(u)) return;
    if (u.type === 'sapper' && charged(u, u.cauldronAt) && cauldron(u)) return;
    const e = pickTarget(u, u.range);
    if (e) {
      attack(u, e);
      return;
    }
    if (u.post) {
      const enemies = foes(u);
      const wake =
        enemies.some((x) => hexCellDist(x.at, u.at) <= cfg.guard.wakeRange) ||
        !enemies.some((x) => x.type === 'cavalry');
      if (!wake) {
        u.freeAt = t + 200;
        return;
      }
    }
    step(u);
  };

  let winner: V6xSideId | null = null;
  let reason: 'wiped' | 'timeout' = 'wiped';
  while (winner === null) {
    t += cfg.tickMs;
    const step2 = t < cfg.rageFromMs ? 0 : 1 + Math.floor((t - cfg.rageFromMs) / cfg.rageEveryMs);
    if (step2 !== rage) {
      rage = step2;
      events.push({ t, k: 'rage', step: rage });
    }

    const due = pending.filter((p) => p.t <= t).sort((a, b) => a.t - b.t || a.order - b.order);
    if (due.length) {
      for (const p of due) pending.splice(pending.indexOf(p), 1);
      for (const p of due) p.run();
    }

    const fell: { u: U; by: U }[] = [];
    for (const b of blows) {
      const was = b.target.hp;
      let dmgLeft = b.dmg;
      if (t < b.target.shieldUntil && b.target.shield > 0) {
        const absorbed = Math.min(b.target.shield, dmgLeft);
        b.target.shield -= absorbed;
        dmgLeft -= absorbed;
      }
      b.target.hp = Math.max(0, was - dmgLeft);
      totalDamage[b.s.side] += Math.round(b.dmg);
      if (cfg.energy.on) {
        if (b.hit === 'attack' && !b.noEnergy) gain(b.s, cfg.energy.perHit[b.s.type]);
        gain(b.target, (cfg.energy.perLife * Math.min(was, dmgLeft)) / b.target.maxHp);
      }
      events.push({
        t,
        k: 'hit',
        s: b.s.id,
        target: b.target.id,
        dmg: Math.round(b.dmg),
        hp: Math.ceil(b.target.hp),
        hit: b.hit,
        ...(cfg.energy.on ? { es: Math.round(b.s.energy), et: Math.round(b.target.energy) } : {}),
      });
      if (was > 0 && b.target.hp <= 0) fell.push({ u: b.target, by: b.s });
    }
    for (const b of blows) if (!b.noContact && isFoot(b.s)) contact[b.s.side] = true;
    blows = [];
    for (const { u, by } of fell) {
      u.alive = false;
      u.commit++;
      board[key(u.at)] = null;
      events.push({ t, k: 'death', s: u.id, killer: by.id });
    }

    const a = units.filter((u) => u.alive && u.side === 'attacker');
    const d = units.filter((u) => u.alive && u.side === 'defender');
    if (!a.length || !d.length) {
      winner = a.length ? 'attacker' : 'defender';
      break;
    }
    if (t >= cfg.maxMs) {
      const share = (l: U[], s: V6xSideId) =>
        l.reduce((n, u) => n + u.hp, 0) / units.filter((u) => u.side === s).reduce((n, u) => n + u.maxHp, 0);
      winner = share(a, 'attacker') > share(d, 'defender') ? 'attacker' : 'defender';
      reason = 'timeout';
      break;
    }

    const ready = units.filter((u) => u.alive && u.freeAt <= t);
    for (let i = ready.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [ready[i], ready[j]] = [ready[j] as U, ready[i] as U];
    }
    for (const u of ready) decide(u);
  }
  events.push({ t, k: 'end', winner, reason });

  const sideRes = (side: V6xSideId): CombatV6SideResult => {
    const byType = emptyCounts();
    const survivors: CombatV6Survivor[] = [];
    let hpSum = 0;
    let maxSum = 0;
    for (const u of units) {
      if (u.side !== side) continue;
      byType[u.type].start += 1;
      maxSum += u.maxHp;
      hpSum += Math.max(0, u.hp);
      if (u.alive) {
        byType[u.type].remaining += 1;
        survivors.push({
          index: u.inputIndex,
          type: u.type,
          level: u.level,
          hpShare: Math.round((u.hp / u.maxHp) * 1000) / 1000,
        });
      } else byType[u.type].lost += 1;
    }
    survivors.sort((x, y) => x.index - y.index);
    const start = side === 'attacker' ? input.attacker.length : input.defender.length;
    return {
      start,
      remaining: survivors.length,
      lost: start - survivors.length,
      byType,
      survivors,
      hpShare: maxSum > 0 ? Math.round((hpSum / maxSum) * 1000) / 1000 : 0,
    };
  };

  const result: CombatV6Result = {
    winner,
    reason,
    durationMs: t,
    attacker: sideRes('attacker'),
    defender: sideRes('defender'),
    totalDamage,
    healingDone,
    casts,
    passiveProcs,
    firstCastMs,
  };

  const log: CombatHexLog = {
    sim_version: hasLoadout ? 12 : cfg.simVersion,
    terrain: input.terrain,
    cols: cfg.cols,
    rows: cfg.rows,
    units: logUnits,
    events,
    summary: result,
    ...(hasLoadout && loadout ? { loadout } : {}),
  };

  return { result, log };
}
