import { describe, expect, it } from 'vitest';
import {
  DUMMY_ARMIES,
  SAMPLE_FORMATION,
  simulateBattle,
  type SimEvent,
  type SimLog,
  type SimLogSquad,
  type SimUnit,
} from '@mamalik/shared';
import { dressArena, logSeed } from './dressing.ts';
import { analyzeBattle, turningPoint, whyBullets, whyTitle } from './insight.ts';
import {
  comebackRound,
  detectMoments,
  isHeavyHit,
  KEY_MOMENT_GAP,
  KEY_MOMENT_MAX,
  MOMENT_WEIGHT,
  pickKeyMoments,
  roundPace,
} from './moments.ts';
import { momentBanner, momentLine } from './narration.ts';

const names = { attacker: 'كريم', defender: 'سارة' };
const fight = (
  dummy: keyof typeof DUMMY_ARMIES,
  seed: string | number = 1,
  terrain = 'plain' as const,
): SimLog => {
  const d = DUMMY_ARMIES[dummy];
  return simulateBattle(SAMPLE_FORMATION, d.side, { terrain, fortLevel: d.fortLevel }, seed).log;
};

/** A hand-made log: squads (id = index) and rounds; the summary only needs the winner. */
function makeLog(
  squads: [SimLogSquad['side'], SimUnit, number][],
  rounds: SimEvent[][],
  winner: 'attacker' | 'defender',
  pieces: SimLog['pieces'] = [],
): SimLog {
  const counts = () => ({ levy: 0, swordsman: 0, spearman: 0, archer: 0, healer: 0 });
  return {
    sim_version: 3,
    board: { cols: 3, rows: 5, gap: 2 },
    terrain: 'plain',
    features: [],
    squads: squads.map(([side, unit, size], id) => ({
      id,
      side,
      unit,
      size,
      x: side === 'attacker' ? 2 : 5,
      y: id % 5,
    })),
    pieces,
    rounds,
    summary: {
      winner,
      reason: 'wiped',
      rounds: rounds.length,
      attacker: { start: counts(), remaining: counts(), fled: counts(), lost: counts() },
      defender: { start: counts(), remaining: counts(), fled: counts(), lost: counts() },
      brokenPieces: [],
    },
  };
}

const hit = (
  s: number,
  to: number,
  dmg: number,
  kill: number,
  extra: Partial<Extract<SimEvent, { t: 'hit' }>> = {},
) => ({ t: 'hit', s, to, dmg, kill, ...extra }) as SimEvent;

