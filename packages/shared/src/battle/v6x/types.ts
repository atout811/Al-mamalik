import type { V6xFormat, V6xPriority, V6xStance, V6xTerrain, V6xType } from '../../config/battleSimV6x.ts';

export type V6xSideId = 'attacker' | 'defender';

export interface V6xPoint {
  readonly x: number;
  readonly y: number;
}

export interface V6xArena {
  readonly width: number;
  readonly height: number;
  /** Corner-to-corner diagonal length: the sides advance along it. */
  readonly diagonal: number;
  /** Depth (along the diagonal, from each corner) where the deploy zones end. */
  readonly zoneDepth: number;
}

export interface V6xUnitInput {
  readonly type: V6xType;
  readonly x: number;
  readonly y: number;
  readonly stance?: V6xStance;
  readonly priority?: V6xPriority;
  readonly waypoint?: V6xPoint | null;
  /** 1-4. Overrides the side level. */
  readonly level?: number;
}

export interface V6xSideInput {
  readonly units: readonly V6xUnitInput[];
  /** 1-4, default from config (L2 = the baseline numbers). */
  readonly level?: number;
}

/** Second (passive) skills, level 3+. */
export type V6xPassiveId =
  | 'sanad_stop'
  | 'haddam_crack'
  | 'sakhr_shoulder'
  | 'barq_flank'
  | 'watar_eye'
  | 'shoela_oil'
  | 'balsam_bandage';

export type V6xSkillId = 'wall' | 'sweep' | 'brace' | 'charge' | 'rain' | 'cauldron' | 'antidote';

export interface V6xLogUnit {
  readonly id: number;
  readonly side: V6xSideId;
  readonly type: V6xType;
  readonly level: number;
  /** Members in the slot at the start (1 in solo12, 5 in squad8). */
  readonly members: number;
  readonly maxHp: number;
  readonly manaMax: number;
  readonly radius: number;
  readonly x: number;
  readonly y: number;
}

export interface V6xSnapshot {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  readonly alive: boolean;
  /** Living members (squad8); 1 or 0 in solo12. */
  readonly m: number;
  /** Mana 0..1. */
  readonly mana: number;
  readonly facing: 1 | -1;
  readonly stunned: boolean;
  readonly burning: boolean;
  readonly slowed: boolean;
  readonly shredded: boolean;
  readonly wall: boolean;
  readonly brace: boolean;
  readonly taunted: boolean;
  readonly retreating: boolean;
}

export interface V6xFrame {
  readonly t: number;
  readonly units: readonly V6xSnapshot[];
}

export type V6xEvent =
  | {
      readonly t: number;
      readonly kind: 'attack';
      readonly s: number;
      readonly target: number;
      readonly dmg: number;
      readonly ranged: boolean;
      readonly hitT: number;
      readonly fx: number;
      readonly fy: number;
      readonly tx: number;
      readonly ty: number;
      readonly blockedBy?: number;
      readonly charge?: true;
      readonly splash?: true;
    }
  | {
      readonly t: number;
      readonly kind: 'skill';
      readonly s: number;
      readonly skill: V6xSkillId;
      readonly nameAr: string;
      readonly x: number;
      readonly y: number;
      readonly tx: number;
      readonly ty: number;
      readonly radius: number;
      readonly durMs: number;
      readonly targets: readonly number[];
    }
  | {
      readonly t: number;
      readonly kind: 'hit';
      readonly s: number;
      readonly target: number;
      readonly dmg: number;
      readonly skill: V6xSkillId;
    }
  | {
      readonly t: number;
      readonly kind: 'dash';
      readonly s: number;
      readonly fx: number;
      readonly fy: number;
      readonly tx: number;
      readonly ty: number;
      readonly stoppedBy?: number;
    }
  | {
      readonly t: number;
      readonly kind: 'heal';
      readonly s: number;
      readonly target: number;
      readonly amount: number;
      readonly skill?: true;
    }
  | {
      readonly t: number;
      readonly kind: 'zone';
      readonly zone: 'fire' | 'rain';
      readonly side: V6xSideId;
      readonly x: number;
      readonly y: number;
      readonly r: number;
      readonly durMs: number;
    }
  | {
      readonly t: number;
      readonly kind: 'passive';
      readonly passive: V6xPassiveId;
      /** The unit that owns the passive. */
      readonly s: number;
      /** The unit it acted on, when there is one. */
      readonly target?: number;
      readonly stacks?: number;
    }
  | { readonly t: number; readonly kind: 'member'; readonly s: number; readonly alive: number }
  | {
      readonly t: number;
      readonly kind: 'death';
      readonly s: number;
      readonly killer: number | null;
      readonly x: number;
      readonly y: number;
    }
  | { readonly t: number; readonly kind: 'intensity'; readonly step: number }
  | {
      readonly t: number;
      readonly kind: 'end';
      readonly winner: V6xSideId;
      readonly reason: 'wiped' | 'timeout';
    };

export interface V6xResult {
  readonly winner: V6xSideId;
  readonly reason: 'wiped' | 'timeout';
  readonly durationMs: number;
  readonly survivors: { readonly attacker: number; readonly defender: number };
  readonly hpShare: { readonly attacker: number; readonly defender: number };
  readonly totalDamage: { readonly attacker: number; readonly defender: number };
  readonly healingDone: { readonly attacker: number; readonly defender: number };
  readonly casts: Readonly<Record<V6xSkillId, number>>;
  /** Passive procs by id (sakhr_shoulder and shoela_oil count activations, not ticks). */
  readonly passiveProcs: Readonly<Record<V6xPassiveId, number>>;
  readonly firstCastMs: number | null;
}

export interface V6xLog {
  readonly sim_version: 10;
  readonly format: V6xFormat;
  readonly terrain: V6xTerrain;
  readonly arena: V6xArena;
  readonly units: readonly V6xLogUnit[];
  readonly frames: readonly V6xFrame[];
  readonly events: readonly V6xEvent[];
  readonly summary: V6xResult;
}
