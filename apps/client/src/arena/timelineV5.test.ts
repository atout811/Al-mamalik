/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests index logs they just built */
import { describe, expect, it } from 'vitest';
import type { SimTerrain, SimV5Event, SimV5Log } from '@mamalik/shared';
import { demoBattleV5 } from './demoV5.ts';
import { analyzeBattle, whyBullets, whyTitle } from './insight.ts';
import { detectMoments, pickKeyMoments, strengthLead } from './moments.ts';
import { momentBanner, momentLine, resultEvidence, resultTitle } from './narration.ts';
import { arenaShareMessage } from './share.ts';
import { castsV5, eventRangeV5, projectilesV5, sampleV5, squadPosV5, tracksV5 } from './timelineV5.ts';

const names = { attacker: 'كريم', defender: 'سارة' };
const logs = new Map<string, SimV5Log>();
function logFor(terrain: SimTerrain, size: 'small' | 'normal' | 'big' = 'normal'): SimV5Log {
  const k = `${terrain}:${size}`;
  let l = logs.get(k);
  if (!l) {
    l = demoBattleV5(terrain, 7, size).log;
    logs.set(k, l);
  }
  return l;
}

describe('sampleV5', () => {
  it('is deterministic and scrub-safe (no state between calls)', () => {
    const log = logFor('river');
    const ts = [0, 1234, log.durationMs / 2, 777, log.durationMs, 3];
    const first = ts.map((t) => JSON.stringify(sampleV5(log, t)));
    const again = ts.map((t) => JSON.stringify(sampleV5(log, t)));
    expect(again).toEqual(first);
    expect(demoBattleV5('river', 7).log.events.length).toBe(log.events.length);
  });

  it("starts at the deployment and ends on each squad's last move target", () => {
    const log = logFor('plain');
    const start = sampleV5(log, 0);
    for (const s of start.squads) {
      const src = log.squads[s.id]!;
      expect([s.x, s.y]).toEqual([src.x, src.y]);
      expect(s.men).toBe(src.size);
    }
    const end = sampleV5(log, log.durationMs);
    const last = new Map<number, Extract<SimV5Event, { kind: 'move' }>>();
    for (const e of log.events) if (e.kind === 'move') last.set(e.s, e);
    let arrived = 0;
    for (const [id, { from, to, arriveT }] of last) {
      const s = end.squads[id]!;
      if (arriveT <= log.durationMs) {
        arrived++;
        expect([s.x, s.y]).toEqual([to.x, to.y]);
        continue;
      }
      // The battle ended during this step: the squad is still between the two cells.
      for (const k of ['x', 'y'] as const) {
        expect(s[k]).toBeGreaterThanOrEqual(Math.min(from[k], to[k]));
        expect(s[k]).toBeLessThanOrEqual(Math.max(from[k], to[k]));
      }
    }
    expect(arrived).toBeGreaterThan(0);
  });

  it('interpolates between from and to while a step is in flight', () => {
    const log = logFor('plain');
    const mv = log.events.find(
      (e): e is Extract<SimV5Event, { kind: 'move' }> => e.kind === 'move' && e.arriveT - e.t > 4,
    )!;
    const mid = (mv.t + mv.arriveT) / 2;
    const s = sampleV5(log, mid).squads[mv.s]!;
    expect(s.x).toBeCloseTo((mv.from.x + mv.to.x) / 2, 1);
    expect(s.y).toBeCloseTo((mv.from.y + mv.to.y) / 2, 1);
    expect(s.action === 'run' || s.action === 'strike').toBe(true);
  });

  it('counts soldiers down to the summary and keeps strength in 0..1', () => {
    const log = logFor('mountain');
    const end = sampleV5(log, log.durationMs);
    for (const side of ['attacker', 'defender'] as const) {
      expect(end.strength[side]).toBeGreaterThanOrEqual(0);
      expect(end.strength[side]).toBeLessThanOrEqual(1);
    }
    const winnerSide = log.summary.winner;
    expect(end.men[winnerSide]).toBeGreaterThan(0);
    // Soldiers only ever fall off the field when a squad is dead or fled.
    for (const s of end.squads) if (s.state !== 'field') expect(s.men).toBe(0);
    expect(sampleV5(log, 0).strength.attacker).toBe(1);
  });

  it('marks strikes and projectiles for ranged units only', () => {
    const log = logFor('plain');
    const tracks = tracksV5(log);
    const shot = tracks.attacks.find((a) => log.squads[a.s]?.unit === 'archer' && a.hitT - a.t > 20);
    expect(shot).toBeDefined();
    const mid = (shot!.t + shot!.hitT) / 2;
    const ps = projectilesV5(log, mid);
    const p = ps.find((x) => x.s === shot!.s && x.startT === shot!.t);
    expect(p).toBeDefined();
    expect(p!.kind).toBe('arrow');
    expect(p!.progress).toBeGreaterThan(0);
    expect(p!.progress).toBeLessThan(1);
    expect(sampleV5(log, mid).squads[shot!.s]!.action).toBe('strike');
    for (const q of ps) expect(['archer', 'catapult']).toContain(log.squads[q.s]!.unit);
    expect(projectilesV5(log, log.durationMs + 1)).toEqual([]);
  });

  it('reads cohesion, casts and the event window from the log', () => {
    const log = logFor('river');
    expect(sampleV5(log, 0).cohesion.attacker).toBeGreaterThan(0);
    const casts = log.events.filter((e) => e.kind === 'cast');
    expect(castsV5(log, -1, log.durationMs).length).toBe(casts.length);
    const [lo, hi] = eventRangeV5(log, -1, log.durationMs);
    expect([lo, hi]).toEqual([0, log.events.length]);
    const [a, b] = eventRangeV5(log, 1000, 2000);
    for (let i = a; i < b; i++) {
      const t = log.events[i]!.t;
      expect(t > 1000 && t <= 2000).toBe(true);
    }
  });

  it('places the squad of a position query at the sampled frame', () => {
    const log = logFor('forest');
    const t = log.durationMs * 0.4;
    const s = sampleV5(log, t).squads[3]!;
    expect(squadPosV5(tracksV5(log), 3, t)).toEqual({ x: s.x, y: s.y });
  });

  it('samples a ~80-squad battle fast enough for 60 fps', () => {
    const log = logFor('plain', 'big');
    expect(log.squads.length).toBeGreaterThan(40);
    const t0 = performance.now();
    const n = 300;
    for (let i = 0; i < n; i++) {
      sampleV5(log, (i / n) * log.durationMs);
      projectilesV5(log, (i / n) * log.durationMs);
    }
    const per = (performance.now() - t0) / n;
    expect(per).toBeLessThan(4);
  });
});

describe('analyzers on a V5 log', () => {
  it('give a title, evidence, moments, why bullets and a share line', () => {
    const log = logFor('river');
    expect(resultTitle(log, names).length).toBeGreaterThan(0);
    expect(resultEvidence(log).length).toBeGreaterThan(0);
    const moments = pickKeyMoments(detectMoments(log));
    for (const m of moments.values()) {
      expect(momentBanner(log, m).length).toBeGreaterThan(0);
      expect(momentLine(log, m, names).length).toBeGreaterThan(0);
    }
    const lead = strengthLead(log);
    expect(lead.length).toBeGreaterThan(1);
    const insight = analyzeBattle(log, 'attacker');
    expect(whyTitle(insight, names).length).toBeGreaterThan(0);
    expect(whyBullets(insight, names).length).toBeGreaterThan(0);
    const msg = arenaShareMessage(
      {
        kind: 'march',
        regionName: 'وادي',
        attacker: { name: 'كريم', color: 0 },
        defender: { name: 'سارة', color: 1 },
        winner: log.summary.winner,
        effect: {},
        log,
      },
      'https://x.test/s/abc',
    );
    expect(msg).toContain('https://x.test/s/abc');
    expect(msg).toContain('ثانية');
  });
});