describe('key moments', () => {
  it('finds first blood, a counter kill, a healer down, a rout cascade and the last squad', () => {
    const log = makeLog(
      [
        ['attacker', 'spearman', 10], // 0
        ['attacker', 'archer', 10], // 1
        ['defender', 'swordsman', 10], // 2
        ['defender', 'healer', 5], // 3
        ['defender', 'levy', 10], // 4
        ['defender', 'levy', 10], // 5
      ],
      [
        [{ t: 'move', s: 0, x: 3, y: 0 }],
        [hit(0, 2, 240, 10, { counter: true }), { t: 'die', s: 2 }],
        [hit(1, 3, 70, 5), { t: 'die', s: 3 }],
        [{ t: 'rout', s: 4, men: 2 }],
        [{ t: 'rout', s: 5, men: 2 }],
      ],
      'attacker',
    );
    const kinds = detectMoments(log).map((m) => `${m.round}:${m.kind}`);
    expect(kinds).toContain('2:firstBlood');
    expect(kinds).toContain('2:counterKill');
    expect(kinds).toContain('3:healerDown');
    expect(kinds).toContain('5:routCascade');
    // The defender is down to its last squad after round 4.
    expect(kinds).toContain('4:lastStand');
    expect(kinds).not.toContain('2:critKill');
  });

  it('marks a broken wall as a breach on the breaker', () => {
    const log = makeLog(
      [
        ['attacker', 'swordsman', 10],
        ['defender', 'spearman', 10],
      ],
      [[{ t: 'wall', s: 0, piece: 0, dmg: 250, broken: true }]],
      'attacker',
      [{ id: 0, kind: 'wall', x: 5, y: 0, hp: 250 }],
    );
    const [m] = detectMoments(log);
    expect(m).toMatchObject({ round: 1, kind: 'breach', squad: 0, side: 'attacker', piece: 0 });
    expect(m && momentBanner(log, m)).toBe('السور وقع!');
    expect(m && momentLine(log, m, names)).toContain('فتحوا الطريق');
  });

  it('sees a comeback only when the winner was clearly behind', () => {
    const log = makeLog(
      [
        ['attacker', 'levy', 10],
        ['attacker', 'levy', 10],
        ['defender', 'levy', 10],
        ['defender', 'levy', 10],
      ],
      [
        [hit(2, 0, 150, 10), { t: 'die', s: 0 }],
        [hit(1, 2, 150, 10), { t: 'die', s: 2 }],
        [hit(1, 3, 150, 10), { t: 'die', s: 3 }],
      ],
      'attacker',
    );
    expect(comebackRound(log)).toEqual({ round: 3, side: 'attacker' });
    const flipped = { ...log, summary: { ...log.summary, winner: 'defender' as const } };
    expect(comebackRound(flipped)).toBeNull();
  });

  it('stages at most KEY_MOMENT_MAX, never two too close, heaviest first', () => {
    for (const dummy of ['balanced', 'fenced', 'walled', 'horde'] as const)
      for (let seed = 0; seed < 8; seed++) {
        const picked = pickKeyMoments(detectMoments(fight(dummy, seed)));
        expect(picked.size).toBeLessThanOrEqual(KEY_MOMENT_MAX);
        const rounds = [...picked.keys()];
        rounds.forEach(
          (r, i) => i > 0 && expect(r - (rounds[i - 1] ?? 0)).toBeGreaterThanOrEqual(KEY_MOMENT_GAP),
        );
        for (const m of picked.values()) {
          expect(momentBanner(fight(dummy, seed), m).length).toBeGreaterThan(0);
          expect(momentLine(fight(dummy, seed), m, names).length).toBeGreaterThan(0);
        }
      }
    const sorted = pickKeyMoments([
      { round: 1, kind: 'firstBlood', squad: 0, side: 'attacker' },
      { round: 2, kind: 'breach', squad: 0, side: 'attacker' },
    ]);
    expect([...sorted.values()].map((m) => m.kind)).toEqual(['breach']);
  });

  it('paces rounds: movement fast-forwards, falls and breaks dwell', () => {
    expect(roundPace([{ t: 'move', s: 0, x: 1, y: 0 }])).toBe('fast');
    expect(roundPace([])).toBe('fast');
    expect(roundPace([hit(0, 1, 10, 0)])).toBe('normal');
    expect(roundPace([{ t: 'heal', s: 0, to: 1, hp: 3, back: 0 }])).toBe('normal');
    expect(roundPace([hit(0, 1, 10, 1), { t: 'die', s: 1 }])).toBe('dwell');
    expect(roundPace([{ t: 'wall', s: 0, piece: 0, dmg: 80, broken: true }])).toBe('dwell');
    expect(isHeavyHit(hit(0, 1, 10, 1, { crit: true }) as Extract<SimEvent, { t: 'hit' }>)).toBe(true);
    expect(isHeavyHit(hit(0, 1, 60, 5) as Extract<SimEvent, { t: 'hit' }>)).toBe(true);
    expect(isHeavyHit(hit(0, 1, 10, 1) as Extract<SimEvent, { t: 'hit' }>)).toBe(false);
  });
});

