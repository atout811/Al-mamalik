/**
 * Trial: hand-played ambush against bandits in a canyon pass. Your thumb IS the shield gate: hold to shut, lift to let
 * bandits pour into the kill box, then unleash one of your three picked squads. Pure rules and numbers only: no Phaser,
 * no wall clock, no Math.random. All times are milliseconds; road depth `y` runs 0 (top) to 1 (camp).
 */
export type Squad = 'sanad' | 'sakhr' | 'haddam' | 'barq' | 'balsam' | 'shoela' | 'watar';
export type BanditKind = 'raider' | 'axeman' | 'rider' | 'chief';
export type BanditState =
  | 'approach'
  | 'wait'
  | 'windup'
  | 'charge_warn'
  | 'charging'
  | 'box'
  | 'stunned'
  | 'stalk'
  | 'chief_warn'
  | 'chief_charge'
  | 'chief_break'
  | 'retreat';

/** All seven squads, front-liners first. */
export const SQUADS: readonly Squad[] = ['sanad', 'sakhr', 'haddam', 'barq', 'balsam', 'shoela', 'watar'];
/** How many squads come into the pass. */
export const PICKS = 3;

export const RAID = {
  /** Army men at the start (13 per picked squad = 39 total). */
  menPerSquad: 13,
  /** Normalized depth along the canyon road. */
  road: {
    gate: 0.34,
    wait: 0.3,
    camp: 0.88,
  },
  gate: {
    maxHp: 100,
    /** Extra wall strength when Sanad is among the three picked squads. */
    sanadBonusHp: 28,
    /** Grace after lifting so a quick thumb hop from gate to squad card does not leak. */
    openGrace: 170,
    /** Brief brace when tapping a squad card ONLY if the gate was already closed. */
    strikeHold: 360,
    /** How long a shattered gate stays forced open before reforming. */
    brokenDuration: 4200,
    /** Men lost immediately when the shield wall shatters under pressure. */
    shatterMenLoss: 9,
    /** Integrity restored when the shield line reforms after breaking. */
    reformShare: 0.45,
    /** Passive recovery per second while the gate is open and resting. */
    restHealPerSec: 4.2,
    /** Steady pressure per second from each bandit pushing a closed gate. */
    crowdPushPerSec: 3.5,
    /** Fatigue cost and fumble lock for frantic slam-spam on nothing within the window. */
    spamWindow: 780,
    spamCost: 22,
    fumbleMs: 360,
    /** Extra reload delay when firing an offensive squad into an empty kill box. */
    whiffCdPenalty: 2400,
  },
  raider: {
    hp: 70,
    speedOut: 0.195,
    speedBox: 0.17,
    campLoss: 5,
  },
  axeman: {
    hp: 152,
    speedOut: 0.145,
    speedBox: 0.125,
    /** Warning duration before the wall-breaker lands (0.6..0.75s readable sweet spot). */
    tell: 700,
    gateDamage: 46,
    /** Stumble duration and vulnerability when the player lifts the gate in time. */
    whiffStun: 2200,
    whiffExpose: 2600,
    exposeMult: 1.75,
    dodgeGateHeal: 12,
    campLoss: 9,
  },
  rider: {
    hp: 122,
    /** Charge telegraph before galloping down the road. */
    tell: 740,
    speedCharge: 0.48,
    speedBreak: 0.64,
    /** Closing the gate within this window before impact triggers a Perfect Slam. */
    slamWindow: 680,
    slamRecoil: 50,
    slamStun: 2200,
    slamGateHeal: 10,
    blockGateDamage: 18,
    blockRecoil: 18,
    rearmDelay: 2400,
    campLoss: 12,
  },
  chief: {
    hp: 650,
    /** Earliest and scheduled arrival times. */
    arriveAt: 37000,
    earlyArriveAt: 28000,
    /** Open-gate time needed to tempt the Chief into charging the kill box. */
    lureTime: 480,
    /** Telegraph before he rushes in (and before his break-out swing). */
    tell: 700,
    speedCharge: 0.3,
    speedTrapped: 0.075,
    speedFree: 0.29,
    /** Damage multiplier when trapped behind a shut gate vs charging freely through an open gate. */
    trappedMult: 1.55,
    freeMult: 0.3,
    /** Time inside before he winds up a heavy break-out swing. */
    trapDuration: 4600,
    breakGateDamage: 38,
    whiffStun: 2100,
    campLoss: 16,
    /** Escort reinforcements while the Chief stays alive. */
    reinforceEvery: 5800,
  },
  squads: {
    shoela: { cd: 5400, hit: 24, burnDuration: 3100, burnDps: 24 },
    watar: { cd: 3600, hit: 40, focusBonus: 44 },
    sakhr: { cd: 5300, hit: 42, duration: 2200, push: 0.16, riderBonus: 92, riderStun: 2300, slow: 0.38 },
    haddam: { cd: 5600, hit: 66, armorBonus: 46, push: 0.15, stun: 850 },
    barq: { cd: 5600, hit: 46, perEnemy: 9, maxBonus: 45, push: 0.24, stun: 1400 },
    sanad: { cd: 5900, hit: 36, repair: 30, healMen: 4, stun: 1650, push: 0.16, shoveOutside: 0.14 },
    balsam: { cd: 6000, healMen: 7, repair: 15, haste: 2100, slowDuration: 1600 },
  },
  /** Max fight time before endless escalation crushes stalling players. */
  overtimeAt: 64000,
} as const;

