import { describe, expect, it } from 'vitest';
import { autoFormationV6, simulateCombatV6, toCombatV6Side, type CombatV6Log } from '@mamalik/shared';
import { mirrored } from '../formation/characterArt.ts';
import { required, buildTrack, logDuration, sampleAt } from './logPlayback.ts';
import {
  bootOffset,
  breathAt,
  buildHits,
  buildMotion,
  buildPoses,
  FOOT_REACH,
  footAt,
  hitAt,
  horseBeat,
  horseImpacts,
  motionAt,
  poseAt,
  WALK_CYCLE,
} from './figureMotionV6.ts';

const f = autoFormationV6({
  shieldbearer: 2,
  swordsman: 2,
  halberdier: 2,
  cavalry: 2,
  archer: 2,
  sapper: 1,
  hakim: 1,
});
const levels = { shieldbearer: 2, swordsman: 3, halberdier: 2, cavalry: 2, archer: 4, sapper: 1, hakim: 3 };
const { log } = simulateCombatV6({
  attacker: toCombatV6Side(f, levels, 'attacker'),
  defender: toCombatV6Side(f, levels, 'defender'),
  terrain: 'plain',
  seed: 'motion-1',
});
const track = buildTrack(log);
const motion = buildMotion(log, track);
const end = logDuration(log);
const deathOf = (u: number) => log.events.find((e) => e.kind === 'death' && e.s === u);

/** One hand-made fighter whose x follows `xs`, 400 ms apart. */
const walker = (xs: number[], flags = 1): CombatV6Log => ({
  ...log,
  units: [required(log.units[0])],
  frames: xs.map((x, i) => [i * 400, [[x, 50, 100, 0, flags]]] as const) as unknown as CombatV6Log['frames'],
  events: [],
});
const motionOf = (l: CombatV6Log) => required(buildMotion(l, buildTrack(l))[0]);

describe('figure path', () => {
  it('stays close to the log path and ends each life exactly on the death event', () => {
    motion.forEach((m, u) => {
      const death = deathOf(u);
      const last = death ? death.t - 400 : end;
      for (let t = 0; t <= last; t += 50) {
        const a = required(sampleAt(log, track, t)[u]);
        const b = motionAt(m, t);
        // A charge has a more precise time and destination than the 400 ms frame interpolation.
        const charge = log.events.find(e => e.kind === 'dash' && e.s === u && t > e.t - 300 && t < e.t + 250 &&
          log.events.some(skill => skill.kind === 'skill' && skill.skill === 'charge' && skill.s === u && skill.t === e.t));
        if (charge?.kind === 'dash') {
          const impact = motionAt(m, charge.t);
          expect(impact.x).toBeCloseTo(charge.tx, 5);
          expect(impact.y).toBeCloseTo(charge.ty, 5);
        } else {
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(5);
        }
      }
      if (death?.kind === 'death') {
        const b = motionAt(m, death.t);
        expect(Math.hypot(death.x - b.x, death.y - b.y)).toBeLessThan(0.01);
      }
    });
  });
});

describe('crowded fighters and cavalry', () => {
  it('separates fighters without shifting either by more than the visual allowance', () => {
    const l = walker([40, 40, 40]);
    const pair = {
      ...l,
      units: log.units.slice(0, 2),
      frames: l.frames.map(([t, rows]) => [t, [rows[0], [46, 50, 100, 0, 1]]]) as unknown as CombatV6Log['frames'],
    };
    const [a, b] = buildMotion(pair, buildTrack(pair)).map(m => motionAt(m, 400));
    expect(required(b).x - required(a).x).toBeGreaterThan(10);
    expect(required(a).x).toBeGreaterThanOrEqual(36.8);
    expect(required(b).x).toBeLessThanOrEqual(49.2);
  });
  it('a brace stops the horse without moving it onto the defender', () => {
    const l = walker([40, 40, 40, 40]);
    const stopped: CombatV6Log = {
      ...l, units: [required(log.units.find(u => u.type === 'cavalry'))],
      events: [{ kind: 'dash', t: 400, s: 0, fx: 40, fy: 50, tx: 57, ty: 50, stoppedBy: 1 }],
    };
    const beats = required(horseImpacts(stopped)[0]);
    expect(motionAt(motionOf(stopped), 400).x).toBeCloseTo(40, 6);
    expect(horseBeat(beats, 399)).toBeNull();
    expect(horseBeat(beats, 470)?.settle).toBe(1);
    expect(horseBeat(beats, 720)).toBeNull();
  });
});