describe('why card', () => {
  it('names the top damage dealers and the counter that decided it', () => {
    const log = makeLog(
      [
        ['attacker', 'spearman', 20],
        ['defender', 'swordsman', 20],
        ['defender', 'levy', 10],
      ],
      [
        [hit(0, 1, 300, 12, { counter: true }), hit(2, 0, 20, 1)],
        [hit(0, 1, 200, 8, { counter: true }), { t: 'die', s: 1 }, hit(2, 0, 20, 1)],
      ],
      'attacker',
    );
    const i = analyzeBattle(log, 'attacker');
    expect(i.won).toBe(true);
    expect(i.top.attacker).toMatchObject({ unit: 'spearman', dmg: 500, kills: 20 });
    expect(i.top.defender).toMatchObject({ unit: 'levy', dmg: 40 });
    expect(i.counter).toEqual({ attacker: 500, defender: 0 });
    expect(i.counterPair.attacker).toEqual({ from: 'spearman', to: 'swordsman', dmg: 500 });
    expect(whyTitle(i, names)).toBe('ليه كسبت؟');
    const bullets = whyBullets(i, names);
    expect(bullets.length).toBeLessThanOrEqual(3);
    expect(bullets[0]).toContain('رماحة بتوعك كسروا سيافة بتوعهم');
    expect(bullets.join(' ')).toContain('أقوى ضرب');
    // The loser and a spectator read it from their side.
    expect(whyTitle(analyzeBattle(log, 'defender'), names)).toBe('ليه خسرت؟');
    const spectator = analyzeBattle(log, null);
    expect(whyTitle(spectator, names)).toBe('ليه كريم كسب؟');
    expect(whyBullets(spectator, names).join(' ')).not.toContain('بتوعك');
  });

  it('tells a fort that held, and a breach', () => {
    const held = makeLog(
      [
        ['attacker', 'levy', 20],
        ['defender', 'spearman', 10],
      ],
      [[hit(0, 1, 20, 0, { piece: 0, pieceDmg: 60 }), hit(1, 0, 70, 4)]],
      'defender',
      [{ id: 0, kind: 'wall', x: 5, y: 1, hp: 250 }],
    );
    const a = analyzeBattle(held, 'defender');
    expect(a.soaked).toBe(60);
    expect(whyBullets(a, names).join(' ')).toContain('الحصن شال ٦٠ ضرر عن جنودك');
    const broke = makeLog(
      [
        ['attacker', 'swordsman', 20],
        ['defender', 'spearman', 10],
      ],
      [[], [], [{ t: 'wall', s: 0, piece: 0, dmg: 80, broken: true }]],
      'attacker',
      [{ id: 0, kind: 'fence', x: 5, y: 1, hp: 80 }],
    );
    expect(whyBullets(analyzeBattle(broke, 'attacker'), names).join(' ')).toContain(
      'كسرت السياج في الجولة ٣',
    );
  });

  it('highlights cohesion collapse and early key-unit losses in whyBullets', () => {
    const broken = makeLog(
      [
        ['attacker', 'swordsman', 20],
        ['defender', 'spearman', 15],
      ],
      [[], [{ t: 'break', side: 'defender' }]],
      'attacker',
    );
    const breakInsight = analyzeBattle(broken, 'attacker');
    expect(breakInsight.breakEvent).toEqual({ side: 'defender', round: 2 });
    expect(whyBullets(breakInsight, names).join(' ')).toContain('تماسك صفوف سارة انهار في الجولة ٢');

    const early = makeLog(
      [
        ['attacker', 'catapult', 4],
        ['defender', 'swordsman', 12],
      ],
      [[], [], [{ t: 'die', s: 0 }]],
      'defender',
    );
    const earlyInsight = analyzeBattle(early, 'attacker');
    expect(earlyInsight.earlyLoss).toEqual({ side: 'attacker', unit: 'catapult', round: 3 });
    expect(whyBullets(earlyInsight, names).join(' ')).toContain('مجانيق بتوعك وقعوا بدري في الجولة ٣');
  });

  it('finds the turning point and keeps a strip per round', () => {
    expect(turningPoint([-0.2, -0.3, 0.1, 0.4])).toEqual({ round: 3, swing: expect.closeTo(0.4, 5) });
    expect(turningPoint([0.1, 0.3, 0.32])).toEqual({ round: 2, swing: expect.closeTo(0.2, 5) });
    expect(turningPoint([0.01, 0.02])).toBeNull();
    for (const dummy of ['balanced', 'walled'] as const) {
      const log = fight(dummy, 3);
      const i = analyzeBattle(log, 'attacker');
      expect(i.strip).toHaveLength(log.rounds.length);
      expect(i.strip.at(-1) ?? 0).toBeGreaterThanOrEqual(-1);
      const b = whyBullets(i, names);
      expect(b.length).toBeGreaterThan(0);
      expect(b.length).toBeLessThanOrEqual(3);
    }
  });
});

describe('arena dressing', () => {
  it('is the same for the same battle and follows the map terrain', () => {
    const log = fight('balanced', 5);
    const a = dressArena('gold_mine', log.terrain, logSeed(log), 390);
    const b = dressArena('gold_mine', log.terrain, logSeed(fight('balanced', 5)), 390);
    expect(a).toEqual(b);
    expect(a.props.some((p) => p.kind === 'goldstone')).toBe(true);
    expect(dressArena('pasture', 'plain', 1, 390).props.some((p) => p.kind === 'sheep')).toBe(true);
    expect(dressArena('ruins', 'plain', 1, 390).props.some((p) => p.kind === 'rubble')).toBe(true);
    const citadel = dressArena('great_citadel', 'plain', 1, 390).props;
    expect(citadel.filter((p) => p.kind === 'castle')).toHaveLength(1);
    // Unknown map terrain: from the sim terrain.
    expect(dressArena(null, 'forest', 1, 390).terrain).toBe('forest');
    for (const p of a.props) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(1);
    }
  });
});