export type Rng = () => number;
export function seeded(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Bandit {
  readonly id: number;
  readonly kind: BanditKind;
  x: number;
  y: number;
  hp: number;
  readonly maxHp: number;
  state: BanditState;
  /** Timestamp for current state timer (windup end, stun end, rearm, etc.). */
  until: number;
  /** Timestamp when current telegraph started (for closing ring UI). */
  tellFrom: number;
  /** Vulnerable window (takes bonus damage). */
  exposedUntil: number;
  /** Slowed until this time. */
  slowUntil: number;
  /** Chief-only: whether he was slammed inside the kill box. */
  trapped: boolean;
  /** Chief-only: accumulated open-gate lure time. */
  lure: number;
  /** Chief-only: time when he will wind up his break-out swing if trapped. */
  breakAt: number;
  /** Last hit timestamp for flash feedback. */
  lastHitAt: number;
  /** Visual stride jitter. */
  readonly seed: number;
}

export type RaidEvent =
  | { kind: 'spawn'; id: number; bandit: BanditKind }
  | { kind: 'gate_slam'; fumble: boolean }
  | { kind: 'gate_open' }
  | { kind: 'gate_hit'; damage: number; broken: boolean; by: BanditKind }
  | { kind: 'gate_reform' }
  | { kind: 'axe_whiff'; id: number; x: number; y: number }
  | { kind: 'rider_slam'; id: number; x: number; y: number; damage: number }
  | { kind: 'rider_impale'; id: number; x: number; y: number; damage: number }
  | { kind: 'rider_block'; id: number; x: number; y: number }
  | { kind: 'chief_arrive'; id: number }
  | { kind: 'chief_lured'; id: number }
  | { kind: 'chief_trapped'; id: number }
  | { kind: 'chief_escaped'; id: number }
  | { kind: 'camp_hit'; lost: number; by: BanditKind; x: number }
  | {
      kind: 'squad_use';
      squad: Squad;
      hits: number;
      damage: number;
      empty: boolean;
      heal: number;
      repair: number;
    }
  | { kind: 'bandit_die'; id: number; bandit: BanditKind; x: number; y: number }
  | { kind: 'burn_tick'; damage: number; hits: number };

interface WaveEntry {
  readonly at: number;
  readonly kind: BanditKind;
  readonly count: number;
  readonly gap: number;
}

const SCRIPT: readonly WaveEntry[] = [
  { at: 800, kind: 'raider', count: 3, gap: 420 },
  { at: 5200, kind: 'raider', count: 4, gap: 380 },
  { at: 9600, kind: 'axeman', count: 1, gap: 0 },
  { at: 10300, kind: 'raider', count: 3, gap: 420 },
  { at: 15200, kind: 'rider', count: 1, gap: 0 },
  { at: 16200, kind: 'raider', count: 4, gap: 360 },
  { at: 20400, kind: 'axeman', count: 1, gap: 0 },
  { at: 21500, kind: 'rider', count: 1, gap: 0 },
  { at: 22200, kind: 'raider', count: 4, gap: 340 },
  { at: 26200, kind: 'rider', count: 1, gap: 0 },
  { at: 27400, kind: 'axeman', count: 1, gap: 0 },
  { at: 28000, kind: 'raider', count: 4, gap: 340 },
  { at: 32200, kind: 'rider', count: 1, gap: 0 },
  { at: 33200, kind: 'axeman', count: 1, gap: 0 },
  { at: 33800, kind: 'raider', count: 3, gap: 340 },
];

export interface Raid {
  now: number;
  readonly picked: readonly Squad[];
  men: number;
  readonly maxMen: number;
  gateHp: number;
  readonly gateMaxHp: number;
  /** Whether the player's thumb is holding the gate shut. */
  holding: boolean;
  /** Effective gate state right now (false = open, fumbled, or broken). */
  gateClosed: boolean;
  gateBrokenUntil: number;
  gateFumbleUntil: number;
  openGraceUntil: number;
  strikeHoldUntil: number;
  /** Last time the gate snapped from open to closed. */
  gateSlamAt: number;
  /** Consecutive rapid slams on nothing (only mashing fumbles, never a single quick flick). */
  spamStreak: number;
  /** Active timed effects in the kill box. */
  fireUntil: number;
  fireNextTick: number;
  spearsUntil: number;
  /** Per-squad ready timestamps (`now >= readyAt[s]` means usable). */
  readonly readyAt: Record<Squad, number>;
  readonly bandits: Bandit[];
  nextId: number;
  /** Pending scripted spawns: `{ at, kind }`. */
  readonly queue: { at: number; kind: BanditKind }[];
  chiefSpawned: boolean;
  chiefKilled: boolean;
  nextReinforceAt: number;
  reinforceWave: number;
  /** Running stats for end card and tests. */
  stats: {
    killed: number;
    axeDodges: number;
    riderBlocks: number;
    chiefTraps: number;
    squadUses: number;
  };
  /** Events emitted during the latest call; drained by the scene. */
  events: RaidEvent[];
}

export function newRaid(picked: readonly Squad[] = ['sanad', 'shoela', 'watar'], rng: Rng = seeded(1)): Raid {
  const clean = SQUADS.filter((s) => picked.includes(s)).slice(0, PICKS);
  const chosen: readonly Squad[] = clean.length === PICKS ? clean : ['sanad', 'shoela', 'watar'];
  const maxMen = RAID.menPerSquad * PICKS;
  const gateMaxHp = RAID.gate.maxHp + (chosen.includes('sanad') ? RAID.gate.sanadBonusHp : 0);
  const queue: { at: number; kind: BanditKind }[] = [];
  for (const w of SCRIPT) {
    for (let i = 0; i < w.count; i++) {
      queue.push({ at: w.at + i * w.gap + Math.round((rng() - 0.5) * 140), kind: w.kind });
    }
  }
  queue.sort((a, b) => a.at - b.at);
  return {
    now: 0,
    picked: chosen,
    men: maxMen,
    maxMen,
    gateHp: gateMaxHp,
    gateMaxHp,
    holding: true,
    gateClosed: true,
    gateBrokenUntil: 0,
    gateFumbleUntil: 0,
    openGraceUntil: 0,
    strikeHoldUntil: 0,
    gateSlamAt: -9999,
    spamStreak: 0,
    fireUntil: 0,
    fireNextTick: 0,
    spearsUntil: 0,
    readyAt: { sanad: 0, sakhr: 0, haddam: 0, barq: 0, balsam: 0, shoela: 0, watar: 0 },
    bandits: [],
    nextId: 1,
    queue,
    chiefSpawned: false,
    chiefKilled: false,
    nextReinforceAt: 0,
    reinforceWave: 0,
    stats: { killed: 0, axeDodges: 0, riderBlocks: 0, chiefTraps: 0, squadUses: 0 },
    events: [],
  };
}

export const isGateBroken = (r: Raid): boolean => r.now < r.gateBrokenUntil;
export const inBox = (b: Bandit): boolean => b.y >= RAID.road.gate && b.y < RAID.road.camp && b.hp > 0;
export const boxBandits = (r: Raid): Bandit[] => r.bandits.filter(inBox);
export const chiefOf = (r: Raid): Bandit | undefined => r.bandits.find((b) => b.kind === 'chief' && b.hp > 0);
export const squadCdLeft = (r: Raid, s: Squad): number => Math.max(0, r.readyAt[s] - r.now);
export const canUseSquad = (r: Raid, s: Squad): boolean => r.picked.includes(s) && r.now >= r.readyAt[s];
export const outcome = (r: Raid): 'won' | 'lost' | null =>
  r.chiefKilled ? 'won' : r.men <= 0 ? 'lost' : null;

export function drainEvents(r: Raid): RaidEvent[] {
  const out = r.events;
  r.events = [];
  return out;
}

/** Whether an axeman or chief is mid-windup at the gate (lifting responds immediately to dodge it). */
function hasGateWindup(r: Raid): boolean {
  return r.bandits.some((b) => b.hp > 0 && (b.state === 'windup' || b.state === 'chief_break'));
}

function hasIncomingThreat(r: Raid): boolean {
  return r.bandits.some(
    (b) =>
      b.hp > 0 &&
      ((b.kind === 'rider' && (b.state === 'charging' || b.state === 'charge_warn')) ||
        (b.kind === 'chief' && (b.state === 'chief_charge' || inBox(b)))),
  );
}

function updateGateFlag(r: Raid): void {
  const blocked = isGateBroken(r) || r.now < r.gateFumbleUntil;
  const wantClosed = !blocked && (r.holding || r.now < r.strikeHoldUntil || r.now < r.openGraceUntil);
  if (wantClosed && !r.gateClosed) {
    const rapid = r.now - r.gateSlamAt < RAID.gate.spamWindow && !hasIncomingThreat(r);
    r.gateSlamAt = r.now;
    r.spamStreak = rapid ? r.spamStreak + 1 : 0;
    if (r.spamStreak >= 2) {
      r.gateFumbleUntil = r.now + RAID.gate.fumbleMs;
      damageGate(r, RAID.gate.spamCost, 'raider');
      r.events.push({ kind: 'gate_slam', fumble: true });
      return;
    }
    r.gateClosed = true;
    const chief = chiefOf(r);
    if (chief && inBox(chief) && !chief.trapped && chief.y >= RAID.road.gate + 0.03) {
      trapChief(r, chief);
    }
    r.events.push({ kind: 'gate_slam', fumble: false });
  } else if (!wantClosed && r.gateClosed) {
    r.gateClosed = false;
    r.events.push({ kind: 'gate_open' });
  }
}

/** Player presses or releases the shield gate. */
export function holdGate(r: Raid, held: boolean): void {
  if (outcome(r)) return;
  if (r.holding === held) return;
  r.holding = held;
  if (!held) {
    r.openGraceUntil = hasGateWindup(r) ? r.now : r.now + RAID.gate.openGrace;
  } else {
    r.openGraceUntil = 0;
  }
  updateGateFlag(r);
}

function damageGate(r: Raid, amount: number, by: BanditKind): void {
  if (isGateBroken(r) || amount <= 0) return;
  r.gateHp = Math.max(0, r.gateHp - amount);
  const broken = r.gateHp <= 0;
  if (broken) {
    r.gateBrokenUntil = r.now + RAID.gate.brokenDuration;
    r.gateClosed = false;
    r.openGraceUntil = 0;
    r.strikeHoldUntil = 0;
    r.men = Math.max(0, r.men - RAID.gate.shatterMenLoss);
  }
  r.events.push({ kind: 'gate_hit', damage: Math.round(amount), broken, by });
}

function trapChief(r: Raid, chief: Bandit): void {
  chief.trapped = true;
  chief.state = 'box';
  chief.breakAt = r.now + RAID.chief.trapDuration;
  r.stats.chiefTraps += 1;
  r.events.push({ kind: 'chief_trapped', id: chief.id });
}

function spawnBandit(r: Raid, kind: BanditKind, rng: Rng): Bandit {
  const maxHp =
    kind === 'raider'
      ? RAID.raider.hp
      : kind === 'axeman'
        ? RAID.axeman.hp
        : kind === 'rider'
          ? RAID.rider.hp
          : RAID.chief.hp;
  const x = kind === 'chief' ? 0 : (rng() * 2 - 1) * (kind === 'rider' ? 0.36 : 0.44);
  const state: BanditState = kind === 'rider' ? 'charge_warn' : kind === 'chief' ? 'stalk' : 'approach';
  const tell = kind === 'rider' ? RAID.rider.tell : 0;
  const b: Bandit = {
    id: r.nextId++,
    kind,
    x,
    y: kind === 'chief' ? 0.04 : 0.02,
    hp: maxHp,
    maxHp,
    state,
    until: tell ? r.now + tell : 0,
    tellFrom: tell ? r.now : 0,
    exposedUntil: 0,
    slowUntil: 0,
    trapped: false,
    lure: 0,
    breakAt: 0,
    lastHitAt: -9999,
    seed: rng(),
  };
  r.bandits.push(b);
  r.events.push({ kind: 'spawn', id: b.id, bandit: kind });
  if (kind === 'chief') r.events.push({ kind: 'chief_arrive', id: b.id });
  return b;
}

function hurtBandit(r: Raid, b: Bandit, raw: number): number {
  if (b.hp <= 0) return 0;
  let mult = 1;
  if (r.now < b.exposedUntil) mult *= RAID.axeman.exposeMult;
  if (b.kind === 'chief') mult *= b.trapped ? RAID.chief.trappedMult : RAID.chief.freeMult;
  const dmg = Math.round(raw * mult);
  b.hp = Math.max(0, b.hp - dmg);
  b.lastHitAt = r.now;
  if (b.hp <= 0) {
    r.stats.killed += 1;
    if (b.kind === 'chief') r.chiefKilled = true;
    r.events.push({ kind: 'bandit_die', id: b.id, bandit: b.kind, x: b.x, y: b.y });
  }
  return dmg;
}

function pushBack(b: Bandit, amount: number): void {
  const floor = b.y >= RAID.road.gate ? RAID.road.gate + 0.02 : 0.04;
  b.y = Math.max(floor, b.y - amount);
}

/** Player taps one of the three picked squad cards. */
export function fireSquad(r: Raid, squad: Squad): boolean {
  if (outcome(r) || !canUseSquad(r, squad)) return false;
  r.stats.squadUses += 1;
  // Keeps an already-closed gate braced during a quick one-thumb hop, but never auto-closes an open gate.
  if (r.gateClosed && !isGateBroken(r) && !hasGateWindup(r)) {
    r.strikeHoldUntil = Math.max(r.strikeHoldUntil, r.now + RAID.gate.strikeHold);
  }
  const targets = boxBandits(r);
  let totalDmg = 0;
  let hits = 0;
  let heal = 0;
  let repair = 0;

  if (squad === 'shoela') {
    const cfg = RAID.squads.shoela;
    r.readyAt.shoela = r.now + cfg.cd;
    r.fireUntil = Math.max(r.fireUntil, r.now + cfg.burnDuration);
    r.fireNextTick = r.now + 400;
    for (const b of targets) {
      totalDmg += hurtBandit(r, b, cfg.hit);
      hits += 1;
    }
  } else if (squad === 'watar') {
    const cfg = RAID.squads.watar;
    r.readyAt.watar = r.now + cfg.cd;
    const focus = [...targets].sort((a, b) => {
      const score = (e: Bandit) =>
        (e.kind === 'chief' ? 1000 : 0) + (r.now < e.exposedUntil ? 300 : 0) + e.hp;
      return score(b) - score(a);
    })[0];
    for (const b of targets) {
      totalDmg += hurtBandit(r, b, cfg.hit + (b === focus ? cfg.focusBonus : 0));
      hits += 1;
    }
  } else if (squad === 'sakhr') {
    const cfg = RAID.squads.sakhr;
    r.readyAt.sakhr = r.now + cfg.cd;
    r.spearsUntil = Math.max(r.spearsUntil, r.now + cfg.duration);
    for (const b of targets) {
      const isRider = b.kind === 'rider';
      totalDmg += hurtBandit(r, b, cfg.hit + (isRider ? cfg.riderBonus : 0));
      pushBack(b, cfg.push);
      b.slowUntil = Math.max(b.slowUntil, r.now + cfg.duration);
      if (isRider && b.hp > 0) {
        b.state = 'stunned';
        b.until = Math.max(b.until, r.now + cfg.riderStun);
        b.exposedUntil = Math.max(b.exposedUntil, r.now + cfg.riderStun);
      }
      hits += 1;
    }
  } else if (squad === 'haddam') {
    const cfg = RAID.squads.haddam;
    r.readyAt.haddam = r.now + cfg.cd;
    for (const b of targets) {
      const armored = b.kind === 'axeman' || b.kind === 'chief';
      totalDmg += hurtBandit(r, b, cfg.hit + (armored ? cfg.armorBonus : 0));
      pushBack(b, cfg.push);
      if (b.hp > 0 && b.state !== 'chief_break') {
        b.state = 'stunned';
        b.until = Math.max(b.until, r.now + cfg.stun);
      }
      hits += 1;
    }
  } else if (squad === 'barq') {
    const cfg = RAID.squads.barq;
    r.readyAt.barq = r.now + cfg.cd;
    const crowdBonus = Math.min(cfg.maxBonus, targets.length * cfg.perEnemy);
    for (const b of targets) {
      totalDmg += hurtBandit(r, b, cfg.hit + crowdBonus);
      pushBack(b, cfg.push);
      if (b.hp > 0 && b.state !== 'chief_break') {
        b.state = 'stunned';
        b.until = Math.max(b.until, r.now + cfg.stun);
      }
      hits += 1;
    }
  } else if (squad === 'sanad') {
    const cfg = RAID.squads.sanad;
    r.readyAt.sanad = r.now + cfg.cd;
    if (isGateBroken(r)) {
      r.gateBrokenUntil = r.now;
      r.events.push({ kind: 'gate_reform' });
    }
    const beforeGate = r.gateHp;
    r.gateHp = Math.min(r.gateMaxHp, r.gateHp + cfg.repair);
    repair = Math.round(r.gateHp - beforeGate);
    const beforeMen = r.men;
    r.men = Math.min(r.maxMen, r.men + cfg.healMen);
    heal = r.men - beforeMen;
    for (const b of targets) {
      totalDmg += hurtBandit(r, b, cfg.hit);
      pushBack(b, cfg.push);
      if (b.hp > 0 && b.state !== 'chief_break') {
        b.state = 'stunned';
        b.until = Math.max(b.until, r.now + cfg.stun);
      }
      hits += 1;
    }
    for (const b of r.bandits) {
      if (b.hp > 0 && b.y < RAID.road.gate && b.kind !== 'chief') {
        b.y = Math.max(0.06, b.y - cfg.shoveOutside);
        if (b.state === 'windup' || b.state === 'wait') {
          b.state = 'approach';
          b.until = 0;
        }
      }
    }
    updateGateFlag(r);
  } else {
    const cfg = RAID.squads.balsam;
    r.readyAt.balsam = r.now + cfg.cd;
    const beforeMen = r.men;
    r.men = Math.min(r.maxMen, r.men + cfg.healMen);
    heal = r.men - beforeMen;
    const beforeGate = r.gateHp;
    r.gateHp = Math.min(r.gateMaxHp, r.gateHp + cfg.repair);
    repair = Math.round(r.gateHp - beforeGate);
    for (const other of r.picked) {
      if (other !== 'balsam') r.readyAt[other] = Math.max(r.now, r.readyAt[other] - cfg.haste);
    }
    for (const b of targets) {
      b.slowUntil = Math.max(b.slowUntil, r.now + cfg.slowDuration);
    }
  }

  const empty =
    hits === 0 &&
    squad !== 'sanad' &&
    squad !== 'balsam' &&
    !(squad === 'sakhr' && r.bandits.some((b) => b.kind === 'rider' && b.state === 'charging'));
  if (empty) {
    r.readyAt[squad] += RAID.gate.whiffCdPenalty;
  }
  r.events.push({ kind: 'squad_use', squad, hits, damage: totalDmg, empty, heal, repair });
  cleanupDead(r);
  return true;
}

function cleanupDead(r: Raid): void {
  for (let i = r.bandits.length - 1; i >= 0; i--) {
    if ((r.bandits[i] as Bandit).hp <= 0) r.bandits.splice(i, 1);
  }
}

/** Advance the raid by `dt` milliseconds (call with small steps <= 50ms). */
export function stepRaid(r: Raid, dt: number, rng: Rng): void {
  if (outcome(r) || dt <= 0) return;
  const wasBroken = isGateBroken(r);
  r.now += dt;
  const sec = dt / 1000;

  if (wasBroken && !isGateBroken(r)) {
    r.gateHp = Math.round(r.gateMaxHp * RAID.gate.reformShare);
    r.events.push({ kind: 'gate_reform' });
  }
  updateGateFlag(r);

  while (r.queue.length > 0 && (r.queue[0] as { at: number }).at <= r.now) {
    const item = r.queue.shift() as { at: number; kind: BanditKind };
    spawnBandit(r, item.kind, rng);
  }

  if (!r.chiefSpawned) {
    const clearedEarly = r.now >= RAID.chief.earlyArriveAt && r.queue.length === 0 && r.bandits.length === 0;
    if (r.now >= RAID.chief.arriveAt || clearedEarly) {
      r.chiefSpawned = true;
      spawnBandit(r, 'chief', rng);
      spawnBandit(r, 'raider', rng);
      spawnBandit(r, 'raider', rng);
      r.nextReinforceAt = r.now + RAID.chief.reinforceEvery;
    }
  } else if (!r.chiefKilled && r.now >= r.nextReinforceAt) {
    const overtime = r.now >= RAID.overtimeAt;
    r.reinforceWave += 1;
    const mod = r.reinforceWave % 3;
    if (mod === 1) {
      spawnBandit(r, 'axeman', rng);
      spawnBandit(r, 'raider', rng);
      spawnBandit(r, 'raider', rng);
    } else if (mod === 2) {
      spawnBandit(r, 'rider', rng);
      spawnBandit(r, 'raider', rng);
      spawnBandit(r, 'raider', rng);
    } else {
      spawnBandit(r, 'axeman', rng);
      spawnBandit(r, 'rider', rng);
      spawnBandit(r, 'raider', rng);
    }
    if (overtime) {
      spawnBandit(r, 'axeman', rng);
      spawnBandit(r, 'rider', rng);
    }
    r.nextReinforceAt = r.now + (overtime ? 3800 : RAID.chief.reinforceEvery);
  }

  if (r.now < r.fireUntil && r.now >= r.fireNextTick) {
    r.fireNextTick += 400;
    const tickDmg = RAID.squads.shoela.burnDps * 0.4;
    let total = 0;
    let hits = 0;
    for (const b of boxBandits(r)) {
      total += hurtBandit(r, b, tickDmg);
      hits += 1;
    }
    if (hits > 0) r.events.push({ kind: 'burn_tick', damage: total, hits });
  }

  if (!r.gateClosed && !isGateBroken(r) && r.gateHp < r.gateMaxHp) {
    r.gateHp = Math.min(r.gateMaxHp, r.gateHp + RAID.gate.restHealPerSec * sec);
  }

  let pushers = 0;
  for (const b of [...r.bandits]) {
    if (b.hp <= 0) continue;
    stepBandit(r, b, sec, rng);
    if (b.hp > 0 && b.state === 'wait' && r.gateClosed) pushers += 1;
  }

  if (r.gateClosed && pushers > 0) {
    const pushDmg = Math.min(6, pushers) * RAID.gate.crowdPushPerSec * sec;
    r.gateHp = Math.max(0, r.gateHp - pushDmg);
    if (r.gateHp <= 0) {
      r.gateBrokenUntil = r.now + RAID.gate.brokenDuration;
      r.gateClosed = false;
      r.men = Math.max(0, r.men - RAID.gate.shatterMenLoss);
      r.events.push({ kind: 'gate_hit', damage: Math.ceil(pushDmg), broken: true, by: 'raider' });
    }
  }

  cleanupDead(r);
}

function stepBandit(r: Raid, b: Bandit, sec: number, rng: Rng): void {
  const slow = r.now < b.slowUntil ? RAID.squads.sakhr.slow : 1;
  const rush = isGateBroken(r) ? 1.45 : 1;
  const gateY = RAID.road.gate;
  const waitY = RAID.road.wait - (b.seed - 0.5) * 0.04;

  if (b.state === 'stunned') {
    if (r.now >= b.until) {
      b.state = b.y >= gateY ? 'box' : 'approach';
    }
    return;
  }

  if (b.kind === 'raider') {
    if (b.state === 'approach' || b.state === 'wait') {
      if (!r.gateClosed) {
        b.state = 'approach';
        b.y += RAID.raider.speedOut * rush * slow * sec;
        b.x += (Math.max(-0.36, Math.min(0.36, b.x)) - b.x) * Math.min(1, sec * 5);
        if (b.y >= gateY) b.state = 'box';
      } else {
        if (b.y < waitY) b.y = Math.min(waitY, b.y + RAID.raider.speedOut * sec);
        else b.state = 'wait';
      }
      return;
    }
    if (b.state === 'box') {
      b.y += RAID.raider.speedBox * rush * slow * sec;
      if (b.y >= RAID.road.camp) hitCamp(r, b, RAID.raider.campLoss);
    }
    return;
  }

  if (b.kind === 'axeman') {
    if (b.state === 'approach' || b.state === 'wait') {
      if (!r.gateClosed) {
        b.state = 'approach';
        b.y += RAID.axeman.speedOut * rush * slow * sec;
        if (b.y >= gateY) b.state = 'box';
      } else if (b.y < waitY) {
        b.y = Math.min(waitY, b.y + RAID.axeman.speedOut * sec);
      } else {
        b.state = 'windup';
        b.tellFrom = r.now;
        b.until = r.now + RAID.axeman.tell;
      }
      return;
    }
    if (b.state === 'windup') {
      if (r.now < b.until) return;
      if (r.gateClosed) {
        damageGate(r, RAID.axeman.gateDamage, 'axeman');
        b.y = gateY + 0.06;
        b.state = 'box';
      } else {
        b.y = gateY + 0.11;
        b.state = 'stunned';
        b.until = r.now + RAID.axeman.whiffStun;
        b.exposedUntil = r.now + RAID.axeman.whiffExpose;
        if (!isGateBroken(r)) r.gateHp = Math.min(r.gateMaxHp, r.gateHp + RAID.axeman.dodgeGateHeal);
        r.stats.axeDodges += 1;
        r.events.push({ kind: 'axe_whiff', id: b.id, x: b.x, y: b.y });
      }
      return;
    }
    if (b.state === 'box') {
      b.y += RAID.axeman.speedBox * rush * slow * sec;
      if (b.y >= RAID.road.camp) hitCamp(r, b, RAID.axeman.campLoss);
    }
    return;
  }

  if (b.kind === 'rider') {
    if (b.state === 'charge_warn') {
      if (r.now >= b.until) {
        b.state = 'charging';
        b.tellFrom = r.now;
      }
      return;
    }
    if (b.state === 'charging') {
      const prevY = b.y;
      b.y += RAID.rider.speedCharge * slow * sec;
      if (prevY < gateY - 0.02 && b.y >= gateY - 0.02) {
        if (r.now < r.spearsUntil) {
          b.y = gateY + 0.05;
          const dmg = hurtBandit(r, b, RAID.squads.sakhr.hit + RAID.squads.sakhr.riderBonus);
          b.state = 'stunned';
          b.until = r.now + RAID.squads.sakhr.riderStun;
          b.exposedUntil = r.now + RAID.squads.sakhr.riderStun;
          r.stats.riderBlocks += 1;
          r.events.push({ kind: 'rider_impale', id: b.id, x: b.x, y: b.y, damage: dmg });
          return;
        }
        if (r.gateClosed) {
          const timedSlam = r.now - r.gateSlamAt <= RAID.rider.slamWindow;
          r.stats.riderBlocks += 1;
          if (timedSlam) {
            b.y = gateY + 0.07;
            const dmg = hurtBandit(r, b, RAID.rider.slamRecoil);
            b.state = 'stunned';
            b.until = r.now + RAID.rider.slamStun;
            b.exposedUntil = r.now + RAID.rider.slamStun;
            r.gateHp = Math.min(r.gateMaxHp, r.gateHp + RAID.rider.slamGateHeal);
            r.events.push({ kind: 'rider_slam', id: b.id, x: b.x, y: b.y, damage: dmg });
          } else {
            damageGate(r, RAID.rider.blockGateDamage, 'rider');
            hurtBandit(r, b, RAID.rider.blockRecoil);
            b.y = 0.1;
            b.x = (rng() * 2 - 1) * 0.34;
            b.state = 'charge_warn';
            b.tellFrom = r.now + RAID.rider.rearmDelay - RAID.rider.tell;
            b.until = r.now + RAID.rider.rearmDelay;
            r.events.push({ kind: 'rider_block', id: b.id, x: b.x, y: gateY });
          }
          return;
        }
        b.state = 'box';
      }
      return;
    }
    if (b.state === 'box') {
      if (r.now < r.spearsUntil && b.y < gateY + 0.25) {
        const dmg = hurtBandit(r, b, RAID.squads.sakhr.riderBonus);
        b.state = 'stunned';
        b.until = r.now + RAID.squads.sakhr.riderStun;
        b.exposedUntil = r.now + RAID.squads.sakhr.riderStun;
        r.stats.riderBlocks += 1;
        r.events.push({ kind: 'rider_impale', id: b.id, x: b.x, y: b.y, damage: dmg });
        return;
      }
      b.y += RAID.rider.speedBreak * slow * sec;
      if (b.y >= RAID.road.camp) hitCamp(r, b, RAID.rider.campLoss);
    }
    return;
  }

  // --- BANDIT CHIEF (BOSS) ---
  if (b.state === 'stalk') {
    if (b.y < 0.17) b.y = Math.min(0.17, b.y + 0.13 * sec);
    b.x = Math.sin(r.now / 950) * 0.26;
    const weak = !r.gateClosed && r.now >= r.spearsUntil;
    if (weak) {
      b.lure += isGateBroken(r) ? sec * 1800 : sec * 1000;
      if (b.lure >= RAID.chief.lureTime) {
        b.lure = 0;
        b.state = 'chief_warn';
        b.tellFrom = r.now;
        b.until = r.now + RAID.chief.tell;
        r.events.push({ kind: 'chief_lured', id: b.id });
      }
    } else {
      b.lure = Math.max(0, b.lure - sec * 600);
    }
    return;
  }

  if (b.state === 'chief_warn') {
    b.x *= Math.max(0, 1 - sec * 4);
    if (r.now >= b.until) {
      if (r.gateClosed) b.state = 'stalk';
      else b.state = 'chief_charge';
    }
    return;
  }

  if (b.state === 'chief_charge') {
    b.y += RAID.chief.speedCharge * slow * sec;
    if (b.y < gateY + 0.02 && r.gateClosed) {
      b.y = Math.min(b.y, waitY);
      b.state = 'stalk';
      return;
    }
    if (b.y >= gateY + 0.07) {
      b.state = 'box';
      if (r.gateClosed) trapChief(r, b);
    }
    return;
  }

  if (b.state === 'box') {
    if (!b.trapped && r.gateClosed) {
      trapChief(r, b);
    }
    if (b.trapped) {
      b.y += RAID.chief.speedTrapped * slow * sec;
      if (r.now >= b.breakAt) {
        b.state = 'chief_break';
        b.tellFrom = r.now;
        b.until = r.now + RAID.chief.tell;
        return;
      }
    } else {
      b.y += RAID.chief.speedFree * rush * slow * sec;
    }
    if (b.y >= RAID.road.camp) {
      r.men = Math.max(0, r.men - RAID.chief.campLoss);
      r.events.push({ kind: 'camp_hit', lost: RAID.chief.campLoss, by: 'chief', x: b.x });
      b.trapped = false;
      b.state = 'retreat';
    }
    return;
  }

  if (b.state === 'chief_break') {
    if (r.now < b.until) return;
    if (r.gateClosed) {
      damageGate(r, RAID.chief.breakGateDamage, 'chief');
      b.trapped = false;
      b.state = 'retreat';
      r.events.push({ kind: 'chief_escaped', id: b.id });
    } else {
      b.state = 'stunned';
      b.until = r.now + RAID.chief.whiffStun;
      b.exposedUntil = r.now + RAID.chief.whiffStun;
      b.breakAt = r.now + RAID.chief.trapDuration;
      r.stats.axeDodges += 1;
      r.events.push({ kind: 'axe_whiff', id: b.id, x: b.x, y: b.y });
    }
    return;
  }

  if (b.state === 'retreat') {
    b.y -= 0.34 * sec;
    if (b.y <= 0.17) {
      b.y = 0.17;
      b.trapped = false;
      b.lure = 0;
      b.state = 'stalk';
    }
  }
}

function hitCamp(r: Raid, b: Bandit, loss: number): void {
  r.men = Math.max(0, r.men - loss);
  b.hp = 0;
  r.events.push({ kind: 'camp_hit', lost: loss, by: b.kind, x: b.x });
}
