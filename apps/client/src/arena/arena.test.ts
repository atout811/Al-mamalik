import { describe, expect, it } from 'vitest';
import { DUMMY_ARMIES, SAMPLE_FORMATION, simulateBattle, simulateBattleV4, type SimLog } from '@mamalik/shared';
import {
  ABILITY_AR,
  effectLine,
  lossLine,
  MOMENT_MAX,
  narrateRound,
  openingLine,
  pickMoments,
  resultEvidence,
  resultTitle,
  SYNERGY_AR,
  TERRAIN_LINE_GAP,
  terrainLines,
  UNIT_AR,
} from './narration.ts';
import { arenaShareMessage } from './share.ts';
import { buildFrames, figureCount, losses } from './timeline.ts';

const names = { attacker: 'كريم', defender: 'سارة' };
const fight = (dummy: keyof typeof DUMMY_ARMIES, seed: string | number = 1): SimLog => {
  const d = DUMMY_ARMIES[dummy];
  return simulateBattle(SAMPLE_FORMATION, d.side, { terrain: 'plain', fortLevel: d.fortLevel }, seed).log;
};

describe('buildFrames', () => {
  it('ends where the sim summary ends', () => {
    for (const dummy of ['balanced', 'walled', 'horde'] as const) {
      const log = fight(dummy);
      const frames = buildFrames(log);
      expect(frames).toHaveLength(log.rounds.length + 1);
      expect(frames[0]?.strength).toEqual({ attacker: 1, defender: 1 });
      const last = frames.at(-1);
      const left = (side: 'attacker' | 'defender') => losses(log, side).left;
      expect(last?.men).toEqual({ attacker: left('attacker'), defender: left('defender') });
      const loser = log.summary.winner === 'attacker' ? 'defender' : 'attacker';
      if (log.summary.reason === 'wiped') expect(last?.men[loser]).toBe(0);
    }
  });

  it('tracks walls breaking and squads leaving', () => {
    let saw = false;
    for (let seed = 0; seed < 20 && !saw; seed++) {
      const log = fight('fenced', seed);
      const last = buildFrames(log).at(-1);
      if (log.summary.brokenPieces.length) {
        saw = true;
        for (const id of log.summary.brokenPieces) expect(last?.pieces[id]?.broken).toBe(true);
      }
      for (const s of last?.squads ?? []) if (s.state === 'dead' || s.state === 'fled') expect(s.men).toBe(0);
    }
    expect(saw).toBe(true);
  });

  it('draws 3 figures at full size, fewer as the squad shrinks, none when gone', () => {
    expect(figureCount(20, 20)).toBe(3);
    expect(figureCount(13, 20)).toBe(2);
    expect(figureCount(1, 20)).toBe(1);
    expect(figureCount(0, 20)).toBe(0);
  });
});

