/* eslint-disable @typescript-eslint/no-non-null-assertion */
/**
 * Combat V6x deterministic simulator (`sim_version: 10`).
 * Pure function: same format, sides and seed always produce the exact same V6xLog.
 * Zero `Math.random()`: the only luck is +-5% hit variance and start-mana jitter, both from `createRng(seed)`.
 * One entity per slot: a single fighter (solo12) or a squad of 5 whose HP is the sum of its members (squad8).
 */
import {
  BATTLE_SIM_V6X,
  type BattleSimV6xConfig,
  type V6xFormat,
  type V6xPriority,
  type V6xStance,
  type V6xTerrain,
  type V6xTerrainStat,
  type V6xType,
  type V6xTypeConfig,
} from '../../config/battleSimV6x.ts';
import { createRng } from '../../random.ts';
import { buildV6xGeometry } from './geometry.ts';
import type {
  V6xArena,
  V6xEvent,
  V6xFrame,
  V6xLog,
  V6xLogUnit,
  V6xPassiveId,
  V6xPoint,
  V6xResult,
  V6xSideId,
  V6xSideInput,
  V6xSkillId,
  V6xSnapshot,
} from './types.ts';

export const V6X_SKILL_BY_TYPE: Readonly<Record<V6xType, V6xSkillId>> = {
  shieldbearer: 'wall',
  swordsman: 'sweep',
  halberdier: 'brace',
  cavalry: 'charge',
  archer: 'rain',
  sapper: 'cauldron',
  hakim: 'antidote',
};

const FRONT_TYPES: ReadonlySet<V6xType> = new Set<V6xType>(['shieldbearer', 'swordsman', 'halberdier']);

interface U {
  readonly id: number;
  readonly side: V6xSideId;
  readonly type: V6xType;
  readonly tc: V6xTypeConfig;
  readonly stance: V6xStance;
  readonly priority: V6xPriority;
  waypoint: V6xPoint | null;
  /** Terrain multipliers on this unit's type (1 = untouched). */
  readonly mod: Readonly<Record<V6xTerrainStat, number>>;
  /** Cavalry: which side of the enemy line it swings round (0 = not decided). */
  flankSide: 0 | 1 | -1;
  /** Cavalry: after reaching the swing point, run straight at the target until this time. */
  flankLatch: number;
  /** Shield: stand here to cut a dash on its way to a back-liner. */
  icpPt: V6xPoint | null;
  readonly members: number;
  readonly memberHp: number;
  readonly maxHp: number;
  readonly radius: number;
  readonly power: number;
  readonly level: number;
  /** Second (passive) skill on. */
  readonly p3: boolean;
  /** Damage multiplier from level (HP is baked into maxHp). */
  readonly atkLvl: number;
  /** Multiplier for flat numbers (heal, burn dps, shield) from level. */
  readonly flatLvl: number;
  hp: number;
  membersAlive: number;
  x: number;
  y: number;
  facing: 1 | -1;
  alive: boolean;
  mana: number;
  fullSince: number;
  nextAttackT: number;
  stunUntil: number;
  slowUntil: number;
  slowShare: number;
  shredUntil: number;
  shredAmt: number;
  burnUntil: number;
  tauntId: number | null;
  tauntUntil: number;
  tauntDrUntil: number;
  wallUntil: number;
  braceUntil: number;
  braceHit: Set<number>;
  shield: number;
  shieldUntil: number;
  stunImmuneUntil: number;
  /** haddam: stacks on the current target. */
  axeTarget: number | null;
  axeStacks: number;
  /** debuff on this unit from a haddam. */
  axeShredAmt: number;
  axeShredUntil: number;
  /** shoela oil: takes more damage until this time. */
  oilUntil: number;
  /** this unit's current target (for facing). */
  curTarget: number | null;
  sakhrOn: boolean;
  bandaged: boolean;
  nextBandageT: number;
  sanadUsed: Set<number>;
  chargeRun: number;
  chargeReady: boolean;
  retreating: boolean;
  holdReleased: boolean;
  guardOf: number | null;
  dmgDealt: number;
  healDone: number;
}