describe('standing and walking', () => {
  it('a fighter that stands still keeps its feet still', () => {
    const m = motionOf(walker([50, 50, 50, 50, 50]));
    for (let t = 0; t <= 1600; t += 40) {
      expect(motionAt(m, t).walk).toBeCloseTo(0, 9);
      expect(motionAt(m, t).phase).toBeCloseTo(motionAt(m, 0).phase, 9);
    }
  });
  it('a slow creep hardly moves the legs', () => {
    const m = motionOf(walker([50, 50.5, 51, 51.5, 52, 52.5]));
    expect(motionAt(m, 1000).walk).toBeLessThan(0.1);
    expect(motionAt(m, 2000).phase - motionAt(m, 0).phase).toBeLessThan(0.4);
  });
  it('a planted foot does not slide over the ground', () => {
    const m = motionOf(walker([0, 7, 14, 21, 28, 35, 42]));
    let planted = 0;
    for (let t = 800; t < 1600; t += 10) {
      const a = motionAt(m, t);
      const b = motionAt(m, t + 10);
      const pa = footAt(a.phase);
      const pb = footAt(b.phase);
      if (pa.lift > 0 || pb.lift > 0 || pb.along > pa.along) continue;
      planted += 1;
      expect(Math.abs(a.x + pa.along * FOOT_REACH - (b.x + pb.along * FOOT_REACH))).toBeLessThan(0.02);
    }
    expect(planted).toBeGreaterThan(10);
    expect(FOOT_REACH * 4).toBe(WALK_CYCLE);
  });
  it('holds each planted boot in both axes through a curved approach, including after seeking', () => {
    const l = walker([0, 2, 4, 7, 11, 15, 20]);
    const frames = l.frames.map(([t, rows], i) => [t, [[required(rows[0])[0], 50 + 6 * i, 100, 0, 1]]]);
    const m = motionOf({ ...l, frames: frames as unknown as CombatV6Log['frames'] });
    let checked = 0;
    for (let t = 1900; t >= 500; t -= 10) {
      const a = motionAt(m, t);
      const b = motionAt(m, t + 10);
      if (Math.floor(a.phase * 2) !== Math.floor(b.phase * 2)) continue;
      const leg = Math.floor(a.phase * 2) % 2;
      const p = bootOffset(m, a, leg);
      const q = bootOffset(m, b, leg);
      expect(a.x + p.x).toBeCloseTo(b.x + q.x, 6);
      expect(a.y + p.y).toBeCloseTo(b.y + q.y, 6);
      expect(a.back).toBe(false);
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });
  it('the breath is slow: no more than a few turns in ten seconds', () => {
    let turns = 0;
    for (let t = 40; t < 10_000; t += 20) {
      if ((breathAt(t, 3) - breathAt(t - 20, 3)) * (breathAt(t + 20, 3) - breathAt(t, 3)) < 0) turns += 1;
    }
    expect(turns).toBeLessThanOrEqual(8);
  });
});

describe('facing', () => {
  it('mirrors the drawing that looks the wrong way: front art faces right, back art faces left', () => {
    expect(mirrored('back', false, 'sapper')).toBe(false);
    expect(mirrored('front', false)).toBe(false);
    expect(mirrored('front', true)).toBe(true);
    expect(mirrored('back', true)).toBe(false);
    expect(mirrored('back', false)).toBe(true);
  });
  it('ignores a glance to the other side that lasts one frame', () => {
    const l = walker([50, 50, 50, 50, 50, 50]);
    const frames = l.frames.map(([t, rows], i) => [t, rows.map((r) => [...r.slice(0, 4), i === 2 ? 3 : 1])]);
    const m = motionOf({ ...l, frames: frames as unknown as CombatV6Log['frames'] });
    let left = 0;
    for (let t = 0; t <= 2000; t += 50) if (motionAt(m, t).turn < 0) left += 1;
    expect(left).toBeLessThanOrEqual(9);
  });
  it('looks at whoever it strikes when the blow lands', () => {
    const last = new Map<number, number>();
    for (const e of log.events) {
      if (e.kind !== 'attack' || Math.abs(e.tx - e.fx) < 3 || (deathOf(e.s)?.t ?? Infinity) < e.t + 500)
        continue;
      // Blows close together on opposite sides share one turn.
      const near = e.t - (last.get(e.s) ?? -9999) < 1000;
      last.set(e.s, e.t);
      if (!near) expect(Math.sign(motionAt(required(motion[e.s]), e.t).turn)).toBe(Math.sign(e.tx - e.fx));
    }
  });
});

describe('poses and hits', () => {
  const poses = buildPoses(log, () => ({ frames: 4, contact: 2 }));
  it('winds up before the event and shows the contact drawing on it', () => {
    let seen = 0;
    for (const e of log.events) {
      if (e.kind !== 'attack') continue;
      const p = poseAt(required(poses[e.s]), e.t + 1);
      expect(p?.frame).toBe(2);
      expect(p?.push).toBeGreaterThan(0.9);
      if (p?.clip === 'attack' && poseAt(required(poses[e.s]), e.t - 100)?.clip === 'attack') seen += 1;
    }
    expect(seen).toBeGreaterThan(10);
  });
  it('holds a blow whose contact is the last drawing, then lets go', () => {
    const last = buildPoses(log, () => ({ frames: 4, contact: 3 }));
    const e = required(log.events.find((x) => x.kind === 'attack'));
    if (e.kind !== 'attack') return;
    expect(poseAt(required(last[e.s]), e.t + 200)?.frame).toBe(3);
    expect(poseAt(required(last[e.s]).slice(0, 1), e.t + 400)).toBeNull();
  });
  it('a hit flashes for 60 ms, pushes away from the striker, and is over in a quarter second', () => {
    const hits = buildHits(log, motion);
    const u = hits.findIndex((h) => h.length > 0);
    const h = required(hits[u]).slice(0, 1);
    expect(hitAt(h, required(h[0]).t + 30)?.flash).toBe(true);
    expect(hitAt(h, required(h[0]).t + 70)).toMatchObject({ flash: false });
    expect(hitAt(h, required(h[0]).t + 250)).toBeNull();
  });
});
