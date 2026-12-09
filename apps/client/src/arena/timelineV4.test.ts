import { describe, expect, it } from 'vitest';
import {
  BATTLE_SIM_V4,
  DUMMY_ARMIES,
  SAMPLE_FORMATION,
  isSimV4Log,
  simulateBattleV4,
  type SimSide,
  type SimTerrain,
  type SimV4Log,
} from '@mamalik/shared';
import { analyzeBattle, whyBullets, whyTitle } from './insight.ts';
import {
  detectMoments,
  KEY_MOMENT_GAP,
  KEY_MOMENT_MAX,
  pickKeyMoments,
} from './moments.ts';
import {
  buildV4NarrationCues,
  momentBanner,
  momentLine,
  narrateV4At,
  resultEvidence,
  resultTitle,
} from './narration.ts';
import { logFeatures, losses } from './timeline.ts';
import { eventsInRange, formatV4Clock, sampleV4, v4Leans } from './timelineV4.ts';

const names = { attacker: 'كريم', defender: 'سارة' };

const SHOWCASE_V4: SimSide = {
  squads: [
    { unit: 'cavalry', size: 10, col: 0, row: 0 },
    { unit: 'swordsman', size: 15, col: 0, row: 1 },
    { unit: 'spearman', size: 15, col: 0, row: 2 },
    { unit: 'swordsman', size: 15, col: 0, row: 3 },
    { unit: 'levy', size: 15, col: 0, row: 4 },
    { unit: 'archer', size: 12, col: 1, row: 1 },
    { unit: 'healer', size: 10, col: 1, row: 2 },
    { unit: 'catapult', size: 5, col: 2, row: 2 },
  ],
};

function fightV4(
  dummy: keyof typeof DUMMY_ARMIES,
  terrain: SimTerrain = 'plain',
  seed: string | number = 1,
  attacker: SimSide = SAMPLE_FORMATION,
): SimV4Log {
  const d = DUMMY_ARMIES[dummy];
  return simulateBattleV4(
    attacker,
    d.side,
    { terrain, fortLevel: d.fortLevel, ...(terrain === 'river' ? { fordKey: 'r1' } : {}) },
    seed,
    BATTLE_SIM_V4,
  ).log;
}