interface Zone {
  readonly kind: 'fire' | 'rain';
  readonly side: V6xSideId;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly dps: number;
  readonly expiresAt: number;
  readonly sourceId: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const round1 = (v: number): number => Math.round(v * 10) / 10;
const dist = (ax: number, ay: number, bx: number, by: number): number => Math.hypot(ax - bx, ay - by);

function pointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { d: number; s: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return { d: Math.hypot(px - ax, py - ay), s: 0 };
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  return { d: Math.hypot(px - (ax + t * dx), py - (ay + t * dy)), s: t * Math.sqrt(len2) };
}

export function buildV6xArena(cfg: BattleSimV6xConfig = BATTLE_SIM_V6X): V6xArena {
  return {
    width: cfg.arenaWidth,
    height: cfg.arenaHeight,
    diagonal: Math.round(Math.hypot(cfg.arenaWidth, cfg.arenaHeight) * 10) / 10,
    zoneDepth: cfg.deploy.zoneDepth,
  };
}

export function simulateBattleV6x(
  format: V6xFormat,
  attacker: V6xSideInput,
  defender: V6xSideInput,
  seed: string | number,
  cfg: BattleSimV6xConfig = BATTLE_SIM_V6X,
  terrain: V6xTerrain = 'plain',
): { result: V6xResult; log: V6xLog } {
  const fmt = cfg.formats[format];
  if (attacker.units.length === 0 || defender.units.length === 0) {
    throw new RangeError('V6x battle requires at least 1 unit per side');
  }
  if (attacker.units.length > fmt.slots || defender.units.length > fmt.slots) {
    throw new RangeError(`V6x ${format} allows at most ${fmt.slots} slots per side`);
  }
  const arena = buildV6xArena(cfg);
  const geo = buildV6xGeometry(cfg);
  const rng = createRng(seed);
  const terrainMods = cfg.terrains[terrain].mods;
  const modsOf = (type: V6xType): Record<V6xTerrainStat, number> => {
    const m: Record<V6xTerrainStat, number> = { dmg: 1, chargeDmg: 1, heal: 1, range: 1, speed: 1 };
    for (const t of terrainMods) if (t.type === type) m[t.stat] *= t.mult;
    return m;
  };
  const R0 = cfg.unitRadius;
  const dt = cfg.tickMs / 1000;
  const units: U[] = [];

  const spawn = (input: V6xSideInput, side: V6xSideId): void => {
    for (const s of input.units) {
      const tc = cfg.types[s.type];
      const lvl = clamp(Math.round(s.level ?? input.level ?? cfg.levels.defaultLevel), cfg.levels.min, cfg.levels.max);
      const lvlSteps = lvl - cfg.levels.base;
      const hpDmgLvl = 1 + cfg.levels.hpDmgPerLevel * lvlSteps;
      const maxHp = Math.round(tc.hp * fmt.powerMult * hpDmgLvl);
      units.push({
        id: units.length,
        side,
        type: s.type,
        tc,
        stance: s.stance ?? 'advance',
        priority: s.priority ?? 'auto',
        waypoint: s.waypoint ? { x: s.waypoint.x, y: s.waypoint.y } : null,
        mod: modsOf(s.type),
        flankSide: 0,
        flankLatch: -1,
        icpPt: null,
        members: fmt.members,
        memberHp: maxHp / fmt.members,
        maxHp,
        radius: fmt.radius,
        power: fmt.powerMult,
        level: lvl,
        p3: lvl >= cfg.levels.passiveFromLevel,
        atkLvl: hpDmgLvl,
        flatLvl: 1 + cfg.levels.flatPerLevel * lvlSteps,
        hp: maxHp,
        membersAlive: fmt.members,
        x: clamp(s.x, fmt.radius, arena.width - fmt.radius),
        y: clamp(s.y, fmt.radius, arena.height - fmt.radius),
        facing: side === 'defender' ? 1 : -1,
        alive: true,
        mana: rng.int(0, cfg.mana.startMax),
        fullSince: -1,
        nextAttackT: 300 + rng.int(0, 200),
        stunUntil: -1,
        slowUntil: -1,
        slowShare: 0,
        shredUntil: -1,
        shredAmt: 0,
        burnUntil: -1,
        tauntId: null,
        tauntUntil: -1,
        tauntDrUntil: -1,
        wallUntil: -1,
        braceUntil: -1,
        braceHit: new Set<number>(),
        shield: 0,
        shieldUntil: -1,
        stunImmuneUntil: -1,
        axeTarget: null,
        axeStacks: 0,
        axeShredAmt: 0,
        axeShredUntil: -1,
        oilUntil: -1,
        curTarget: null,
        sakhrOn: false,
        bandaged: false,
        nextBandageT: -1,
        sanadUsed: new Set<number>(),
        chargeRun: 0,
        chargeReady: false,
        retreating: false,
        holdReleased: (s.stance ?? 'advance') !== 'hold',
        guardOf: null,
        dmgDealt: 0,
        healDone: 0,
      });
    }
  };
  spawn(attacker, 'attacker');
  spawn(defender, 'defender');

  const logUnits: V6xLogUnit[] = units.map((u) => ({
    id: u.id,
    side: u.side,
    type: u.type,
    level: u.level,
    members: u.members,
    maxHp: u.maxHp,
    manaMax: u.tc.manaMax,
    radius: u.radius,
    x: round1(u.x),
    y: round1(u.y),
  }));

  const events: V6xEvent[] = [];
  const frames: V6xFrame[] = [];
  const zones: Zone[] = [];
  const totalDamage: Record<V6xSideId, number> = { attacker: 0, defender: 0 };
  const healingDone: Record<V6xSideId, number> = { attacker: 0, defender: 0 };
  const casts: Record<V6xSkillId, number> = {
    wall: 0,
    sweep: 0,
    brace: 0,
    charge: 0,
    rain: 0,
    cauldron: 0,
    antidote: 0,
  };
  const passiveProcs: Record<V6xPassiveId, number> = {
    sanad_stop: 0,
    haddam_crack: 0,
    sakhr_shoulder: 0,
    barq_flank: 0,
    watar_eye: 0,
    shoela_oil: 0,
    balsam_bandage: 0,
  };
  let firstCastMs: number | null = null;
  let now = 0;
  let intensityStep = 0;

  // ---------- helpers ----------
  const alive = (): U[] => units.filter((u) => u.alive);
  const enemiesOf = (u: U): U[] => units.filter((e) => e.alive && e.side !== u.side);
  const alliesOf = (u: U): U[] => units.filter((a) => a.alive && a.side === u.side && a.id !== u.id);
  /** Range distance: equals centre distance for solo fighters, shrinks by the extra squad radius. */
  const rd = (a: U, b: U): number => Math.max(0, dist(a.x, a.y, b.x, b.y) - (a.radius + b.radius - 2 * R0));
  const depth = (u: U): number => geo.depth(u.side, u.x, u.y);
  const latOf = (u: U): number => geo.lateral(u.side, u.x, u.y);
  const fwdV = (side: V6xSideId): { x: number; y: number } => geo.fwd(side);
  const sk2 = cfg.skills2;
  const atkEff = (u: U): number =>
    u.tc.atk * u.power * u.atkLvl * u.mod.dmg * (u.sakhrOn ? sk2.sakhr.atkMult : 1) * (u.membersAlive / u.members);
  const healEff = (u: U): number => u.tc.heal * u.power * u.flatLvl * u.mod.heal * (u.membersAlive / u.members);
  const rangeOf = (u: U): number => u.tc.range * u.mod.range;
  const emitPassive = (passive: V6xPassiveId, owner: U, target?: U, stacks?: number): void => {
    passiveProcs[passive] += 1;
    events.push({
      t: now,
      kind: 'passive',
      passive,
      s: owner.id,
      ...(target ? { target: target.id } : {}),
      ...(stacks !== undefined ? { stacks } : {}),
    });
  };
  /** Stun / knockdown, unless the target is under a bandage. */
  const applyStun = (target: U, ms: number): void => {
    if (target.stunImmuneUntil > now) return;
    target.stunUntil = Math.max(target.stunUntil, now + ms);
  };
  const hpFrac = (u: U): number => u.hp / u.maxHp;
  const capHp = (u: U): number => u.membersAlive * u.memberHp;
  const rollVar = (): number => 1 + (rng.next() * 2 - 1) * cfg.varianceShare;
  const intensityDmg = (): number => 1 + intensityStep * cfg.suddenDmgBonusPerStep;
  const intensityHeal = (): number => Math.max(0.2, 1 - intensityStep * cfg.suddenHealCutPerStep);
  const isStunned = (u: U): boolean => u.stunUntil > now;
  const wallActive = (u: U): boolean => u.wallUntil > now;
  const braceActive = (u: U): boolean => u.braceUntil > now;

  const speedOf = (u: U): number => {
    let sp = u.tc.speed;
    if (u.slowUntil > now) sp *= 1 - u.slowShare;
    return Math.max(4, sp * u.mod.speed);
  };

  /** A shield with an active wall that stands between `src` and `target` on the target's side. */
  const wallBlocker = (target: U, src: V6xPoint): U | undefined => {
    const srcDepth = geo.depth(target.side, src.x, src.y);
    const td = depth(target);
    for (const a of units) {
      if (!a.alive || a.side !== target.side || a.id === target.id || a.type !== 'shieldbearer') continue;
      if (!wallActive(a)) continue;
      const ad = depth(a);
      const ahead = ad > td && ad < srcDepth;
      if (ahead && Math.abs(latOf(a) - latOf(target)) <= cfg.skills.wall.lateral) return a;
    }
    return undefined;
  };

  const passiveShield = (target: U, src: V6xPoint): U | undefined => {
    const srcDepth = geo.depth(target.side, src.x, src.y);
    const td = depth(target);
    for (const a of units) {
      if (!a.alive || a.side !== target.side || a.id === target.id || a.type !== 'shieldbearer') continue;
      const ad = depth(a);
      const ahead = ad > td && ad < srcDepth;
      if (ahead && Math.abs(latOf(a) - latOf(target)) <= cfg.passives.shieldInterceptLateral) return a;
    }
    return undefined;
  };

  const dealDamage = (
    target: U,
    rawDmg: number,
    o: { src: U | null; side: V6xSideId; ranged: boolean; srcPt?: V6xPoint; ignore?: number; noEdge?: boolean },
  ): { dealt: number; blockedBy?: number } => {
    if (!target.alive || rawDmg <= 0) return { dealt: 0 };
    // Defender edge: everything the defender deals is multiplied once (redirected shield damage is not re-multiplied).
    let dmg = rawDmg * intensityDmg() * (o.side === 'defender' && !o.noEdge ? cfg.defenderEdge : 1);
    let blockedBy: number | undefined;
    if (o.ranged) {
      const srcPt = o.srcPt ?? (o.src ? { x: o.src.x, y: o.src.y } : geo.toWorld(target.side, geo.length, 0));
      const wall = wallBlocker(target, srcPt);
      if (wall) {
        const absorbed = dmg;
        dmg = 0;
        blockedBy = wall.id;
        dealDamage(wall, absorbed * cfg.skills.wall.blockShieldTakesShare, {
          src: o.src,
          side: o.side,
          ranged: false,
          ignore: 0,
          noEdge: true,
        });
      } else {
        const sh = passiveShield(target, srcPt);
        if (sh) {
          const absorbed = dmg * cfg.passives.shieldInterceptShare;
          dmg -= absorbed;
          blockedBy = sh.id;
          dealDamage(sh, absorbed * 0.75, { src: o.src, side: o.side, ranged: false, ignore: 0, noEdge: true });
        }
      }
    }
    if (target.tauntDrUntil > now) dmg *= 1 - cfg.passives.shieldTauntDr;
    if (target.oilUntil > now) dmg *= sk2.shoela.dmgTakenMult;
    let armor = target.tc.armor + (target.sakhrOn ? sk2.sakhr.armorAdd : 0);
    const shredNow = (target.shredUntil > now ? target.shredAmt : 0) + (target.axeShredUntil > now ? target.axeShredAmt : 0);
    if (shredNow > 0) armor = Math.max(0, armor - Math.min(shredNow, sk2.haddam.armorCap));
    armor *= 1 - clamp(o.ignore ?? 0, 0, 0.9);
    dmg *= 1 - clamp(armor, 0, 0.75);
    const dealt = dmg <= 0 ? 0 : Math.max(1, round1(dmg));
    if (dealt <= 0) return blockedBy !== undefined ? { dealt: 0, blockedBy } : { dealt: 0 };
    let rem = dealt;
    if (target.shield > 0 && target.shieldUntil > now) {
      const used = Math.min(target.shield, rem);
      target.shield -= used;
      rem -= used;
    }
    target.hp = Math.max(0, round1(target.hp - rem));
    totalDamage[o.side] += dealt;
    if (o.src) o.src.dmgDealt += dealt;
    target.mana = Math.min(target.tc.manaMax, target.mana + dealt * cfg.mana.perDamageTakenShare);
    const nowAlive = target.hp <= 0 ? 0 : Math.min(target.membersAlive, Math.ceil(target.hp / target.memberHp - 1e-6));
    if (nowAlive < target.membersAlive) {
      target.membersAlive = nowAlive;
      if (nowAlive > 0) events.push({ t: now, kind: 'member', s: target.id, alive: nowAlive });
    }
    if (target.hp > 0 && !target.bandaged && target.hp / target.maxHp < sk2.balsam.hpBelow) tryBandage(target);
    if (target.hp <= 0) {
      target.alive = false;
      target.membersAlive = 0;
      events.push({
        t: now,
        kind: 'death',
        s: target.id,
        killer: o.src ? o.src.id : null,
        x: round1(target.x),
        y: round1(target.y),
      });
    }
    return blockedBy !== undefined ? { dealt, blockedBy } : { dealt };
  };

  /** Balsam L3 bandage: first time an ally in reach drops under the threshold. */
  function tryBandage(target: U): void {
    for (const h of units) {
      if (!h.alive || h.type !== 'hakim' || !h.p3 || h.side !== target.side || h.id === target.id) continue;
      if (h.nextBandageT > now || rd(h, target) > sk2.balsam.radius) continue;
      target.bandaged = true;
      h.nextBandageT = now + sk2.balsam.cooldownMs;
      healUnit(h, target, sk2.balsam.heal * h.flatLvl * h.power * h.mod.heal * intensityHeal(), true);
      target.stunImmuneUntil = Math.max(target.stunImmuneUntil, now + sk2.balsam.immuneMs);
      target.stunUntil = -1;
      emitPassive('balsam_bandage', h, target);
      return;
    }
  }

  const healUnit = (healer: U, target: U, amount: number, skill: boolean): number => {
    const room = Math.max(0, capHp(target) - target.hp);
    const gained = round1(Math.min(room, amount));
    if (gained <= 0) return 0;
    target.hp = round1(target.hp + gained);
    healer.healDone += gained;
    healingDone[healer.side] += gained;
    events.push({
      t: now,
      kind: 'heal',
      s: healer.id,
      target: target.id,
      amount: gained,
      ...(skill ? { skill: true as const } : {}),
    });
    return gained;
  };

  const nudge = (u: U, dx: number, dy: number): void => {
    u.x = clamp(u.x + dx, u.radius, arena.width - u.radius);
    u.y = clamp(u.y + dy, u.radius, arena.height - u.radius);
  };

  const moveToward = (u: U, tx: number, ty: number, mult = 1): void => {
    const dx = tx - u.x;
    const dy = ty - u.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.4) return;
    const step = Math.min(d, speedOf(u) * mult * dt);
    const ux = dx / d;
    const uy = dy / d;
    if (Math.abs(ux) > 0.1) u.facing = ux >= 0 ? 1 : -1;
    u.x = clamp(u.x + ux * step, u.radius, arena.width - u.radius);
    u.y = clamp(u.y + uy * step, u.radius, arena.height - u.radius);
    if (u.type === 'cavalry') {
      u.chargeRun += step;
      if (u.chargeRun >= cfg.passives.cavChargeDist) u.chargeReady = true;
    }
  };

