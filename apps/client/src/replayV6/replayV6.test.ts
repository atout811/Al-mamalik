import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  autoFormationRanks,
  effectLinesV6,
  inboxText,
  isCombatHexLog,
  isCombatRanksLog,
  objectiveLinesV6,
  publicEffect,
  simulateCombatRanks,
  toCombatRanksSide,
  todayObjectivesV6,
  type BattleReplayView,
  type CombatHexLog,
  type InboxItemView,
  type ScoreV6View,
} from '@mamalik/shared';
import { seasonInfoSheet } from '../season/seasonInfo.ts';
import { resultCardV6, shareMessageV6 } from './resultV6.ts';
import { breakdownLine, objectiveRows, type ObjectiveRow } from './scoreViewV6.ts';

/** A real battle of the old Hex system, kept so its stored replays stay readable. */
const log = JSON.parse(
  readFileSync(new URL('../../../../packages/shared/src/battle/hex/oldBattle.json', import.meta.url), 'utf8'),
) as CombatHexLog;
const view = (
  effect: BattleReplayView['effect'],
  over: Partial<BattleReplayView> = {},
): BattleReplayView => ({
  id: 'b1',
  kind: 'march',
  regionName: 'مرج التين',
  attacker: { name: 'كريم', color: 0 },
  defender: { name: 'سارة', color: 1 },
  winner: log.summary.winner,
  goal: 'occupy',
  effect,
  foughtAt: 0,
  log,
  ...over,
});

describe('Hex replay card and effects', () => {
  it('recognizes Hex (read-only) and Ranks (13 and 14) logs and builds whyLines for Ranks', () => {
    expect(isCombatHexLog(log)).toBe(true);
    expect(isCombatRanksLog(log)).toBe(false);
    expect(isCombatHexLog({ sim_version: 10, frames: [] })).toBe(false);

    const ranksOut = simulateCombatRanks({
      attacker: toCombatRanksSide(
        autoFormationRanks({ shieldbearer: 30, cavalry: 30, archer: 20 }, 'plain', 'flank'),
        {},
      ),
      defender: toCombatRanksSide(
        autoFormationRanks({ shieldbearer: 30, halberdier: 25, archer: 25 }, 'plain', 'balanced'),
        {},
      ),
      terrain: 'plain',
      seed: 'ranks-replay-test',
    });
    expect(isCombatRanksLog(ranksOut.log)).toBe(true);
    expect(isCombatRanksLog({ ...ranksOut.log, sim_version: 13 })).toBe(true); // battles stored before 2026-12-23
    expect(isCombatHexLog(ranksOut.log)).toBe(false);
    const ranksCard = resultCardV6(
      view({}, { log: ranksOut.log, winner: ranksOut.result.winner }),
      ranksOut.log,
      'attacker',
    );
    expect(ranksCard.whyLines.length).toBeGreaterThan(0);
    expect(ranksCard.mine.routedSurvivors).toBeTypeOf('number');
  });

  const ev = (effect: BattleReplayView['effect'], role: 'attacker' | 'defender' = 'attacker') =>
    effectLinesV6({ role, winner: 'attacker', goal: 'occupy', effect });

  it('builds effect lines for occupied, core, shielded and training', () => {
    expect(ev({ occupied: true })).toContain('الإقليم اتاخد');
    expect(ev({ occupied: true }, 'defender')).toContain('الإقليم راح منك');
    expect(ev({ core: true, loot: { food: 40 } })).toContain('قلب المملكة: غنيمة بس، الأرض مكانها');
    const shielded = ev({ core: true, lootShielded: true });
    expect(shielded).toContain('الغنيمة محمية: مفيش غنيمة');
    expect(shielded.some((l) => l.startsWith('غنيمة'))).toBe(false);
    expect(ev({ loot: { gold: 30 } }, 'defender')).toContain('اتسرق: ٣٠ دهب');
    expect(
      effectLinesV6({ role: 'attacker', winner: 'attacker', goal: null, effect: {}, kind: 'training' }),
    ).toEqual(['تدريب: مفيش خسارة ولا غنيمة']);
  });

  it('objectives from the ledger', () => {
    expect(
      objectiveLinesV6([
        { kind: 'ranked_win', points: 15 },
        { kind: 'repel', points: 10 },
      ]),
    ).toEqual(['١٥ نقطة · كسبت على حد أعلى منك', '١٠ نقطة · صديت هجوم']);
    expect(objectiveLinesV6(undefined)).toEqual([]);
  });

  it('builds the card: headline by viewer, losses by type, survivors, terrain chip', () => {
    const w = log.summary.winner;
    const mineWon = resultCardV6(view({}), log, w);
    expect(mineWon.headline).toBe('كسبت المعركة');
    expect(mineWon.tone).toBe('good');
    const other = resultCardV6(view({}), log, w === 'attacker' ? 'defender' : 'attacker');
    expect(other.headline).toBe('خسرت المعركة');
    expect(other.tone).toBe('bad');
    const pub = resultCardV6(view({}), log, null);
    expect(pub.tone).toBe('neutral');
    expect(pub.headline).toMatch(/كسب$/);
    expect(mineWon.terrainName).toBe('غابة');
    expect(mineWon.arrows).toHaveLength(2);
    const side = log.summary[w];
    expect(mineWon.mine.survivors).toBe(side.remaining);
    expect(mineWon.mine.rows.reduce((n, r) => n + r.lost, 0)).toBe(side.lost);
    expect(mineWon.mine.rows.every((r) => r.nameAr.length > 0)).toBe(true);
  });

  it('share line names the winner and the place', () => {
    expect(shareMessageV6(view({ occupied: true }), log, 'https://x/y')).toContain('https://x/y');
  });
});