describe('Combat V4 continuous timeline (timelineV4)', () => {
  it('reproduces exact starting and ending soldier counts, broken pieces, and cohesion across dummies and terrains', () => {
    for (const dummy of ['balanced', 'walled', 'fenced', 'horde', 'archers'] as const) {
      for (const terrain of ['plain', 'river', 'forest', 'mountain'] as const) {
        const log = fightV4(dummy, terrain, `${dummy}-${terrain}`);
        expect(isSimV4Log(log)).toBe(true);

        const f0 = sampleV4(log, 0);
        expect(f0.tMs).toBe(0);
        expect(f0.strength).toEqual({ attacker: 1, defender: 1 });
        expect(f0.cohesion).toEqual({ attacker: 100, defender: 100 });
        expect(f0.men).toEqual({
          attacker: losses(log, 'attacker').start,
          defender: losses(log, 'defender').start,
        });

        const fEnd = sampleV4(log, log.durationMs);
        expect(fEnd.tMs).toBe(log.durationMs);
        expect(fEnd.men).toEqual({
          attacker: losses(log, 'attacker').left,
          defender: losses(log, 'defender').left,
        });
        for (const pid of log.summary.brokenPieces) {
          expect(fEnd.pieces[pid]?.broken).toBe(true);
          expect(fEnd.pieces[pid]?.hp).toBe(0);
        }
        if (log.summary.reason === 'broken') {
          const loser = log.summary.winner === 'attacker' ? 'defender' : 'attacker';
          expect(fEnd.broken).toBe(loser);
          expect(fEnd.cohesion[loser]).toBe(0);
          expect(
            fEnd.squads
              .filter((s) => s.side === loser)
              .every((s) => (s.state === 'fled' || s.state === 'dead') && s.men === 0),
          ).toBe(true);
        }
      }
    }
  });

  it('handles undefended battles at durationMs 0 cleanly', () => {
    const log = simulateBattleV4(SAMPLE_FORMATION, { squads: [] }, { terrain: 'plain' }, 1).log;
    expect(log.durationMs).toBe(0);
    expect(log.summary.reason).toBe('undefended');
    const f0 = sampleV4(log, 0);
    expect(f0.men).toEqual({ attacker: losses(log, 'attacker').start, defender: 0 });
    expect(f0.strength).toEqual({ attacker: 1, defender: 0 });
  });

  it('interpolates squad coordinates continuously during active moves without round barriers', () => {
    const log = fightV4('archers', 'plain', 'interp-cav', SHOWCASE_V4);
    const cavMove = log.events.find(
      (e): e is Extract<SimV4Log['events'][number], { kind: 'move' }> =>
        e.kind === 'move' && log.squads[e.s]?.unit === 'cavalry',
    );
    const swordMove = log.events.find(
      (e): e is Extract<SimV4Log['events'][number], { kind: 'move' }> =>
        e.kind === 'move' && log.squads[e.s]?.unit === 'swordsman',
    );
    expect(cavMove).toBeDefined();
    expect(swordMove).toBeDefined();
    if (!cavMove || !swordMove) return;

    // Cavalry (500ms) finishes its step before swordsman (1100ms) even though both started at t=0.
    expect(cavMove.arriveT - cavMove.t).toBeLessThan(swordMove.arriveT - swordMove.t);

    for (const frac of [0.25, 0.5, 0.75]) {
      const t = cavMove.t + (cavMove.arriveT - cavMove.t) * frac;
      const frame = sampleV4(log, t);
      const sq = frame.squads[cavMove.s];
      expect(sq?.moving).not.toBeNull();
      expect(sq?.x).toBeCloseTo(cavMove.from.x + (cavMove.to.x - cavMove.from.x) * frac, 5);
      expect(sq?.y).toBeCloseTo(cavMove.from.y + (cavMove.to.y - cavMove.from.y) * frac, 5);
    }

    // At cavalry arriveT, cavalry has arrived (moving: null) while swordsman is still mid-move!
    const atCavDone = sampleV4(log, cavMove.arriveT);
    expect(atCavDone.squads[cavMove.s]?.moving).toBeNull();
    expect(atCavDone.squads[cavMove.s]?.x).toBe(cavMove.to.x);
    expect(atCavDone.squads[swordMove.s]?.moving).not.toBeNull();
  });

  it('supports arbitrary forward and backward seeking/scrubbing deterministically', () => {
    const log = fightV4('walled', 'plain', 'scrub-1', SHOWCASE_V4);
    const mid = Math.round(log.durationMs * 0.43);

    const a = sampleV4(log, mid);
    const _end = sampleV4(log, log.durationMs);
    const _start = sampleV4(log, 0);
    const b = sampleV4(log, mid);

    expect(a).toEqual(b);
    expect(sampleV4(log, -250)).toEqual(_start);
    expect(sampleV4(log, log.durationMs + 5000)).toEqual(_end);
    expect(v4Leans(a)).toBeInstanceOf(Map);
  });

  it('partitions every event cleanly across arbitrary frame deltas with eventsInRange', () => {
    const log = fightV4('fenced', 'river', 'range-check', SHOWCASE_V4);
    const collected: number[] = [];
    let prev = -1;
    for (let t = 0; t <= log.durationMs + 100; t += 37) {
      const clamped = Math.min(log.durationMs, t);
      for (const item of eventsInRange(log, prev, clamped)) {
        collected.push(item.index);
      }
      prev = clamped;
      if (clamped >= log.durationMs) break;
    }
    expect(collected).toEqual(log.events.map((_, i) => i));
    // Backward window yields empty.
    expect(eventsInRange(log, 500, 200)).toEqual([]);
  });

  it('formats battle clock with Arabic-Indic digits and derives V4 terrain features', () => {
    expect(formatV4Clock(0, 15_000)).toBe('٠:٠٠ / ٠:١٥');
    expect(formatV4Clock(7400, 15_000)).toBe('٠:٠٧ / ٠:١٥');
    expect(formatV4Clock(65_000, 90_000)).toBe('١:٠٥ / ١:٣٠');
    expect(formatV4Clock(7400, 15_000)).not.toMatch(/[0-9]/);

    const riverLog = fightV4('balanced', 'river', 'feats');
    const feats = logFeatures(riverLog);
    expect(feats.some((f) => f.kind === 'water')).toBe(true);
    expect(feats.some((f) => f.kind === 'water' && f.y === riverLog.ford)).toBe(false);
  });
});

