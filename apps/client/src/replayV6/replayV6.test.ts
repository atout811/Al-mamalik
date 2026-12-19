import { describe, expect, it } from 'vitest';
import {
  autoFormationV6,
  effectLinesV6,
  inboxText,
  isCombatV6Log,
  objectiveLinesV6,
  publicEffect,
  simulateCombatV6,
  todayObjectivesV6,
  toCombatV6Side,
  type BattleReplayView,
  type CombatV6Log,
  type InboxItemView,
  type ScoreV6View,
} from '@mamalik/shared';
import { seasonInfoSheet } from '../season/seasonInfo.ts';
import {
  TELEPORT_STEP,
  actionsAt,
  advance,
  buildTrack,
  frameIndexAt,
  logDuration,
  momentsAt,
  MAX_STEP_MS,
  REMAINS_MS,
  sampleAt,
  walkBob,
} from './logPlayback.ts';
import { resultCardV6, shareMessageV6 } from './resultV6.ts';
import { breakdownLine, objectiveRows, scoreSummary } from './scoreViewV6.ts';

const f = autoFormationV6({ shieldbearer: 2, swordsman: 2, halberdier: 2, cavalry: 2, archer: 2, sapper: 1, hakim: 1 });
const fought = simulateCombatV6({
  attacker: toCombatV6Side(f, {}, 'attacker'),
  defender: toCombatV6Side(f, {}, 'defender'),
  terrain: 'forest',
  seed: 'replay-test',
});
const log: CombatV6Log = fought.log;
const view = (effect: BattleReplayView['effect'], over: Partial<BattleReplayView> = {}): BattleReplayView => ({
  id: 'b1',
  kind: 'march',
  regionName: 'مرج التين',
  attacker: { name: 'كريم', color: 0 },
  defender: { name: 'سارة', color: 1 },
  winner: log.summary.winner,
  goal: 'occupy',
  effect,
  foughtAt: 0,
  log: log as unknown as BattleReplayView['log'],
  ...over,
});

describe('log interpolation', () => {
  const track = buildTrack(log);
  it('hits the frame values exactly and lies between frames halfway', () => {
    const [t0, a] = log.frames[2]!;
    const [t1, b] = log.frames[3]!;
    const at0 = sampleAt(log, track, t0);
    expect(at0[0]!.x).toBeCloseTo(a[0]![0], 5);
    const mid = sampleAt(log, track, (t0 + t1) / 2);
    const u = a.findIndex((r, i) => (r[4] & 1) !== 0 && (b[i]![4] & 1) !== 0 && r[0] !== b[i]![0]);
    expect(u).toBeGreaterThanOrEqual(0);
    // The path is a smooth curve through the frames: halfway is near the straight midpoint, not on it.
    const lo = Math.min(a[u]![0], b[u]![0]);
    const hi = Math.max(a[u]![0], b[u]![0]);
    expect(mid[u]!.x).toBeGreaterThan(lo - (hi - lo) * 0.25);
    expect(mid[u]!.x).toBeLessThan(hi + (hi - lo) * 0.25);
    expect(mid[u]!.hp).toBeCloseTo((a[u]![2] + b[u]![2]) / 2, 5);
  });
  it('clamps before the start and after the end', () => {
    expect(sampleAt(log, track, -500)[0]!.x).toBe(log.frames[0]![1][0]![0]);
    const end = logDuration(log);
    expect(sampleAt(log, track, end + 9999)[0]!.x).toBe(log.frames.at(-1)![1][0]![0]);
    expect(frameIndexAt(log, end + 1)).toBe(log.frames.length - 1);
    expect(frameIndexAt(log, 0)).toBe(0);
  });
  it('travel never decreases and a standing unit does not bob', () => {
    for (let i = 1; i < track.travel.length; i += 1)
      track.travel[i]!.forEach((d, u) => expect(d).toBeGreaterThanOrEqual(track.travel[i - 1]![u]! - 1e-9));
    expect(walkBob(10, false)).toBe(0);
    expect(walkBob(10, true)).toBeGreaterThanOrEqual(0);
  });
  it('advances by wall time x speed, capped per step, and stops at the end', () => {
    expect(advance(0, 16, 2, 1000)).toBe(32);
    expect(advance(0, 5000, 1, 1000)).toBe(MAX_STEP_MS);
    expect(advance(990, 100, 2, 1000)).toBe(1000);
  });
  it('shows death remains for 2.5 s only', () => {
    const d = log.events.find((e) => e.kind === 'death')!;
    expect(momentsAt(log, d.t + 100).remains.some((r) => r.unit === d.s)).toBe(true);
    expect(momentsAt(log, d.t + REMAINS_MS + 50).remains.some((r) => r.unit === d.s && r.age < 0)).toBe(false);
    expect(momentsAt(log, d.t + REMAINS_MS + 50).remains.filter((r) => r.unit === d.s)).toHaveLength(0);
  });
  it('sees a ranged shot in flight between t and hitT', () => {
    const a = log.events.find((e) => e.kind === 'attack' && e.ranged && e.hitT > e.t);
    if (!a || a.kind !== 'attack') throw new Error('no ranged attack in the sample log');
    const m = momentsAt(log, (a.t + a.hitT) / 2);
    expect(m.projectiles.some((p) => Math.abs(p.k - 0.5) < 0.05)).toBe(true);
  });
});

