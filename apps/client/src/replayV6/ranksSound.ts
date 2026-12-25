/** Which sound a recorded battle makes and when. Read once from the log, so the same battle always sounds the same. */
import { BATTLE_KIT, type CombatRanksEvent, type CombatRanksLog } from '@mamalik/shared';
import type { SfxName } from '../ui/tsAssets.ts';
import { isMeleeUnit, SHOT_FLIGHT } from './ranksLayout.ts';

export interface BattleCue {
  readonly tick: number;
  readonly name: SfxName;
}

/** Shortest time in real milliseconds before the same sound may start again; crowded moments keep it to one. */
const GAP_MS: Partial<Record<SfxName, number>> = {
  arrows: 420,
  arrowsHit: 420,
  aimed: 500,
  mirror: 500,
  potThrow: 450,
  potSmash: 450,
  clash: 750,
  heal: 2200,
  horn: 4000,
};
const GAP_OTHERS_MS = 180;
/** The hooves and the blow of a charge are 0.2 s into its sound; it starts early so the blow lands with the picture. */
const CHARGE_LEAD = 0.8;

const KIT_TRAPS = { fire_trench: 'fireTrap', sand_pit: 'sandPit', wood_stakes: 'stakes' } as const;
const BUFFS = {
  victory_call: 'horn',
  sandstorm: 'storm',
  mirror_shield: 'mirror',
  steadfast: 'hitHeavy',
} as const;

function eventSound(e: CombatRanksEvent): SfxName | undefined {
  switch (e.kind) {
    case 'charge':
    case 'brace':
    case 'breach':
      return e.kind;
    case 'potburst':
      return 'burst';
    case 'shieldwall':
      return 'shieldWall';
    case 'kittrap':
      return e.kitTrap ? KIT_TRAPS[e.kitTrap] : 'hitHeavy';
    case 'buff':
      return e.buff ? BUFFS[e.buff] : 'hitHeavy';
    case 'trap':
      return e.trap === 'oil_rune' ? 'burst' : e.trap === 'quicksand_sigil' ? 'sandPit' : 'hitHeavy';
    case 'ambush':
    case 'surprise':
      return 'hitHeavy';
    case 'rout':
      return 'hit';
    default:
      return undefined;
  }
}

/** Every sound of the battle in order. `outOfAmmoAt` is the tick from which each ranged squad fights with knives. */
export function battleCues(log: CombatRanksLog, outOfAmmoAt: readonly number[]): BattleCue[] {
  const cues: BattleCue[] = [];
  for (const e of log.events) {
    const name = eventSound(e);
    if (name) cues.push({ tick: Math.max(0, e.tick - (name === 'charge' ? CHARGE_LEAD : 0)), name });
  }
  const mirrorAt = log.events.find((e) => e.buff === 'mirror_shield')?.tick ?? Infinity;
  for (const { tick, shots } of log.frames) {
    for (const [from, to] of shots ?? []) {
      const a = log.squads[from];
      const b = log.squads[to];
      if (!a || !b) continue;
      if (a.side === b.side) {
        if (a.unit === 'hakim') cues.push({ tick, name: 'heal' });
      } else if (isMeleeUnit(a.unit) || tick >= (outOfAmmoAt[from] ?? Infinity)) {
        cues.push({ tick, name: 'clash' });
      } else if (a.unit === 'sapper') {
        cues.push({ tick, name: 'potThrow' }, { tick: tick + SHOT_FLIGHT, name: 'potSmash' });
      } else {
        const aimed = log.events.some(
          (e) => e.kind === 'aimed' && e.actor === from && Math.abs(tick - e.tick) <= 4,
        );
        const mirrored =
          b.side === 'defender' && tick >= mirrorAt && tick < mirrorAt + BATTLE_KIT.buffs.mirror_shield.ticks;
        cues.push(
          { tick, name: aimed ? 'aimed' : 'arrows' },
          { tick: tick + SHOT_FLIGHT, name: mirrored ? 'mirror' : 'arrowsHit' },
        );
      }
    }
  }
  return cues.sort((p, q) => p.tick - q.tick);
}

/** Walks the cues as the replay plays and drops repeats that come too soon after one another. */
export class BattleSounds {
  private next = 0;
  private readonly last = new Map<SfxName, number>();

  private readonly cues: BattleCue[];

  constructor(cues: readonly BattleCue[]) {
    this.cues = [...cues];
  }

  /** More of a battle still being fought. */
  add(cues: readonly BattleCue[]): void {
    this.cues.push(...cues);
  }

  /** The names in this battle, to load them before they are needed. */
  names(): SfxName[] {
    return [...new Set(this.cues.map((c) => c.name))];
  }

  /** Sounds to start now, at battle time `tick` and real time `ms`. */
  due(tick: number, ms: number): SfxName[] {
    const out: SfxName[] = [];
    for (let c = this.cues[this.next]; c && c.tick <= tick; c = this.cues[++this.next]) {
      if (ms - (this.last.get(c.name) ?? -Infinity) < (GAP_MS[c.name] ?? GAP_OTHERS_MS)) continue;
      this.last.set(c.name, ms);
      out.push(c.name);
    }
    return out;
  }

  restart(): void {
    this.next = 0;
    this.last.clear();
  }
}