describe('Combat V3 moments & factual whyBullets', () => {
  it('detects abilityTurn moments with weight 3.2 and narrates them in Arabic', () => {
    expect(MOMENT_WEIGHT.abilityTurn).toBe(3.2);
    const log = makeLog(
      [
        ['attacker', 'swordsman', 15],
        ['defender', 'spearman', 15],
      ],
      [[{ t: 'cast', s: 0, ability: 'cleave', targets: [1] }]],
      'attacker',
    );
    const moments = detectMoments(log);
    expect(moments.some((m) => m.kind === 'abilityTurn' && m.round === 1 && m.squad === 0)).toBe(true);
    const picked = pickKeyMoments(moments).get(1);
    expect(picked?.kind).toBe('abilityTurn');
    expect(picked && momentBanner(log, picked)).toBe('شق الصف!');
    expect(picked && momentLine(log, picked, names)).toContain('شق الصف');
  });

  it('tracks wet hits independently of soaked/breaches and keeps all v6 bullets purely factual', () => {
    const wetAndSoaked = makeLog(
      [
        ['attacker', 'swordsman', 20],
        ['defender', 'spearman', 20],
      ],
      [
        [
          hit(0, 1, 20, 1, { wet: true, piece: 0, pieceDmg: 40 }),
          hit(0, 1, 20, 1, { wet: true, piece: 0, pieceDmg: 40 }),
          hit(0, 1, 20, 1, { wet: true, piece: 0, pieceDmg: 40 }),
          hit(0, 1, 20, 1, { wet: true }),
          hit(0, 1, 20, 1, { wet: true }),
          hit(0, 1, 20, 1, { wet: true }),
          hit(0, 1, 20, 1, { wet: true }),
          hit(0, 1, 20, 1, { wet: true }),
        ],
      ],
      'defender',
      [{ id: 0, kind: 'wall', x: 5, y: 0, hp: 250 }],
    );
    const wetInsight = analyzeBattle(wetAndSoaked, 'attacker');
    expect(wetInsight.wet).toBe(8);
    expect(wetInsight.soaked).toBe(120);
    const wetBullets = whyBullets(wetInsight, names, 5);
    expect(wetBullets.some((b) => b.includes('النهر ضعّف ضرب'))).toBe(true);

    const v6Log: SimLog = {
      ...makeLog(
        [
          ['attacker', 'archer', 12],
          ['attacker', 'healer', 10],
          ['attacker', 'cavalry', 10],
          ['defender', 'swordsman', 20],
        ],
        [
          [
            { t: 'synergy', side: 'attacker', synergy: 'healerSanctuary', squads: [0, 2] },
            { t: 'cast', s: 1, ability: 'massMend', targets: [0, 2], cohesionGain: 4 },
            { t: 'heal', s: 1, to: 0, hp: 28, back: 4 },
            hit(2, 3, 65, 3, { charge: true }),
          ],
          [
            { t: 'synergy', side: 'attacker', synergy: 'healerSanctuary', squads: [0, 2] },
            hit(3, 0, 170, 12),
            { t: 'die', s: 0 },
          ],
        ],
        'attacker',
      ),
      sim_version: 6,
    };
    const v6Insight = analyzeBattle(v6Log, 'attacker');
    expect(v6Insight.unguardedBacklineLoss).toEqual({ side: 'attacker', unit: 'archer', round: 2 });
    expect(v6Insight.healedBack.attacker).toBe(4);
    expect(v6Insight.casts.attacker.massMend).toBe(1);
    expect(v6Insight.synergies.attacker.healerSanctuary).toBe(2);
    expect(v6Insight.chargeHits.attacker).toBe(1);

    const allBullets = whyBullets(v6Insight, names, 6);
    expect(allBullets.some((b) => b.includes('من غير صف قدامهم'))).toBe(true);
    expect(allBullets.some((b) => b.includes('حكما بتوعك رجّعوا'))).toBe(true);
    expect(allBullets.some((b) => b.includes('حرم الحكيم'))).toBe(true);
    expect(allBullets.some((b) => b.includes('هجمة اندفاع'))).toBe(true);
    const prescriptive = /حاول|ابني|لازم|محتاج|احمي|الأحسن/;
    for (const b of allBullets) {
      expect(b).not.toMatch(prescriptive);
      expect(b).not.toMatch(/[0-9]/);
    }
  });
});
