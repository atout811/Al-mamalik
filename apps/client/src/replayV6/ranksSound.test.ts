import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  autoFormationRanks,
  BATTLE_SIM_RANKS,
  simulateCombatRanks,
  toCombatRanksSide,
  type CountsV6,
} from '@mamalik/shared';
import { SFX } from '../ui/tsAssets.ts';
import { buildCasualtyTimeline, SHOT_FLIGHT } from './ranksLayout.ts';
import { battleCues, BattleSounds } from './ranksSound.ts';

const ARMY: CountsV6 = {
  shieldbearer: 25,
  swordsman: 15,
  halberdier: 15,
  cavalry: 15,
  archer: 15,
  sapper: 8,
  hakim: 7,
};

function battle(seed: string) {
  const { log } = simulateCombatRanks(
    {
      seed,
      terrain: 'plain',
      attacker: toCombatRanksSide(autoFormationRanks(ARMY, 'plain', 'flank'), {}),
      defender: toCombatRanksSide(autoFormationRanks(ARMY, 'plain', 'balanced'), {}),
    },
    BATTLE_SIM_RANKS,
    undefined,
    {
      attackerBuff: 'victory_call',
      defenderBuff: 'mirror_shield',
      trap: { id: 'fire_trench', x: 200, y: 285 },
    },
  );
  return { log, cues: battleCues(log, buildCasualtyTimeline(log).outOfAmmoAt) };
}

describe('battle sounds', () => {
  it('has a file for every sound', () => {
    for (const name of SFX)
      expect(existsSync(new URL(`../../public/assets/sfx/${name}.ogg`, import.meta.url)), name).toBe(true);
  });

  it('gives charges, volleys and landings their own sound, in order', () => {
    const { log, cues } = battle('sound-1');
    expect(cues.map((c) => c.tick)).toEqual(cues.map((c) => c.tick).sort((a, b) => a - b));
    expect(cues.filter((c) => c.name === 'charge')).toHaveLength(
      log.events.filter((e) => e.kind === 'charge').length,
    );
    const shot = cues.find((c) => c.name === 'arrows');
    expect(shot).toBeDefined();
    expect(cues.some((c) => c.name !== 'arrows' && c.tick === (shot?.tick ?? 0) + SHOT_FLIGHT)).toBe(true);
  });

  it('drops a repeat that comes too soon and starts over on a replay', () => {
    const sounds = new BattleSounds([
      { tick: 1, name: 'clash' },
      { tick: 1, name: 'burst' },
      { tick: 2, name: 'clash' },
      { tick: 9, name: 'clash' },
    ]);
    expect(sounds.due(1, 100)).toEqual(['clash', 'burst']);
    expect(sounds.due(2, 200)).toEqual([]);
    expect(sounds.due(9, 900)).toEqual(['clash']);
    sounds.restart();
    expect(sounds.due(1, 910)).toEqual(['clash', 'burst']);
  });
});