describe('public effect and inbox text', () => {
  it('keeps the V6 flags and drops junk', () => {
    expect(
      publicEffect({ core: true, lootShielded: true, retreated: 3.9, lostInRetreat: 0, seed: 'x' }),
    ).toEqual({
      core: true,
      lootShielded: true,
      retreated: 3,
    });
  });
  const card = (data: Partial<Extract<InboxItemView, { kind: 'battle' }>['data']>): InboxItemView => ({
    id: 'i',
    kind: 'battle',
    createdAt: 0,
    data: {
      battleId: 'b',
      regionName: 'مرج التين',
      role: 'attacker',
      opponentName: 'سارة',
      won: true,
      regionChange: null,
      ...data,
    },
  });
  it('walkover: no battle, says it was taken without a fight', () => {
    const t = inboxText(card({ battleId: null, regionChange: 'gained' }));
    expect(t.detail).toBe('اتاخدت من غير معركة');
  });
  it('says why a raid took less than it could, to the two sides only', () => {
    const loot = { food: 100 };
    expect(inboxText(card({ loot, lootHalf: 'away' })).detail).toContain('نص الغنيمة بس: صاحبها غايب');
    expect(inboxText(card({ loot, lootHalf: 'empty', role: 'defender', won: false })).detail).toContain(
      'خدوا النص بس عشان الأرض كانت فاضية',
    );
    // Nothing was left to take: the limit alone explains it.
    const none = inboxText(card({ lootHalf: 'away', lootMax: true })).detail;
    expect(none).toContain('الحد الأقصى: ٣٠٠٠ كل ٢٤ ساعة');
    expect(none).not.toContain('نص الغنيمة');
    const effect = publicEffect({ loot, lootHalf: 'away', lootMax: true });
    expect(effect).toEqual({ loot, lootHalf: 'away', lootMax: true });
    const lines = (role: 'attacker' | null) =>
      effectLinesV6({ role, winner: 'attacker', goal: 'raid', effect }).join(' ');
    expect(lines('attacker')).toContain('صاحبها غايب من يوم');
    expect(lines(null)).not.toContain('غايب');
  });
  it('core, shielded and retreat fields', () => {
    expect(inboxText(card({ core: true, lootShielded: true })).detail).toBe(
      'قلب المملكة: غنيمة بس · الغنيمة محمية، مفيش غنيمة',
    );
    const d = inboxText(
      card({ role: 'defender', won: false, regionChange: 'lost', retreated: 4, lostInRetreat: 2 }),
    ).detail;
    expect(d).toContain('٤ انسحبوا لأرضك');
    expect(d).toContain('ضاع ٢ في الانسحاب');
  });
});

describe('V6 score display', () => {
  const score: ScoreV6View = {
    points: 155,
    regions: 9,
    land: 30,
    capital: 100,
    ledger: 25,
    today: todayObjectivesV6([{ slot: 'repel', points: 10 }]),
    board: [
      { rank: 1, name: 'سارة', points: 190, mine: false },
      { rank: 2, name: 'كريم', points: 155, mine: true },
    ],
  };
  it("today's objectives: four slots, done only where the ledger has a row", () => {
    expect(score.today.map((o) => [o.slot, o.done])).toEqual([
      ['ranked_win', false],
      ['key_hold', false],
      ['repel', true],
      ['treaty', false],
    ]);
    expect(todayObjectivesV6([{ slot: 'treaty', points: 10 }]).find((o) => o.slot === 'treaty')).toEqual({
      slot: 'treaty',
      done: true,
      points: 10,
    });
    expect(todayObjectivesV6([]).map((o) => o.points)).toEqual([15, 10, 10, 5]);
  });
  it('rows, breakdown and summary text', () => {
    const rows = objectiveRows(score);
    expect(rows.map((r) => r.done)).toEqual([false, false, true, false]);
    expect((rows[2] as ObjectiveRow).points).toBe('١٠');
    expect((rows[3] as ObjectiveRow).points).toBe('٥ أو ١٠');
    expect(breakdownLine(score)).toBe('أرض ٣٠ + العاصمة ١٠٠ + أهداف ٢٥');
  });
  it('the season sheet shows the V6 blocks in V6 and the plain rank row otherwise', () => {
    const base = {
      roomName: 'غرفة',
      day: 3,
      totalDays: 21,
      rank: { rank: 2, points: 155, total: 2 },
      onClose: () => undefined,
    };
    const v6 = seasonInfoSheet({ ...base, scoreV6: score });
    const titles = (m: ReturnType<typeof seasonInfoSheet>) =>
      m.blocks.map((b) => ('title' in b ? b.title : 'text' in b ? b.text : '')).join('|');
    expect(titles(v6)).toContain('أهداف النهارده');
    expect(titles(v6)).toContain('✓ صدّ هجوم على أرضك');
    // Two-line labels need the taller frame; the breakdown sits under the points row, not inside it.
    const rowH = (label: string) => {
      const row = v6.blocks.find((b) => b.k === 'row' && b.title.includes(label));
      return row?.k === 'row' ? row.h : undefined;
    };
    expect(rowH('اكسب على حد')).toBe(80);
    expect(rowH('صدّ هجوم')).toBe(56);
    expect(titles(v6)).toContain(breakdownLine(score));
    const old = seasonInfoSheet(base);
    expect(titles(old)).not.toContain('أهداف النهارده');
    expect(titles(old)).toContain('المركز');
  });
});