describe('Combat V4 moments, narration & why card', () => {
  it('detects and picks spaced key moments with Arabic banners and lines', () => {
    const seenKinds = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const log = fightV4(seed % 2 === 0 ? 'walled' : 'horde', 'plain', seed, SHOWCASE_V4);
      const all = detectMoments(log);
      for (const m of all) seenKinds.add(m.kind);
      const picked = pickKeyMoments(all);
      expect(picked.size).toBeLessThanOrEqual(KEY_MOMENT_MAX);
      const rounds = [...picked.keys()];
      rounds.forEach((r, i) => {
        if (i > 0) expect(r - (rounds[i - 1] ?? 0)).toBeGreaterThanOrEqual(KEY_MOMENT_GAP);
      });
      for (const m of picked.values()) {
        expect(m.tMs).toBeDefined();
        const banner = momentBanner(log, m);
        const line = momentLine(log, m, names);
        expect(banner).toMatch(/[؀-ۿ]/);
        expect(line).toMatch(/[؀-ۿ]/);
        expect(banner).not.toMatch(/[0-9]/);
        expect(line).not.toMatch(/[0-9]/);
      }
    }
    expect(seenKinds.has('firstBlood')).toBe(true);
    expect(seenKinds.has('abilityTurn')).toBe(true);
  });

  it('builds continuous V4 narration cues and result titles with Arabic-Indic digits', () => {
    for (const terrain of ['plain', 'river', 'forest', 'mountain'] as const) {
      const log = fightV4('fenced', terrain, `narr-${terrain}`, SHOWCASE_V4);
      const cues = buildV4NarrationCues(log, names);
      expect(cues.length).toBeGreaterThan(0);
      for (let i = 0; i < cues.length; i++) {
        const c = cues[i];
        const prev = i > 0 ? cues[i - 1] : undefined;
        if (!c) continue;
        if (prev) expect(c.tMs).toBeGreaterThanOrEqual(prev.tMs);
        expect(c.text).toMatch(/[؀-ۿ]/);
        expect(c.text).not.toMatch(/[0-9]/);
      }
      expect(narrateV4At(cues, 0, 'بداية')).toMatch(/[؀-ۿ]/);
      expect(narrateV4At(cues, log.durationMs, 'بداية')).toMatch(/[؀-ۿ]/);

      const title = resultTitle(log, names);
      const ev = resultEvidence(log);
      expect(title).not.toMatch(/[0-9]/);
      expect(ev).not.toMatch(/[0-9]/);
    }
  });

  it('analyzes Combat V4 logs for the why card across plain, river, and fort battles', () => {
    const plainLog = fightV4('balanced', 'plain', 'why-plain', SHOWCASE_V4);
    const plainInsight = analyzeBattle(plainLog, 'attacker');
    expect(plainInsight.isV4).toBe(true);
    expect(plainInsight.strip.length).toBeGreaterThan(0);
    expect(whyTitle(plainInsight, names)).toMatch(/ليه/);
    const plainBullets = whyBullets(plainInsight, names);
    expect(plainBullets.length).toBeGreaterThan(0);
    for (const b of plainBullets) {
      expect(b).toMatch(/[؀-ۿ]/);
      expect(b).not.toMatch(/[0-9]/);
    }

    const riverLog = fightV4('balanced', 'river', 'why-river', SHOWCASE_V4);
    const riverInsight = analyzeBattle(riverLog, 'attacker');
    expect(riverInsight.wet).toBeGreaterThanOrEqual(0);
    expect(whyBullets(riverInsight, names).every((b) => !/[0-9]/.test(b))).toBe(true);

    const walledLog = fightV4('walled', 'plain', 'why-wall', SHOWCASE_V4);
    const walledInsight = analyzeBattle(walledLog, 'attacker');
    expect(walledInsight.pieces).toBeGreaterThan(0);
    expect(walledInsight.soaked + walledInsight.wallHits + walledInsight.breaches.length).toBeGreaterThan(0);
    expect(whyBullets(walledInsight, names).every((b) => !/[0-9]/.test(b))).toBe(true);
  });
});

describe('open reserves replay (Combat V4)', () => {
  it('samples a battle with many enter events without losing or inventing squads', () => {
    const squads = [
      ...[0, 1, 2, 3, 4].map((row) => ({ unit: 'levy' as const, size: 60, col: 0, row })),
      ...[1, 2, 3].map((row) => ({ unit: 'archer' as const, size: 60, col: 1, row })),
      ...Array.from({ length: 24 }, (_, i) => ({
        unit: i % 2 ? ('spearman' as const) : ('swordsman' as const),
        size: 60,
        col: null,
        row: null,
      })),
    ];
    const side: SimSide = { squads };
    const { log } = simulateBattleV4(side, side, { terrain: 'plain' }, 'many-enters', BATTLE_SIM_V4);
    const enters = log.events.filter((e) => e.kind === 'enter');
    expect(enters.length).toBeGreaterThan(8);
    const frame = sampleV4(log, log.durationMs);
    expect(frame.squads).toHaveLength(log.squads.length);
    for (const e of enters) {
      const at = sampleV4(log, e.t);
      expect(at.squads[e.s]?.state).not.toBe('reserve');
    }
    const first = sampleV4(log, 0);
    expect(first.squads.filter((s) => s.state === 'reserve').length).toBeGreaterThanOrEqual(48);
  });
});
