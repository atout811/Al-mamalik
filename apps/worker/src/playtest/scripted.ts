import { MS_PER_HOUR } from '@mamalik/shared';
import { client } from './http.ts';

/**
 * Scripted playtest bots. Schema v2 (step 1) removed the v1 game routes, so the bots only check in and
 * idle; their v1 play logic is at commit bbc3931. Step 11 teaches them the v2 loop.
 */
export interface Persona {
  id: 'builder' | 'raider' | 'turtle' | 'twice-a-day';
  /** Hours between visits, or fixed UTC hours of day when `visitHoursUtc` is set. */
  everyHours: number;
  visitHoursUtc?: readonly number[];
}

export const PERSONAS: Readonly<Record<Persona['id'], Persona>> = {
  builder: { id: 'builder', everyHours: 4 },
  raider: { id: 'raider', everyHours: 3 },
  turtle: { id: 'turtle', everyHours: 6 },
  'twice-a-day': { id: 'twice-a-day', everyHours: 12, visitHoursUtc: [6, 18] },
};

export interface BotNote {
  at: number;
  text: string;
}

/** One scripted player. `visit` makes one pass of actions and returns the game time of the next one. */
export class ScriptedBot {
  readonly notes: BotNote[] = [];
  readonly points: { at: number; points: number }[] = [];
  nextVisit = 0;
  private readonly api;

  constructor(
    readonly name: string,
    readonly persona: Persona,
  ) {
    this.api = client(name, true);
  }

  async visit(now: number): Promise<number> {
    const me = await this.api<{ kingdoms: { id: string }[] }>('/me');
    if (!me.kingdoms[0]) throw new Error(`${this.name} has no kingdom`);
    this.notes.push({ at: now, text: 'checked in (v2 loop not built yet)' });
    return this.next(now);
  }

  private next(now: number): number {
    const p = this.persona;
    if (!p.visitHoursUtc) return now + p.everyHours * MS_PER_HOUR;
    const dayStart = Math.floor(now / (24 * MS_PER_HOUR)) * 24 * MS_PER_HOUR;
    for (const day of [0, 1])
      for (const h of p.visitHoursUtc) {
        const at = dayStart + day * 24 * MS_PER_HOUR + h * MS_PER_HOUR;
        if (at > now) return at;
      }
    return now + p.everyHours * MS_PER_HOUR;
  }
}
