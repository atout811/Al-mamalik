/** LAB ONLY. All numbers of the cell-combat prototype. Nothing here is an approved game rule. */
export type UnitType = 'sanad' | 'haddam' | 'sakhr' | 'barq' | 'watar' | 'shoela' | 'balsam';
export type Side = 'attacker' | 'defender';
export const TYPES: readonly UnitType[] = ['sanad', 'haddam', 'sakhr', 'barq', 'watar', 'shoela', 'balsam'];

export interface TypeCfg {
  readonly name: string;
  readonly role: string;
  readonly hp: number;
  readonly armor: number;
  readonly atk: number;
  /** Heal amount per cycle for support units (balsam). */
  readonly heal?: number;
  /** Attack range in cells (1 = the neighbouring cell). */
  readonly range: number;
  /** Full attack cycle, and the part of it before the blow lands (melee) or the arrow leaves (archer). */
  readonly cycleMs: number;
  readonly windupMs: number;
  readonly stepMs: number;
}

/** Three horses to compare: the first prototype's leap, a real ride round the flank, and the ride with a final charge. */
export type Horse = 'leap' | 'flank' | 'charge';

export const CFG = {
  /** 'charge' is the lab baseline since 2026-12-20 (Hesham). The other two stay for comparison runs only. */
  horse: 'charge' as Horse,
  cols: 7,
  rows: 10,
  deployRows: 4,
  maxUnits: 12,
  tickMs: 50,
  startMs: 900,
  /** Each fighter's first decision is up to this late (seeded). */
  startJitterMs: 500,
  /** Each blow's cycle varies by this share (seeded), so a line does not swing like one machine. */
  cycleJitter: 0.18,
  maxMs: 45_000,
  rageFromMs: 20_000,
  rageEveryMs: 3_000,
  ragePerStep: 0.25,
  variance: 0.08,
  arrowMsPerCell: 85,
  /** After an attack target leaves or dies, a short beat before the next decision. */
  retargetMs: 120,
  types: {
    sanad: { name: 'سند', role: 'يقف قدّام ويشد الضرب عليه', hp: 780, armor: 0.35, atk: 112, range: 1, cycleMs: 2500, windupMs: 500, stepMs: 520 },
    haddam: { name: 'هدّام', role: 'يكسر الدروع ويمسح الصف الأول', hp: 640, armor: 0.12, atk: 164, range: 1, cycleMs: 2200, windupMs: 480, stepMs: 480 },
    sakhr: { name: 'صخر', role: 'يطعن من ورا الترس ويوقف الفارس', hp: 560, armor: 0.15, atk: 144, range: 2, cycleMs: 2600, windupMs: 500, stepMs: 500 },
    barq: { name: 'برق', role: 'ينط على أبعد عدو في ناحيته', hp: 590, armor: 0.15, atk: 168, range: 1, cycleMs: 2000, windupMs: 420, stepMs: 320 },
    watar: { name: 'وتر', role: 'ترمي من بعيد وتعاقب الزحمة', hp: 370, armor: 0, atk: 196, range: 4, cycleMs: 2700, windupMs: 600, stepMs: 500 },
    shoela: { name: 'شعلة', role: 'يرمي نار تحرق المجموعات', hp: 400, armor: 0.05, atk: 148, range: 3, cycleMs: 2600, windupMs: 560, stepMs: 500 },
    balsam: { name: 'بلسم', role: 'يعالج الجرحى ويديهم درع', hp: 410, armor: 0.05, atk: 0, heal: 135, range: 3, cycleMs: 2400, windupMs: 500, stepMs: 500 },
  } as Record<UnitType, TypeCfg>,
  /** Sanad: pulls the enemies near him onto himself and takes less damage meanwhile. */
  taunt: { radius: 2, ms: 2600, takenMult: 0.6, cooldownMs: 9000, castMs: 350 },
  /** Sakhr: a ready spear stops the first enemy that comes into reach, or a dash that lands in reach. */
  brace: { mult: 1.25, stunMs: 600, dashMult: 1.5, dashStunMs: 1600, cooldownMs: 7000 },
  /** Barq: one leap per battle. */
  leap: { atMs: 500, rearMs: 500, flyMs: 650, maxSideways: 3.5, mult: 1, stunMs: 700 },
  /** Barq in the 'flank' and 'charge' versions. Costs steer the route: he prefers open ground to enemy reach. */
  ride: {
    stepMs: 270,
    /** He holds until his own infantry trades blows (spears in the front are pinned then), or until this time. */
    waitMs: 4000,
    nearEnemy: 2,
    inSpearReach: 3,
    backtrack: 5,
    /** Past this route cost the way round counts as closed and he fights what is in front of him. */
    closedAt: 26,
    recheckMs: 2500,
    charge: { minCells: 2, maxCells: 3, rearMs: 350, msPerCell: 110, mult: 1.1, stunMs: 350, cooldownMs: 6000 },
    stopMult: 1.4,
    stopStunMs: 1500,
  },
  /**
   * The centre breakthrough. A shield with a comrade on foot right behind him shoves back an enemy on foot who has
   * nobody behind him, and steps into the hole. Two deep holds; one deep can be broken.
   */
  push: { on: true, stunMs: 600, stepMs: 380, cooldownMs: 3000 },
  /** Skills are earned: landing a plain blow and losing life both fill the charge. Archers are the only ones who do not start ready. */
  energy: {
    on: true, max: 100,
    start: { sanad: 100, haddam: 40, sakhr: 100, barq: 100, watar: 20, shoela: 20, balsam: 20 } as Record<UnitType, number>,
    perHit: { sanad: 20, haddam: 25, sakhr: 20, barq: 25, watar: 25, shoela: 25, balsam: 25 } as Record<UnitType, number>,
    perLife: 60,
  },
  /** One big moment at a time. */
  stage: { on: true, tauntMs: 900, sweepMs: 650, antidoteMs: 650, afterMs: 150 },
  /** Infantry placed in the last two rows keeps its post while an enemy horse is alive and nobody is close. */
  guard: { rows: 2, wakeRange: 3 },
  /** Watar: a volley on a marked cell and its neighbours. */
  volley: { firstMs: 4500, cooldownMs: 9000, aimMs: 450, fallMs: 650, range: 5, minEnemies: 2, mult: 0.8 },
  /** Haddam: ignores part of armor on every swing; sweep cleaves all adjacent foes and shreds their armor. */
  haddam: { armorIgnore: 0.2, sweepMult: 1.35, shredAmount: 0.25, shredMs: 4000, windupMs: 420, cooldownMs: 8000 },
  /** Shoela: fire flask splashes to neighbours; cauldron ignites a 1-cell radius zone for several ticks. */
  shoela: { splashMult: 0.5, firstMs: 4500, cooldownMs: 9000, aimMs: 450, fallMs: 550, range: 4, minEnemies: 2, burnDurMs: 3600, burnTickMs: 900, burnTickDmg: 58, burnArmorIgnore: 0.5 },
  /** Balsam: heals injured allies; antidote heals, shields and cleanses a 2-cell radius. */
  balsam: { firstMs: 4000, cooldownMs: 8500, castMs: 350, radius: 2, minMissing: 160, heal: 185, shield: 110, shieldMs: 3500 },
};
export type Cfg = typeof CFG;
/** The rules before the 'fewer, heavier blows' round, kept only to compare against. */
const old = (t: UnitType, atk: number, cycleMs: number, windupMs: number): TypeCfg => ({ ...CFG.types[t], atk, cycleMs, windupMs });
export const V1: Cfg = {
  ...CFG,
  startJitterMs: 250,
  cycleJitter: 0,
  types: {
    sanad: old('sanad', 56, 1250, 350),
    haddam: old('haddam', 82, 1100, 320),
    sakhr: old('sakhr', 72, 1300, 350),
    barq: old('barq', 84, 1000, 300),
    watar: old('watar', 98, 1350, 450),
    shoela: old('shoela', 74, 1300, 380),
    balsam: old('balsam', 0, 1200, 340),
  },
  brace: { ...CFG.brace, mult: 1.4, dashMult: 3 },
  leap: { ...CFG.leap, mult: 1.8 },
  ride: { ...CFG.ride, charge: { ...CFG.ride.charge, mult: 1.25 }, stopMult: 2.4 },
  volley: { ...CFG.volley, mult: 1.1 },
  energy: { ...CFG.energy, on: false },
  stage: { ...CFG.stage, on: false },
};
export const withHorse = (horse: Horse, cols = 7): Cfg => ({ ...CFG, horse, cols, startMs: horse === 'leap' ? 1750 : CFG.startMs });