  const nearest = (u: U, pool: readonly U[]): U | undefined => {
    let best: U | undefined;
    let bd = Infinity;
    for (const e of pool) {
      const d = rd(u, e);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  };

  // ---------- per-tick side context ----------
  interface SideCtx {
    front: number | null;
    engaged: boolean;
  }
  const ctx: Record<V6xSideId, SideCtx> = {
    attacker: { front: null, engaged: false },
    defender: { front: null, engaged: false },
  };

  const refreshContext = (): void => {
    for (const side of ['attacker', 'defender'] as const) {
      const mine = units.filter((u) => u.alive && u.side === side);
      const foes = units.filter((u) => u.alive && u.side !== side);
      const line = mine.filter((u) => FRONT_TYPES.has(u.type) && u.guardOf === null && !u.retreating);
      const ds = line.map(depth).sort((a, b) => a - b);
      ctx[side].front = ds.length > 0 ? ds[Math.floor((ds.length - 1) / 2)]! : null;
      ctx[side].engaged = line.some((u) => foes.some((e) => rd(u, e) <= rangeOf(u) + 8));
    }
    // sakhr shoulder to shoulder
    for (const u of units) {
      if (!u.alive || u.type !== 'halberdier' || !u.p3) {
        u.sakhrOn = false;
        continue;
      }
      const on = units.some(
        (a) =>
          a.alive &&
          a.side === u.side &&
          a.id !== u.id &&
          FRONT_TYPES.has(a.type) &&
          dist(a.x, a.y, u.x, u.y) <= sk2.sakhr.radius,
      );
      if (on && !u.sakhrOn) emitPassive('sakhr_shoulder', u);
      u.sakhrOn = on;
    }
    // shield guard assignment: at most half of the shields guard back-liners (hakim, archers, naffat)
    for (const side of ['attacker', 'defender'] as const) {
      const shields = units.filter((u) => u.alive && u.side === side && u.type === 'shieldbearer');
      for (const s of shields) {
        if (s.guardOf !== null && !units[s.guardOf]!.alive) s.guardOf = null;
      }
      const maxGuards = Math.floor(shields.length / 2);
      let guards = shields.filter((s) => s.guardOf !== null).length;
      const guarded = new Set(shields.filter((s) => s.guardOf !== null).map((s) => s.guardOf));
      const protect = units
        .filter((u) => u.alive && u.side === side && (u.type === 'hakim' || u.type === 'archer' || u.type === 'sapper'))
        .sort((a, b) => (a.type === 'hakim' ? 0 : 1) - (b.type === 'hakim' ? 0 : 1) || a.id - b.id);
      for (const p of protect) {
        if (guards >= maxGuards) break;
        if (guarded.has(p.id)) continue;
        let best: U | undefined;
        let bd = cfg.ai.guardMaxRange;
        for (const s of shields) {
          if (s.guardOf !== null) continue;
          const d = dist(s.x, s.y, p.x, p.y);
          if (d < bd) {
            bd = d;
            best = s;
          }
        }
        if (best) {
          best.guardOf = p.id;
          guarded.add(p.id);
          guards++;
        }
      }
    }
    // intercept: a shield steps onto the dash line of a cavalry that runs at one of its back-liners
    const icp = cfg.ai.intercept;
    for (const side of ['attacker', 'defender'] as const) {
      for (const u of units) if (u.side === side) u.icpPt = null;
      const shields = units.filter((u) => u.alive && u.side === side && u.type === 'shieldbearer' && !isStunned(u));
      if (shields.length === 0) continue;
      const jobs: { c: U; t: U; d: number }[] = [];
      for (const c of units) {
        if (!c.alive || c.side === side || c.type !== 'cavalry' || c.curTarget === null || isStunned(c)) continue;
        const t = units[c.curTarget]!;
        if (!t.alive || t.side !== side || !t.tc.isBackline) continue;
        const d = dist(c.x, c.y, t.x, t.y);
        if (d <= icp.scanRange) jobs.push({ c, t, d });
      }
      jobs.sort((a, b) => a.d - b.d || a.c.id - b.c.id);
      const taken = new Set<number>();
      for (const j of jobs) {
        if (taken.size >= icp.maxInterceptors) break;
        const dd = Math.max(1, j.d);
        const stand = Math.min(icp.standOff, dd * 0.5);
        const px = j.t.x + ((j.c.x - j.t.x) / dd) * stand;
        const py = j.t.y + ((j.c.y - j.t.y) / dd) * stand;
        let best: U | undefined;
        let bd = icp.maxReach;
        for (const s of shields) {
          if (taken.has(s.id)) continue;
          const d = dist(s.x, s.y, px, py);
          if (d < bd) {
            bd = d;
            best = s;
          }
        }
        if (best) {
          best.icpPt = { x: px, y: py };
          taken.add(best.id);
        }
      }
    }
  };

  const coveredByWall = (e: U, shooter: U): boolean => wallBlocker(e, shooter) !== undefined;

  // ---------- targeting ----------
  const clusterCount = (center: U, pool: readonly U[], r: number): number =>
    pool.filter((e) => dist(center.x, center.y, e.x, e.y) - (e.radius - R0) <= r).length;

  const pickTarget = (u: U, rangeOnly: boolean): U | undefined => {
    const enemies = enemiesOf(u);
    if (enemies.length === 0) return undefined;
    if (u.tauntUntil > now && u.tauntId !== null) {
      const t = units[u.tauntId]!;
      if (t.alive) return !rangeOnly || rd(u, t) <= rangeOf(u) ? t : undefined;
    }
    const pool = rangeOnly ? enemies.filter((e) => rd(u, e) <= rangeOf(u)) : enemies;
    if (pool.length === 0) return undefined;
    const prio = u.priority !== 'auto' ? u.priority : u.type === 'cavalry' ? 'backline' : 'auto';
    if (prio === 'backline') {
      const back = pool.filter((e) => e.tc.isBackline);
      return nearest(u, back.length > 0 ? back : pool);
    }
    if (prio === 'lowest_hp') {
      return pool.reduce((b, c) => (hpFrac(c) < hpFrac(b) ? c : b));
    }
    if (prio === 'nearest') return nearest(u, pool);
    // role AI
    if (u.type === 'archer') {
      const threat = nearest(u, pool);
      if (threat && rd(u, threat) <= cfg.ai.archerThreatRange && !threat.tc.isRanged) return threat;
      let best = pool[0]!;
      let bs = Infinity;
      for (const e of pool) {
        const s = hpFrac(e) * 40 + rd(u, e) * 0.4 + (coveredByWall(e, u) ? 60 : 0);
        if (s < bs) {
          bs = s;
          best = e;
        }
      }
      return best;
    }
    if (u.type === 'sapper') {
      let best = pool[0]!;
      let bc = -1;
      let bd = Infinity;
      for (const e of pool) {
        const c = clusterCount(e, enemies, u.tc.splashRadius);
        const d = rd(u, e);
        if (c > bc || (c === bc && d < bd)) {
          bc = c;
          bd = d;
          best = e;
        }
      }
      return best;
    }
    if (u.type === 'swordsman') {
      // the axe goes for armored front-liners (shield, spear) unless something else is much closer
      const near = nearest(u, pool);
      const armored = pool.filter((e) => !e.tc.isBackline && (e.tc.armor >= cfg.ai.axeArmorMin || e.shield > 0));
      const arm = armored.length > 0 ? nearest(u, armored) : undefined;
      if (arm && near && rd(u, arm) <= rd(u, near) + cfg.ai.axeArmorExtraRange) return arm;
      return near;
    }
    if (u.type === 'halberdier') {
      const cav = pool.filter((e) => e.type === 'cavalry');
      if (cav.length > 0) return nearest(u, cav);
      return nearest(u, pool);
    }
    return nearest(u, pool);
  };

  // ---------- skills ----------
  const emitSkill = (
    u: U,
    skill: V6xSkillId,
    tx: number,
    ty: number,
    radius: number,
    durMs: number,
    targets: readonly number[],
  ): void => {
    casts[skill] += 1;
    if (firstCastMs === null || now < firstCastMs) firstCastMs = now;
    events.push({
      t: now,
      kind: 'skill',
      s: u.id,
      skill,
      nameAr: u.tc.skillNameAr,
      x: round1(u.x),
      y: round1(u.y),
      tx: round1(tx),
      ty: round1(ty),
      radius,
      durMs,
      targets,
    });
  };

  const skillHit = (u: U, e: U, dmg: number, skill: V6xSkillId, ranged: boolean, ignore = 0): number => {
    const res = dealDamage(e, dmg, { src: u, side: u.side, ranged, ignore });
    events.push({ t: now, kind: 'hit', s: u.id, target: e.id, dmg: res.dealt, skill });
    return res.dealt;
  };

  const castSkill = (u: U, timedOut: boolean): boolean => {
    const sk = cfg.skills;
    const enemies = enemiesOf(u);
    if (enemies.length === 0) return false;
    const allies = alliesOf(u);

    if (u.type === 'shieldbearer') {
      const near = enemies.filter((e) => rd(u, e) <= sk.wall.tauntRadius);
      const behind = allies.filter(
        (a) =>
          a.type !== 'shieldbearer' &&
          depth(a) < depth(u) &&
          Math.abs(latOf(a) - latOf(u)) <= sk.wall.lateral &&
          dist(a.x, a.y, u.x, u.y) <= 50,
      );
      const shooters = enemies.filter((e) => e.tc.isRanged && e.type !== 'hakim' && dist(e.x, e.y, u.x, u.y) <= 85);
      const good = (behind.length > 0 && shooters.length > 0) || near.length >= 2;
      if (!good && !(timedOut && near.length >= 1)) return false;
      u.wallUntil = now + sk.wall.durMs;
      u.tauntDrUntil = now + sk.wall.durMs;
      for (const e of near) {
        e.tauntId = u.id;
        e.tauntUntil = now + sk.wall.durMs;
      }
      emitSkill(u, 'wall', u.x + fwdV(u.side).x * 6, u.y + fwdV(u.side).y * 6, sk.wall.lateral, sk.wall.durMs, near.map((e) => e.id));
      return true;
    }

    if (u.type === 'swordsman') {
      const near = enemies.filter((e) => rd(u, e) <= sk.sweep.radius);
      const good = near.length >= 2 || near.some((e) => e.type === 'shieldbearer' || e.shield > 0);
      if (!good && !(timedOut && near.length >= 1)) return false;
      emitSkill(u, 'sweep', u.x, u.y, sk.sweep.radius, 500, near.map((e) => e.id));
      for (const e of near) {
        skillHit(u, e, atkEff(u) * sk.sweep.mult * rollVar(), 'sweep', false, cfg.passives.swordArmorIgnore);
        if (!e.alive) continue;
        e.shredAmt = sk.sweep.shredAmount;
        e.shredUntil = now + sk.sweep.shredMs;
        e.shield = 0;
        e.shieldUntil = -1;
        e.wallUntil = -1;
        e.tauntDrUntil = -1;
        const d = Math.max(1, dist(u.x, u.y, e.x, e.y));
        nudge(e, ((e.x - u.x) / d) * sk.sweep.knockback, ((e.y - u.y) / d) * sk.sweep.knockback);
      }
      return true;
    }

    if (u.type === 'halberdier') {
      const melee = enemies.filter((e) => !e.tc.isRanged && rd(u, e) <= 42);
      const cav = enemies.filter((e) => e.type === 'cavalry' && rd(u, e) <= 55);
      const good = melee.length >= 1 || cav.length >= 1;
      const any = enemies.filter((e) => rd(u, e) <= sk.brace.radius);
      if (!good && !(timedOut && any.length >= 1)) return false;
      u.braceUntil = now + sk.brace.durMs;
      u.braceHit = new Set<number>();
      emitSkill(u, 'brace', u.x, u.y, sk.brace.radius, sk.brace.durMs, []);
      return true;
    }

    if (u.type === 'cavalry') {
      const back = enemies.filter((e) => e.tc.isBackline);
      const pool = back.length > 0 ? back : enemies.filter((e) => e.type !== 'shieldbearer');
      const cands = pool.filter((e) => {
        const d = dist(u.x, u.y, e.x, e.y);
        return d >= sk.charge.minDist && d <= sk.charge.maxDist;
      });
      if (cands.length === 0) return false;
      const target = cands.reduce((b, c) => (dist(u.x, u.y, c.x, c.y) < dist(u.x, u.y, b.x, b.y) ? c : b));
      const ready = ctx[u.side].engaged || now >= cfg.ai.cavWaitMs || ctx[u.side].front === null;
      if (!ready) return false;
      // would a braced spearman stop the dash? only worth it when timed out
      const total = dist(u.x, u.y, target.x, target.y);
      const stopDist = (u.radius + target.radius) * 0.9;
      let endLen = Math.max(0, total - stopDist);
      const ex = u.x + ((target.x - u.x) / total) * endLen;
      const ey = u.y + ((target.y - u.y) / total) * endLen;
      let stopper: U | undefined;
      let stopS = Infinity;
      for (const b of enemies) {
        if (!braceActive(b)) continue;
        const seg = pointToSegment(b.x, b.y, u.x, u.y, ex, ey);
        if (seg.d <= sk.brace.radius && seg.s < stopS) {
          stopS = seg.s;
          stopper = b;
        }
      }
      if (stopper && !timedOut) return false;
      // sanad L3 (hidden from the AI): stops the first dash that crosses him, once per attacker
      let sanadStop: U | undefined;
      let sanadS = Infinity;
      if (u.stunImmuneUntil <= now) {
        for (const b of enemies) {
          if (b.type !== 'shieldbearer' || !b.p3 || b.sanadUsed.has(u.id)) continue;
          const seg = pointToSegment(b.x, b.y, u.x, u.y, ex, ey);
          if (seg.d <= sk2.sanad.pathRadius + (b.radius - R0) && seg.s < sanadS) {
            sanadS = seg.s;
            sanadStop = b;
          }
        }
      }
      if (sanadStop && sanadS >= stopS) sanadStop = undefined;
      const fx = u.x;
      const fy = u.y;
      const ux = (target.x - u.x) / total;
      const uy = (target.y - u.y) / total;
      if (stopper) endLen = Math.min(endLen, Math.max(0, stopS - sk.brace.radius * 0.5));
      if (sanadStop) endLen = Math.min(endLen, Math.max(0, sanadS - (sanadStop.radius + u.radius) * 0.9));
      const endX = u.x + ux * endLen;
      const endY = u.y + uy * endLen;
      const hitIds: number[] = [target.id];
      emitSkill(u, 'charge', target.x, target.y, sk.charge.pathWidth, 450, hitIds);
      // pushed through the front line
      for (const e of enemies) {
        if (e.id === target.id) continue;
        const seg = pointToSegment(e.x, e.y, fx, fy, endX, endY);
        if (sanadStop && seg.s > sanadS) continue;
        if (seg.d <= sk.charge.pathWidth + (e.radius - R0)) {
          skillHit(u, e, atkEff(u) * sk.charge.pathMult * u.mod.chargeDmg * rollVar(), 'charge', false);
          if (e.alive) {
            const sd = (e.x - fx) * -uy + (e.y - fy) * ux >= 0 ? 1 : -1;
            nudge(e, -uy * 4 * sd, ux * 4 * sd);
          }
        }
      }
      u.x = clamp(endX, u.radius, arena.width - u.radius);
      u.y = clamp(endY, u.radius, arena.height - u.radius);
      u.facing = ux >= 0 ? 1 : -1;
      u.chargeRun = 0;
      u.chargeReady = false;
      events.push({
        t: now,
        kind: 'dash',
        s: u.id,
        fx: round1(fx),
        fy: round1(fy),
        tx: round1(u.x),
        ty: round1(u.y),
        ...(stopper ? { stoppedBy: stopper.id } : sanadStop ? { stoppedBy: sanadStop.id } : {}),
      });
      if (sanadStop) {
        sanadStop.sanadUsed.add(u.id);
        applyStun(u, sk2.sanad.stunMs);
        dealDamage(u, atkEff(sanadStop) * rollVar(), { src: sanadStop, side: sanadStop.side, ranged: false });
        emitPassive('sanad_stop', sanadStop, u);
      } else if (stopper) {
        applyStun(u, sk.charge.stoppedStunMs);
      } else {
        const fm = flankMult(u, target);
        skillHit(u, target, atkEff(u) * sk.charge.hitMult * u.mod.chargeDmg * fm * rollVar(), 'charge', false);
        if (fm > 1) emitPassive('barq_flank', u, target);
        if (target.alive) applyStun(target, sk.charge.knockdownMs);
      }
      return true;
    }

    if (u.type === 'archer') {
      const inRange = enemies.filter((e) => rd(u, e) <= rangeOf(u) + 4);
      if (inRange.length === 0) return false;
      let best = inRange[0]!;
      let bc = -1;
      let bv = -1;
      for (const e of inRange) {
        const c = clusterCount(e, enemies, sk.rain.radius);
        const covered = coveredByWall(e, u) ? -10 : 0;
        const v = c + covered + (e.tc.isBackline ? 0.3 : 0);
        if (v > bv) {
          bv = v;
          bc = c;
          best = e;
        }
      }
      const good = bc >= 2 && bv > 1.5;
      if (!good && !(timedOut && bv > 0)) return false;
      const hits = enemies.filter((e) => dist(best.x, best.y, e.x, e.y) - (e.radius - R0) <= sk.rain.radius);
      zones.push({
        kind: 'rain',
        side: u.side,
        x: best.x,
        y: best.y,
        r: sk.rain.radius,
        dps: atkEff(u) * sk.rain.dpsAtkMult,
        expiresAt: now + sk.rain.durMs,
        sourceId: u.id,
      });
      events.push({
        t: now,
        kind: 'zone',
        zone: 'rain',
        side: u.side,
        x: round1(best.x),
        y: round1(best.y),
        r: sk.rain.radius,
        durMs: sk.rain.durMs,
      });
      emitSkill(u, 'rain', best.x, best.y, sk.rain.radius, sk.rain.durMs, hits.map((e) => e.id));
      return true;
    }

    if (u.type === 'sapper') {
      const inRange = enemies.filter((e) => rd(u, e) <= rangeOf(u) + 6);
      if (inRange.length === 0) return false;
      let best = inRange[0]!;
      let bc = -1;
      for (const e of inRange) {
        const c = clusterCount(e, enemies, sk.cauldron.radius);
        if (c > bc) {
          bc = c;
          best = e;
        }
      }
      if (bc < sk.cauldron.minEnemies && !timedOut) return false;
      const hits = enemies.filter((e) => dist(best.x, best.y, e.x, e.y) - (e.radius - R0) <= sk.cauldron.radius);
      zones.push({
        kind: 'fire',
        side: u.side,
        x: best.x,
        y: best.y,
        r: sk.cauldron.radius,
        dps: sk.cauldron.dps * u.power * u.flatLvl * (u.membersAlive / u.members),
        expiresAt: now + sk.cauldron.durMs,
        sourceId: u.id,
      });
      events.push({
        t: now,
        kind: 'zone',
        zone: 'fire',
        side: u.side,
        x: round1(best.x),
        y: round1(best.y),
        r: sk.cauldron.radius,
        durMs: sk.cauldron.durMs,
      });
      emitSkill(u, 'cauldron', best.x, best.y, sk.cauldron.radius, sk.cauldron.durMs, hits.map((e) => e.id));
      return true;
    }

    // hakim
    const group = [u, ...allies];
    let best: U | undefined;
    let bm = 0;
    for (const c of group) {
      if (rd(u, c) > rangeOf(u) && c.id !== u.id) continue;
      let missing = 0;
      for (const a of group) {
        if (dist(c.x, c.y, a.x, a.y) - (a.radius - R0) <= sk.antidote.radius) {
          missing += Math.max(0, capHp(a) - a.hp) + (a.burnUntil > now ? 60 : 0) + (a.slowUntil > now ? 20 : 0);
        }
      }
      if (missing > bm) {
        bm = missing;
        best = c;
      }
    }
    if (!best) return false;
    const need = sk.antidote.minMissing * u.power;
    if (bm < need && !(timedOut && bm > 20)) return false;
    const covered = group.filter((a) => dist(best!.x, best!.y, a.x, a.y) - (a.radius - R0) <= sk.antidote.radius);
    emitSkill(u, 'antidote', best.x, best.y, sk.antidote.radius, 700, covered.map((a) => a.id));
    for (const a of covered) {
      healUnit(u, a, sk.antidote.heal * u.power * u.flatLvl * u.mod.heal * (u.membersAlive / u.members) * intensityHeal(), true);
      a.shield = Math.max(a.shield, sk.antidote.shield * a.power * u.flatLvl);
      a.shieldUntil = Math.max(a.shieldUntil, now + sk.antidote.shieldMs);
      a.burnUntil = -1;
      a.oilUntil = -1;
      a.slowUntil = -1;
      a.shredUntil = -1;
      a.axeShredUntil = -1;
    }
    return true;
  };

  /** Barq L3: x dmgMult when the hit comes from the side or back of the target (angle to its facing > angleDeg). */
  const flankMult = (u: U, target: U): number => {
    if (u.type !== 'cavalry' || !u.p3) return 1;
    const ax = u.x - target.x;
    const ay = u.y - target.y;
    const al = Math.hypot(ax, ay);
    if (al < 0.01) return 1;
    let fx = fwdV(target.side).x;
    let fy = fwdV(target.side).y;
    const tt = target.curTarget !== null ? units[target.curTarget] : undefined;
    if (tt && tt.alive) {
      const fl = Math.hypot(tt.x - target.x, tt.y - target.y);
      if (fl > 0.01) {
        fx = (tt.x - target.x) / fl;
        fy = (tt.y - target.y) / fl;
      }
    }
    const cos = (ax * fx + ay * fy) / al;
    return cos < Math.cos((sk2.barq.angleDeg * Math.PI) / 180) ? sk2.barq.dmgMult : 1;
  };

  // ---------- basic attack ----------
  const doAttack = (u: U, target: U): void => {
    const p = cfg.passives;
    let dmg = atkEff(u) * rollVar();
    let ignore = 0;
    let isCharge = false;
    const d = rd(u, target);
    if (u.type === 'swordsman') ignore += p.swordArmorIgnore;
    else if (u.type === 'halberdier') {
      if (target.type === 'cavalry') dmg *= 1 + p.halberdVsCav;
      if (d < p.spearMinRange) dmg *= p.spearMinMult;
    } else if (u.type === 'cavalry' && u.chargeReady) {
      if (target.type === 'shieldbearer' && target.p3 && !target.sanadUsed.has(u.id) && u.stunImmuneUntil <= now) {
        // sanad L3: the run is stopped at the shield
        target.sanadUsed.add(u.id);
        u.chargeReady = false;
        u.chargeRun = 0;
        applyStun(u, sk2.sanad.stunMs);
        dealDamage(u, atkEff(target) * rollVar(), { src: target, side: target.side, ranged: false });
        emitPassive('sanad_stop', target, u);
        u.nextAttackT = now + sk2.sanad.stunMs;
        events.push({
          t: now,
          kind: 'dash',
          s: u.id,
          fx: round1(u.x),
          fy: round1(u.y),
          tx: round1(target.x),
          ty: round1(target.y),
          stoppedBy: target.id,
        });
        return;
      }
      dmg *= (1 + p.cavChargeBonus) * u.mod.chargeDmg;
      u.chargeReady = false;
      u.chargeRun = 0;
      isCharge = true;
      const dd = Math.max(1, dist(u.x, u.y, target.x, target.y));
      nudge(target, ((target.x - u.x) / dd) * 5, ((target.y - u.y) / dd) * 5);
    } else if (u.type === 'archer') {
      const threat = units.some((e) => e.alive && e.side !== u.side && rd(u, e) <= p.archerMeleePenaltyRange);
      if (threat) dmg *= p.archerMeleePenaltyMult;
    }
    if (u.type === 'cavalry' && u.p3) {
      const fm = flankMult(u, target);
      if (fm > 1) {
        dmg *= fm;
        emitPassive('barq_flank', u, target);
      }
    } else if (u.type === 'archer' && u.p3 && (target.slowUntil > now || hpFrac(target) < sk2.watar.hpBelow)) {
      dmg *= sk2.watar.dmgMult;
      emitPassive('watar_eye', u, target);
    }
    const flightMs =
      u.tc.isRanged && u.tc.projectileSpeed > 0 ? Math.round((dist(u.x, u.y, target.x, target.y) / u.tc.projectileSpeed) * 1000) : 0;
    u.facing = target.x >= u.x ? 1 : -1;
    let splash = false;
    let dealtMain = 0;
    let blockedBy: number | undefined;
    if (u.type === 'sapper') {
      const clump = enemiesOf(u).filter(
        (e) => dist(target.x, target.y, e.x, e.y) - (e.radius - R0) <= u.tc.splashRadius,
      );
      if (clump.length >= 2) {
        dmg *= 1 + p.sapperClumpBonus;
        splash = true;
      }
      for (const c of clump) {
        const res = dealDamage(c, c.id === target.id ? dmg : dmg * p.sapperSecondaryMult, {
          src: u,
          side: u.side,
          ranged: true,
          ignore,
        });
        if (c.id === target.id) {
          dealtMain = res.dealt;
          blockedBy = res.blockedBy;
        }
      }
      if (clump.every((c) => c.id !== target.id)) dealtMain = 0;
    } else {
      const res = dealDamage(target, dmg, { src: u, side: u.side, ranged: u.tc.isRanged, ignore });
      dealtMain = res.dealt;
      blockedBy = res.blockedBy;
    }
    if (u.type === 'swordsman' && u.p3) {
      if (u.axeTarget !== target.id) {
        u.axeTarget = target.id;
        u.axeStacks = 0;
      }
      if (target.alive) {
        u.axeStacks = Math.min(sk2.haddam.maxStacks, u.axeStacks + 1);
        target.axeShredAmt = Math.max(
          target.axeShredUntil > now ? target.axeShredAmt : 0,
          u.axeStacks * sk2.haddam.armorPerStack,
        );
        target.axeShredUntil = now + sk2.haddam.durMs;
        emitPassive('haddam_crack', u, target, u.axeStacks);
      }
    }
    u.mana = Math.min(u.tc.manaMax, u.mana + cfg.mana.perAttack);
    u.nextAttackT = now + u.tc.attackCdMs;
    events.push({
      t: now,
      kind: 'attack',
      s: u.id,
      target: target.id,
      dmg: dealtMain,
      ranged: u.tc.isRanged,
      hitT: now + flightMs,
      fx: round1(u.x),
      fy: round1(u.y),
      tx: round1(target.x),
      ty: round1(target.y),
      ...(blockedBy !== undefined ? { blockedBy } : {}),
      ...(isCharge ? { charge: true as const } : {}),
      ...(splash ? { splash: true as const } : {}),
    });
  };

  // ---------- unit behaviour ----------
  const inField = (x: number, y: number, r: number): boolean => x >= r + 1 && x <= arena.width - r - 1 && y >= r + 1 && y <= arena.height - r - 1;

  /** Where a cavalry runs to: the target itself, or a point beside the enemy front line when the line is in the way. */
  const flankGoal = (u: U, target: U): V6xPoint => {
    const fl = cfg.ai.flank;
    if (u.flankLatch > now) return target;
    const blockers = units.filter((e) => e.alive && e.side !== u.side && FRONT_TYPES.has(e.type) && e.id !== target.id);
    if (blockers.length === 0) return target;
    const total = dist(u.x, u.y, target.x, target.y);
    const blocked = blockers.some((b) => {
      const sg = pointToSegment(b.x, b.y, u.x, u.y, target.x, target.y);
      return sg.d <= fl.blockRadius + (b.radius - R0) && sg.s > 0 && sg.s < total;
    });
    if (!blocked) {
      u.flankSide = 0;
      return target;
    }
    let maxL = -Infinity;
    let minL = Infinity;
    let maxD = -Infinity;
    for (const b of blockers) {
      const l = geo.lateral(u.side, b.x, b.y);
      maxL = Math.max(maxL, l + b.radius);
      minL = Math.min(minL, l - b.radius);
      maxD = Math.max(maxD, geo.depth(u.side, b.x, b.y));
    }
    const margin = fl.clearance + u.radius;
    const wpDepth = Math.min(maxD + fl.passedMargin, geo.depth(u.side, target.x, target.y));
    const myLat = latOf(u);
    const cand = (sd: 1 | -1): { w: V6xPoint; ok: boolean; cost: number } => {
      const lat = sd > 0 ? maxL + margin : minL - margin;
      const w = geo.toWorld(u.side, wpDepth, lat);
      return { w, ok: inField(w.x, w.y, u.radius), cost: Math.abs(lat - myLat) };
    };
    const a = cand(1);
    const b = cand(-1);
    let pick: 1 | -1;
    if (u.flankSide !== 0 && (u.flankSide > 0 ? a.ok : b.ok)) pick = u.flankSide;
    else if (a.ok && b.ok) pick = a.cost < b.cost ? 1 : b.cost < a.cost ? -1 : myLat >= 0 ? 1 : -1;
    else if (a.ok) pick = 1;
    else if (b.ok) pick = -1;
    else return target;
    u.flankSide = pick;
    const w = (pick > 0 ? a : b).w;
    if (dist(u.x, u.y, w.x, w.y) < 6) {
      u.flankLatch = now + 2_000;
      return target;
    }
    return w;
  };

  /** A step away from a melee threat that keeps the unit in the field and not behind its back limit. */
  const kiteStep = (u: U, threat: U): V6xPoint | null => {
    const ax = u.x - threat.x;
    const ay = u.y - threat.y;
    const al = Math.max(0.01, Math.hypot(ax, ay));
    const cur = dist(u.x, u.y, threat.x, threat.y);
    const myDepth = depth(u);
    let best: V6xPoint | null = null;
    let bs = 0.5;
    for (const deg of [0, 40, -40, 80, -80, 120, -120]) {
      const rad = (deg * Math.PI) / 180;
      const dx = (ax / al) * Math.cos(rad) - (ay / al) * Math.sin(rad);
      const dy = (ax / al) * Math.sin(rad) + (ay / al) * Math.cos(rad);
      const px = u.x + dx * 8;
      const py = u.y + dy * 8;
      if (!inField(px, py, u.radius)) continue;
      const pd = geo.depth(u.side, px, py);
      if (pd < cfg.deploy.kiteBackDepth && pd < myDepth) continue;
      const gain = dist(px, py, threat.x, threat.y) - cur;
      const score = gain + 0.4 * (myDepth - pd);
      if (gain > 0.5 && score > bs) {
        bs = score;
        best = { x: px, y: py };
      }
    }
    return best;
  };
  const inEnemyFire = (u: U): Zone | undefined =>
    zones.find((z) => z.kind === 'fire' && z.side !== u.side && z.expiresAt > now && dist(u.x, u.y, z.x, z.y) <= z.r + (u.radius - R0));

  const backDir = (u: U): { x: number; y: number } => ({ x: -fwdV(u.side).x, y: -fwdV(u.side).y });

  const act = (u: U): void => {
    if (isStunned(u)) return;
    const ai = cfg.ai;
    const foes = enemiesOf(u);
    if (foes.length === 0) return;

    // hold stance release
    if (!u.holdReleased) {
      const threat = foes.some((e) => rd(u, e) <= Math.max(cfg.holdTriggerRadius, rangeOf(u)));
      if (threat || now >= cfg.holdMaxWaitMs) u.holdReleased = true;
    }

    // mana skill
    if (u.mana >= u.tc.manaMax) {
      if (u.fullSince < 0) u.fullSince = now;
      const timedOut = now - u.fullSince >= cfg.mana.castTimeoutMs;
      if (castSkill(u, timedOut)) {
        u.mana = 0;
        u.fullSince = -1;
        u.nextAttackT = Math.max(u.nextAttackT, now + 400);
        return;
      }
    } else {
      u.fullSince = -1;
    }

    const isHakim = u.type === 'hakim';
    const allies = alliesOf(u);
    const rooted = braceActive(u) || wallActive(u);
    const nearestFoe = nearest(u, foes);
    const nearestFoeD = nearestFoe ? rd(u, nearestFoe) : Infinity;
    const myFront = ctx[u.side].front;
    const myDepth = depth(u);
    const fw = fwdV(u.side);

    // endgame: the enemy is almost gone, so everyone goes for the kill
    const hunt = foes.length <= ai.finishFoes;

    // retreat state for hurt melee fighters (only while an enemy is actually close)
    if (!isHakim && !u.tc.isRanged && u.type !== 'shieldbearer' && !hunt) {
      const cover = allies.some((a) => a.type === 'shieldbearer' || a.type === 'hakim');
      const threatened = nearestFoeD <= ai.retreatThreatRange;
      if (!u.retreating && hpFrac(u) < ai.retreatHpShare && cover && threatened) u.retreating = true;
      else if (u.retreating && (hpFrac(u) >= ai.retreatResumeHpShare || !cover || !threatened)) u.retreating = false;
    } else {
      u.retreating = false;
    }

    // ---- hakim ----
    if (isHakim) {
      const wounded = allies
        .filter((a) => a.hp < capHp(a) - 1 && rd(u, a) <= rangeOf(u))
        .sort((a, b) => hpFrac(a) - hpFrac(b))[0];
      if (wounded && now >= u.nextAttackT) {
        const amt = healEff(u) * intensityHeal() * rollVar();
        healUnit(u, wounded, amt, false);
        wounded.slowUntil = -1;
        wounded.burnUntil = -1;
        wounded.oilUntil = -1;
        u.mana = Math.min(u.tc.manaMax, u.mana + cfg.mana.perAttack);
        u.nextAttackT = now + u.tc.attackCdMs;
      }
      if (!u.holdReleased || rooted) return;
      if (nearestFoe && nearestFoeD < ai.kiteRadius + 4) {
        const away = Math.max(1, dist(u.x, u.y, nearestFoe.x, nearestFoe.y));
        moveToward(u, u.x + ((u.x - nearestFoe.x) / away) * 10, u.y + ((u.y - nearestFoe.y) / away) * 10, ai.kiteSpeedMult);
        return;
      }
      const target = allies
        .filter((a) => a.hp < capHp(a) - 1)
        .sort((a, b) => hpFrac(a) - hpFrac(b))[0] ?? allies.filter((a) => FRONT_TYPES.has(a.type))[0];
      if (target && rd(u, target) > rangeOf(u) * 0.7) {
        const cap = myFront === null || hunt ? Infinity : myFront - ai.hakimBehind;
        if (myDepth < cap || depth(target) < myDepth) moveToward(u, target.x, target.y);
      }
      return;
    }

    // ---- everyone else ----
    const inRangeTarget = pickTarget(u, true);
    // a cavalry swinging round the line hits what it passes but does not stop for front-liners
    const driveBy = u.type === 'cavalry' && u.flankSide !== 0 && inRangeTarget !== undefined && !inRangeTarget.tc.isBackline;
    const goalTarget = driveBy ? pickTarget(u, false) : (inRangeTarget ?? pickTarget(u, false));
    const holdFight = inRangeTarget !== undefined && !driveBy;
    u.curTarget = goalTarget ? goalTarget.id : null;
    const canMove = u.holdReleased && !rooted;

    // waypoint (player order)
    if (u.waypoint && u.holdReleased && !rooted) {
      if (dist(u.x, u.y, u.waypoint.x, u.waypoint.y) <= 7 || nearestFoeD <= 14) u.waypoint = null;
      else {
        moveToward(u, u.waypoint.x, u.waypoint.y);
        if (inRangeTarget && u.tc.isRanged && now >= u.nextAttackT) doAttack(u, inRangeTarget);
        return;
      }
    }

    if (canMove) {
      const fire = inEnemyFire(u);
      const engagedMelee = !u.tc.isRanged && holdFight;
      if (fire && !engagedMelee) {
        // spread out of the fire zone
        const dd = Math.max(1, dist(u.x, u.y, fire.x, fire.y));
        const bd = backDir(u);
        moveToward(u, u.x + ((u.x - fire.x) / dd) * 12 + bd.x * 3, u.y + ((u.y - fire.y) / dd) * 12 + bd.y * 3);
      } else if (u.tc.isRanged) {
        // archer / naffat: kite, stay behind the line, advance only until in range
        const melee = nearest(u, foes.filter((e) => !e.tc.isRanged && !isStunned(e)));
        if (melee && rd(u, melee) < ai.archerKiteRange) {
          const kp = kiteStep(u, melee);
          if (kp) moveToward(u, kp.x, kp.y, ai.kiteSpeedMult);
        } else if (!holdFight && goalTarget) {
          const cap = myFront === null || hunt ? Infinity : myFront - ai.backlineGap;
          moveToward(u, goalTarget.x, goalTarget.y, myDepth < cap ? 1 : ai.backlineSlow);
        }
      } else if (u.retreating) {
        const cover = allies.filter((a) => a.type === 'shieldbearer');
        const c = cover.length > 0 ? nearest(u, cover) : nearest(u, allies.filter((a) => a.type === 'hakim'));
        if (c) {
          const bd = backDir(u);
          moveToward(u, c.x + bd.x * 12, c.y + bd.y * 12);
        }
      } else if (u.type === 'shieldbearer' && u.icpPt && !hunt) {
        if (dist(u.x, u.y, u.icpPt.x, u.icpPt.y) > 3) moveToward(u, u.icpPt.x, u.icpPt.y);
      } else if (u.type === 'shieldbearer' && u.guardOf !== null && !hunt) {
        const g = units[u.guardOf]!;
        if (g.alive && !holdFight) {
          const foe = nearest(g, foes);
          let dx = fw.x;
          let dy = fw.y;
          if (foe) {
            const dd = Math.max(1, dist(g.x, g.y, foe.x, foe.y));
            dx = (foe.x - g.x) / dd;
            dy = (foe.y - g.y) / dd;
          }
          moveToward(u, g.x + dx * ai.guardDistance, g.y + dy * ai.guardDistance);
        }
      } else if (!holdFight && goalTarget) {
        let mult = 1;
        if (u.type === 'cavalry') {
          const ready = hunt || ctx[u.side].engaged || now >= ai.cavWaitMs || nearestFoeD <= 30 || ctx[u.side].front === null;
          if (!ready) mult = 0;
        } else if (!hunt && myFront !== null && myDepth - myFront > ai.cohesionLead && nearestFoeD > 26) {
          mult = ai.cohesionSlow;
        }
        if (mult > 0) {
          const goal = u.type === 'cavalry' ? flankGoal(u, goalTarget) : goalTarget;
          moveToward(u, goal.x, goal.y, mult);
        }
      }
    }

    // attack after moving decision (ranged shoot while kiting)
    if (inRangeTarget && now >= u.nextAttackT && !isStunned(u)) {
      if (!u.retreating || rd(u, inRangeTarget) <= rangeOf(u)) doAttack(u, inRangeTarget);
    }
  };

  // ---------- snapshots ----------
  const recordFrame = (): void => {
    const snap: V6xSnapshot[] = units.map((u) => ({
      id: u.id,
      x: round1(u.x),
      y: round1(u.y),
      hp: round1(u.hp),
      alive: u.alive,
      m: u.alive ? u.membersAlive : 0,
      mana: Math.round(clamp(u.mana / u.tc.manaMax, 0, 1) * 100) / 100,
      facing: u.facing,
      stunned: u.alive && u.stunUntil > now,
      burning: u.alive && u.burnUntil > now,
      slowed: u.alive && u.slowUntil > now,
      shredded: u.alive && u.shredUntil > now,
      wall: u.alive && u.wallUntil > now,
      brace: u.alive && u.braceUntil > now,
      taunted: u.alive && u.tauntUntil > now,
      retreating: u.alive && u.retreating,
    }));
    frames.push({ t: now, units: snap });
  };

  recordFrame();
  let winner: V6xSideId = 'defender';
  let reason: 'wiped' | 'timeout' = 'timeout';

  for (now = cfg.tickMs; now <= cfg.maxDurationMs; now += cfg.tickMs) {
    if (now >= cfg.suddenIntensityMs) {
      const step = 1 + Math.floor((now - cfg.suddenIntensityMs) / cfg.suddenIntensityStepMs);
      if (step > intensityStep) {
        intensityStep = step;
        events.push({ t: now, kind: 'intensity', step });
      }
    }
    refreshContext();

    // passive mana
    for (const u of units) {
      if (u.alive) u.mana = Math.min(u.tc.manaMax, u.mana + cfg.mana.passivePerSec * dt);
    }

    // zones
    for (const z of zones) {
      if (z.expiresAt <= now) continue;
      const src = units[z.sourceId]!;
      for (const e of units) {
        if (!e.alive || e.side === z.side) continue;
        if (dist(e.x, e.y, z.x, z.y) - (e.radius - R0) > z.r) continue;
        if (z.kind === 'fire') {
          e.burnUntil = now + cfg.tickMs * 2;
          if (src.p3) {
            if (e.oilUntil <= now) emitPassive('shoela_oil', src, e);
            e.oilUntil = e.burnUntil + sk2.shoela.afterMs;
          }
          dealDamage(e, z.dps * dt, {
            src,
            side: z.side,
            ranged: false,
            ignore: cfg.skills.cauldron.armorIgnore,
          });
        } else {
          dealDamage(e, z.dps * dt, { src, side: z.side, ranged: true, srcPt: { x: src.x, y: src.y } });
          if (e.alive) {
            e.slowShare = Math.max(e.slowShare, cfg.skills.rain.slowShare);
            e.slowUntil = Math.max(e.slowUntil, now + cfg.skills.rain.slowMs);
          }
        }
      }
    }
    for (let i = zones.length - 1; i >= 0; i--) if (zones[i]!.expiresAt <= now) zones.splice(i, 1);

    // spear braces
    for (const u of units) {
      if (!u.alive || !braceActive(u) || isStunned(u)) continue;
      for (const e of units) {
        if (!e.alive || e.side === u.side || u.braceHit.has(e.id)) continue;
        if (dist(u.x, u.y, e.x, e.y) - (e.radius - R0) > cfg.skills.brace.radius) continue;
        u.braceHit.add(e.id);
        const mult = cfg.skills.brace.hitMult * (e.type === 'cavalry' ? cfg.skills.brace.vsCavMult : 1);
        skillHit(u, e, atkEff(u) * mult * rollVar(), 'brace', false);
        if (e.alive) {
          applyStun(e, cfg.skills.brace.stunMs);
          e.chargeRun = 0;
          e.chargeReady = false;
          if (e.type === 'cavalry') {
            events.push({
              t: now,
              kind: 'dash',
              s: e.id,
              fx: round1(e.x),
              fy: round1(e.y),
              tx: round1(u.x),
              ty: round1(u.y),
              stoppedBy: u.id,
            });
          }
        }
      }
    }

    // act in a seeded random order each tick (no side keeps the first move)
    const order = rng.shuffle(alive().map((u) => u.id));
    for (const id of order) {
      const u = units[id]!;
      if (!u.alive) continue;
      if (u.shieldUntil <= now) u.shield = 0;
      act(u);
    }

    // soft collision
    for (let i = 0; i < units.length; i++) {
      const a = units[i]!;
      if (!a.alive) continue;
      for (let j = i + 1; j < units.length; j++) {
        const b = units[j]!;
        if (!b.alive) continue;
        const minSep = (a.radius + b.radius) * 0.82;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.01 && d < minSep) {
          const push = (minSep - d) * 0.35;
          const ux = dx / d;
          const uy = dy / d;
          nudge(a, -ux * push, -uy * push);
          nudge(b, ux * push, uy * push);
        } else if (d <= 0.01) {
          nudge(a, -0.3, 0);
          nudge(b, 0.3, 0);
        }
      }
    }

    if (now % cfg.snapshotIntervalMs === 0) recordFrame();
    const atkAlive = units.filter((u) => u.side === 'attacker' && u.alive).length;
    const defAlive = units.filter((u) => u.side === 'defender' && u.alive).length;
    if (atkAlive === 0 || defAlive === 0) {
      winner = atkAlive > 0 ? 'attacker' : 'defender';
      reason = 'wiped';
      recordFrame();
      break;
    }
  }