describe('sim_version routing', () => {
  it('accepts only sim_version 10 compact logs', () => {
    expect(isCombatV6Log(log)).toBe(true);
    expect(isCombatV6Log({ sim_version: 5, frames: [] })).toBe(false);
    expect(isCombatV6Log({ sim_version: 10 })).toBe(false);
    expect(isCombatV6Log(null)).toBe(false);
  });
});

describe('result card text', () => {
  const ev = (e: Parameters<typeof effectLinesV6>[0]['effect'], role: 'attacker' | 'defender' | null = 'attacker', winner: 'attacker' | 'defender' = 'attacker') =>
    effectLinesV6({ role, winner, goal: 'occupy', effect: e });
  it('occupied (attacker and defender) with retreat and losses', () => {
    expect(ev({ occupied: true, retreated: 5, lostInRetreat: 2 })).toEqual([
      'الإقليم اتاخد',
      '٥ مقاتل انسحبوا لأقرب إقليم',
      'ضاع ٢ في الانسحاب',
      'الإقليم محمي ساعة',
    ]);
    expect(ev({ occupied: true }, 'defender')[0]).toBe('الإقليم راح منك');
  });
  it('defended: the reserve refills', () => {
    expect(ev({}, 'defender', 'defender')[0]).toContain('الاحتياط');
  });
  it('core: loot only; loot shielded: no loot', () => {
    expect(ev({ core: true, loot: { food: 100 } })).toEqual([
      'قلب المملكة: غنيمة بس، الأرض مكانها',
      'غنيمة: ١٠٠ أكل',
      'الإقليم محمي ساعة',
    ]);
    const shielded = ev({ core: true, lootShielded: true });
    expect(shielded).toContain('الغنيمة محمية: مفيش غنيمة');
    expect(shielded.some((l) => l.startsWith('غنيمة'))).toBe(false);
  });
  it('defender sees stolen loot; training has no effect lines of a march', () => {
    expect(ev({ loot: { gold: 30 } }, 'defender')).toContain('اتسرق: ٣٠ دهب');
    expect(effectLinesV6({ role: 'attacker', winner: 'attacker', goal: null, effect: {}, kind: 'training' })).toEqual([
      'تدريب: مفيش خسارة ولا غنيمة',
    ]);
  });
  it('objectives from the ledger', () => {
    expect(objectiveLinesV6([{ kind: 'ranked_win', points: 15 }, { kind: 'repel', points: 10 }])).toEqual([
      '١٥ نقطة · كسبت على حد أعلى منك',
      '١٠ نقطة · صديت هجوم',
    ]);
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
    expect(publicEffect({ core: true, lootShielded: true, retreated: 3.9, lostInRetreat: 0, seed: 'x' })).toEqual({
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
  it('core, shielded and retreat fields', () => {
    expect(inboxText(card({ core: true, lootShielded: true })).detail).toBe(
      'قلب المملكة: غنيمة بس · الغنيمة محمية، مفيش غنيمة',
    );
    const d = inboxText(card({ role: 'defender', won: false, regionChange: 'lost', retreated: 4, lostInRetreat: 2 })).detail;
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
    expect(rows[2]!.points).toBe('١٠');
    expect(rows[3]!.points).toBe('٥ أو ١٠');
    expect(breakdownLine(score)).toBe('أرض ٣٠ + العاصمة ١٠٠ + أهداف ٢٥');
    expect(scoreSummary(score)).toEqual({
      total: '١٥٥ نقطة',
      breakdown: 'أرض ٣٠ + العاصمة ١٠٠ + أهداف ٢٥',
      done: '١ من ٤ أهداف النهارده',
    });
  });
  it('the season sheet shows the V6 blocks in V6 and the plain rank row otherwise', () => {
    const base = { roomName: 'غرفة', day: 3, totalDays: 21, rank: { rank: 2, points: 155, total: 2 }, onClose: () => undefined };
    const v6 = seasonInfoSheet({ ...base, scoreV6: score });
    const titles = (m: ReturnType<typeof seasonInfoSheet>) =>
      m.blocks.map((b) => ('title' in b ? b.title : 'text' in b ? b.text : '')).join('|');
    expect(titles(v6)).toContain('أهداف النهارده');
    expect(titles(v6)).toContain('✓ صدّ هجوم على أرضك');
    const old = seasonInfoSheet(base);
    expect(titles(old)).not.toContain('أهداف النهارده');
    expect(titles(old)).toContain('المركز');
  });
});

describe('actionsAt (character animation)', () => {
  it('shows each attacker swinging right after its attack and each dead fighter dying', () => {
    const atk = log.events.find((e) => e.kind === 'attack');
    expect(atk).toBeDefined();
    if (atk?.kind !== 'attack') return;
    expect(actionsAt(log, atk.t + 10).get(atk.s)).toEqual({ kind: 'attack', ms: 10 });
    const death = log.events.find((e) => e.kind === 'death');
    if (death?.kind !== 'death') return;
    const later = actionsAt(log, death.t + 500);
    expect(later.get(death.s)).toEqual({ kind: 'death', ms: 500 });
  });
  it('a hit does not cut a young swing', () => {
    for (const e of log.events) {
      if (e.kind !== 'attack') continue;
      const a = actionsAt(log, e.t + 50).get(e.s);
      if (a && a.kind !== 'death') expect(a.kind === 'attack' || a.kind === 'skill').toBe(true);
    }
  });
});

describe('smooth walking', () => {
  // A hand-made log: one unit walks 7 units a frame (a normal V6 pace), stops for one frame, walks on.
  const xs = [0, 7, 14, 21, 21, 28, 35];
  const walker: CombatV6Log = {
    ...log,
    units: [log.units[0]!],
    frames: xs.map((x, f) => [f * 400, [[x, 50, 100, 0, 1]]] as const) as unknown as CombatV6Log['frames'],
    events: [],
  };
  const tr = buildTrack(walker);
  it('draws a normal walk as travel, never as a hop', () => {
    expect(TELEPORT_STEP).toBeGreaterThan(80);
    let prev = sampleAt(walker, tr, 0).at(0)!.x;
    for (let at = 40; at <= 1200; at += 40) {
      const x = sampleAt(walker, tr, at).at(0)!.x;
      expect(x - prev).toBeLessThan(2);
      expect(x).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = x;
    }
  });
  it('keeps walking through a one-frame stop and times the legs from the start of the walk', () => {
    for (let at = 0; at < 2400; at += 100) expect(sampleAt(walker, tr, at).at(0)!.moving).toBe(true);
    expect(sampleAt(walker, tr, 1300).at(0)!.walkMs).toBe(1300);
    expect(sampleAt(walker, tr, 2400).at(0)!.moving).toBe(false);
  });
});