describe('narration', () => {
  it('does not give either army credit for a tied round', () => {
    const base = fight('balanced');
    const rounds = [[{ t: 'hit', s: 0, to: 1, dmg: 1, kill: 0 }]] as const;
    const log = { ...base, rounds: [...rounds, ...rounds] };
    expect(narrateRound(log, 2, names)).toEqual({ text: 'الجولة متوازنة بين الجيشين', moment: null });
  });

  it('reports terminal reasons and recorded events rather than invented causes', () => {
    const base = fight('balanced');
    const log: SimLog = {
      ...base,
      rounds: [],
      summary: { ...base.summary, reason: 'timeout', brokenPieces: [0, 1] },
    };
    expect(resultEvidence(log)).toBe('الوقت خلص والمدافع صمد • تحطم ٢ حواجز');
    expect(
      resultEvidence({ ...log, summary: { ...log.summary, reason: 'undefended', brokenPieces: [] } }),
    ).toBe('الأرض من غير دفاع');
  });
  it('has a line for every round, in Arabic, with Arabic-Indic digits only', () => {
    const log = fight('balanced', 3);
    for (let r = 1; r <= log.rounds.length; r++) {
      const n = narrateRound(log, r, names);
      expect(n.text).toMatch(/[؀-ۿ]/);
      expect(n.text).not.toMatch(/[0-9]/);
    }
    expect(openingLine('الوادي')).toContain('الوادي');
  });

  it('tells a crit only when it wipes a squad, and stages broken walls and routs', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 40; seed++) {
      const log = fight(seed % 2 ? 'fenced' : 'balanced', seed);
      for (let r = 1; r <= log.rounds.length; r++) {
        const n = narrateRound(log, r, names);
        if (n.moment) seen.add(n.moment);
        if (n.moment === 'crit') {
          expect(n.text.startsWith('ضربة قاضية!')).toBe(true);
          expect(log.rounds[r - 1]?.some((e) => e.t === 'die')).toBe(true);
        }
      }
    }
    expect([...seen]).toEqual(expect.arrayContaining(['broken', 'rout']));
  });

  it('picks at most 2 ribbon moments, 3 rounds apart, walls first', () => {
    let walls = 0;
    for (let seed = 0; seed < 40; seed++) {
      const log = fight(seed % 2 ? 'fenced' : 'walled', seed);
      const m = pickMoments(log);
      expect(m.size).toBeLessThanOrEqual(MOMENT_MAX);
      const rounds = [...m.keys()];
      if (rounds.length === 2)
        expect(Math.abs((rounds[0] ?? 0) - (rounds[1] ?? 0))).toBeGreaterThanOrEqual(3);
      if (log.summary.brokenPieces.length) {
        expect(m.size).toBeGreaterThan(0);
        walls += [...m.values()].filter((t) => t !== 'ضربة قاضية!').length > 0 ? 1 : 0;
      }
    }
    expect(walls).toBeGreaterThan(0);
  });

  it('writes the result card lines', () => {
    const log = fight('balanced');
    expect(resultTitle(log, names)).toMatch(/كريم|سارة/);
    expect(lossLine({ start: 100, lost: 12, fled: 3, left: 85 })).toBe('خسر ١٢ · هرب ٣');
    expect(effectLine({ loot: { food: 40, gold: 5 } }, 'attacker', 'march')).toBe('اتنهب: ٤٠ أكل، ٥ دهب');
    expect(effectLine({ occupied: true }, 'attacker', 'march')).toContain('الإقليم اتاخد');
    expect(effectLine({ burned: 'farmland' }, 'attacker', 'march')).toContain('المزرعة');
    expect(effectLine({}, 'defender', 'march')).toContain('اتصد');
    expect(effectLine({}, 'defender', 'march', 0)).toBe('الهجوم اتصد ومحدش من الجيش المهاجم رجع');
    expect(effectLine({ dummy: 'horde' }, 'attacker', 'training')).toContain('تدريب');
  });
});

describe('clashes stay readable', () => {
  it('never puts two squads in one cell, so a melee squad always stops in front of its foe', () => {
    for (const dummy of ['balanced', 'walled', 'horde', 'fenced', 'archers'] as const)
      for (const seed of [1, 2, 3]) {
        for (const f of buildFrames(fight(dummy, seed))) {
          const cells = f.squads.filter((s) => s.state === 'field').map((s) => `${s.x},${s.y}`);
          expect(new Set(cells).size).toBe(cells.length);
        }
      }
  });
});