  const durationMs = Math.min(now, cfg.maxDurationMs);
  const share = (side: V6xSideId): number => {
    const mine = units.filter((u) => u.side === side);
    return mine.reduce((s, u) => s + Math.max(0, u.hp), 0) / mine.reduce((s, u) => s + u.maxHp, 0);
  };
  const hpShare = { attacker: round1(share('attacker') * 1000) / 1000, defender: round1(share('defender') * 1000) / 1000 };
  if (reason === 'timeout') winner = hpShare.attacker > hpShare.defender ? 'attacker' : 'defender';
  events.push({ t: durationMs, kind: 'end', winner, reason });

  const result: V6xResult = {
    winner,
    reason,
    durationMs,
    survivors: {
      attacker: units.filter((u) => u.side === 'attacker' && u.alive).length,
      defender: units.filter((u) => u.side === 'defender' && u.alive).length,
    },
    hpShare,
    totalDamage: { attacker: round1(totalDamage.attacker), defender: round1(totalDamage.defender) },
    healingDone: { attacker: round1(healingDone.attacker), defender: round1(healingDone.defender) },
    casts,
    passiveProcs,
    firstCastMs,
  };
  const log: V6xLog = {
    sim_version: cfg.simVersion,
    format,
    terrain,
    arena,
    units: logUnits,
    frames,
    events,
    summary: result,
  };
  return { result, log };
}
