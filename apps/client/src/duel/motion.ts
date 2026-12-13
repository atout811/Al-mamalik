import { travel } from './flight.ts';
import { dt, type Pose, type Frame } from './model.ts';

// The simulation keeps actors in roster order. Sample around the log clock
// so dropped renders cannot skip contact or restart a fallen soldier.
export function motion(p: Pose, ms: number, log: readonly Frame[], slot: number) {
  // The arrow stays on the string until phase 0.56.
  const contact = p.unit === 'archer' ? 0.6 : 0.45;
  const i = Math.floor(ms / dt);
  const at = (k: number) => log[k]?.units[slot];
  if (p.size <= 0) {
    let k = Math.min(i, log.length - 1);
    while (k > 0 && ms - k * dt < 900 && at(k - 1)?.size === 0) k--;
    const elapsed = ms - k * dt;
    return { action: 'fall' as const, elapsed, phase: Math.min(0.99, elapsed / 680), target: undefined };
  }
  const duration = travel(p.unit);
  // Pull release earlier by the flight time, keeping damage on the logged tick.
  const releaseClock = ms + duration;
  const tick = Math.floor(releaseClock / dt);
  for (let k = tick; k >= Math.max(0, tick - 2); k--) {
    const s = at(k);
    const elapsed = releaseClock - k * dt;
    if (s?.action === 'strike' && (k === tick || duration > 0 || p.action === 'idle'))
      return {
        action: 'strike' as const,
        elapsed,
        phase: contact + ((0.99 - contact) * elapsed) / 300,
        target: s.target,
      };
  }
  for (let k = tick + 1; k <= tick + 2; k++) {
    const s = at(k);
    if (s?.action === 'strike') {
      const elapsed = releaseClock - k * dt;
      return {
        action: 'strike' as const,
        elapsed,
        phase: (p.unit === 'archer' ? 0.44 : contact) * (1 + elapsed / 200),
        target: s.target,
      };
    }
  }
  for (let k = i; k >= Math.max(1, i - 2); k--) {
    const s = at(k),
      before = at(k - 1);
    if (s && before && s.size < before.size && p.action === 'idle') {
      const elapsed = ms - k * dt;
      return { action: 'hit' as const, elapsed, phase: elapsed / 300, target: p.target };
    }
  }
  return {
    action: p.action === 'strike' ? 'idle' : p.action,
    elapsed: 0,
    phase: (ms / (p.action === 'idle' ? 1650 : 620) + p.id * 0.27) % 1,
    target: p.target,
  };
}
