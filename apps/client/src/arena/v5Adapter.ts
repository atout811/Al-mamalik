/**
 * Combat V5 -> V4 view for the log analyzers (insight, moments, narration, share). V5 keeps every V4 event kind
 * except `enter`, so the analyzers only need positions on the old "attacker x grows towards the enemy, one lane
 * per y" grid: the V5 arena is turned on its side and divided by the footprint (`scale` fine cells = one lane).
 * Pure, memoised per log object. Never used to draw: the V5 scene reads the V5 log itself.
 */
import {
  isSimV5Log,
  type AnySimLog,
  type LegacySimLog,
  type SimV4Cell,
  type SimV4Event,
  type SimV4Log,
  type SimV5Cell,
  type SimV5Event,
  type SimV5Log,
} from '@mamalik/shared';

const memo = new WeakMap<SimV5Log, SimV4Log>();

export function v5AsV4(log: SimV5Log): SimV4Log {
  const hit = memo.get(log);
  if (hit) return hit;
  const k = Math.max(1, log.scale);
  const rows = log.arena.height;
  const gx = (y: number): number => Math.floor((rows - 1 - y) / k);
  const gy = (x: number): number => Math.floor(x / k);
  const cell = (c: SimV5Cell): SimV4Cell => ({ x: gx(c.y), y: gy(c.x) });
  const events = log.events.map((e: SimV5Event): SimV4Event => {
    if (e.kind === 'move') return { ...e, from: cell(e.from), to: cell(e.to) };
    if (e.kind === 'wade' || e.kind === 'ford') return { ...e, x: gx(e.y), y: gy(e.x) };
    return e;
  });
  const out: SimV4Log = {
    sim_version: 7,
    board: { cols: Math.ceil(rows / k / 2), rows: Math.ceil(log.arena.width / k), gap: 0 },
    terrain: log.arena.terrain,
    squads: log.squads.map((s) => ({ ...s, x: gx(s.y), y: gy(s.x) })),
    pieces: log.pieces.map((p) => ({ ...p, x: gx(p.y), y: gy(p.x) })),
    durationMs: log.durationMs,
    events,
    summary: log.summary,
  };
  memo.set(log, out);
  return out;
}

/** A log the V1-V4 analyzers understand: V5 is viewed through `v5AsV4`. */
export function asLegacy(log: AnySimLog): LegacySimLog {
  return isSimV5Log(log) ? v5AsV4(log) : log;
}