describe('terrain narration (sim v3)', () => {
  const onTerrain = (
    terrain: 'river' | 'forest' | 'mountain',
    dummy: keyof typeof DUMMY_ARMIES,
    seed: number,
  ) => {
    const d = DUMMY_ARMIES[dummy];
    return simulateBattle(SAMPLE_FORMATION, d.side, { terrain, fortLevel: d.fortLevel, fordKey: 'r1' }, seed)
      .log;
  };

  it('tells each terrain moment once, never two within 3 rounds, never over a big moment', () => {
    let told = 0;
    for (const terrain of ['river', 'forest', 'mountain'] as const)
      for (const dummy of ['balanced', 'archers', 'horde'] as const)
        for (const seed of [1, 2, 3, 4]) {
          const log = onTerrain(terrain, dummy, seed);
          const lines = terrainLines(log, names);
          const rounds = [...lines.keys()].sort((a, b) => a - b);
          rounds.forEach((r, i) => {
            if (i > 0) expect(r - (rounds[i - 1] ?? 0)).toBeGreaterThanOrEqual(TERRAIN_LINE_GAP);
            expect(narrateRound(log, r, names).moment).toBeNull();
          });
          const kinds = [...lines.values()].map((t) =>
            t.includes('النهر')
              ? 'wade'
              : t.includes('المخاضة')
                ? 'ford'
                : t.includes('الشجر')
                  ? 'cover'
                  : 'high',
          );
          expect(new Set(kinds).size).toBe(kinds.length);
          told += lines.size;
        }
    expect(told).toBeGreaterThan(0);
  });

  it('uses the agreed lines', () => {
    const base = fight('balanced');
    const squads = [
      { id: 0, side: 'attacker', unit: 'swordsman', size: 10, x: 2, y: 2 },
      { id: 1, side: 'defender', unit: 'archer', size: 10, x: 6, y: 2 },
    ] as const;
    const log = {
      ...base,
      squads: [...squads],
      pieces: [],
      rounds: [
        [
          { t: 'move', s: 0, x: 3, y: 2 },
          { t: 'wade', s: 0, x: 3, y: 2, delay: 2 },
          { t: 'hit', s: 1, to: 0, dmg: 5, kill: 1 },
        ],
        [],
        [],
        [{ t: 'ford', s: 0, x: 3, y: 1 }],
        [],
        [],
        [{ t: 'hit', s: 0, to: 1, dmg: 5, kill: 1, cover: true }],
        [],
        [],
        [{ t: 'hit', s: 1, to: 0, dmg: 5, kill: 1, high: true }],
      ],
    } as unknown as SimLog;
    expect([...terrainLines(log, names).values()]).toEqual([
      'سيافة كريم بيعدّوا النهر تحت السهام',
      'جيش كريم عدّى من المخاضة',
      'الشجر حمى رماة سارة',
      'رماة سارة من فوق الجبل',
    ]);
  });

  it('tells nothing on a plain battle', () => {
    expect(terrainLines(fight('balanced'), names).size).toBe(0);
  });

  it('narrates Combat V3 cavalry charge and active ability casts in Arabic with Arabic-Indic digits', () => {
    expect(UNIT_AR.cavalry).toBe('فرسان');
    expect(ABILITY_AR.cleave).toBe('شق الصف');
    expect(SYNERGY_AR.phalanx).toBe('تلاحم');
    const base = fight('balanced');
    const log = {
      ...base,
      sim_version: 6,
      squads: [
        { id: 0, side: 'attacker', unit: 'cavalry', size: 10, x: 2, y: 2 },
        { id: 1, side: 'defender', unit: 'archer', size: 10, x: 5, y: 2 },
        { id: 2, side: 'attacker', unit: 'healer', size: 5, x: 0, y: 2 },
      ],
      rounds: [
        [{ t: 'hit', s: 0, to: 1, dmg: 20, kill: 2, charge: true }],
        [{ t: 'hit', s: 0, to: 1, dmg: 20, kill: 2, charge: true }],
        [{ t: 'cast', s: 2, ability: 'massMend', targets: [0, 2], cohesionGain: 4 }],
      ],
    } as unknown as SimLog;
    const chargeRound = narrateRound(log, 2, names);
    expect(chargeRound.text).toContain('فرسان كريم');
    expect(chargeRound.text).toContain('اندفعوا');
    expect(chargeRound.text).not.toMatch(/[0-9]/);
    const castRound = narrateRound(log, 3, names);
    expect(castRound.moment).toBe('ability');
    expect(castRound.text).toContain('دعاء الجماعة');
    expect(castRound.text).toContain('٢');
    expect(castRound.text).not.toMatch(/[0-9]/);
  });

  it('computes losses and share message identically for SimV4Log', () => {
    const v4 = simulateBattleV4(SAMPLE_FORMATION, DUMMY_ARMIES.balanced.side, { terrain: 'plain' }, 1).log;
    const att = losses(v4, 'attacker');
    const def = losses(v4, 'defender');
    expect(att.start).toBe(SAMPLE_FORMATION.squads.reduce((n, s) => n + s.size, 0));
    expect(att.lost + att.fled + att.left).toBe(att.start);
    expect(def.lost + def.fled + def.left).toBe(def.start);
    const msg = arenaShareMessage(
      {
        attacker: { name: 'كريم', color: 0 },
        defender: { name: 'سارة', color: 1 },
        kind: 'march',
        regionName: 'وادي النخيل',
        winner: v4.summary.winner,
        effect: {},
        log: v4,
      },
      'https://example.com/s/abc',
    );
    expect(msg).toContain('ثانية');
  });
});
