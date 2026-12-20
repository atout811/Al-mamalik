/** Mirror matches: the attacker's share should be 50% for every formation. */
import { FORMATIONS } from './formations.ts';
import { simulate } from './sim.ts';
const N = Number(process.argv[2] ?? 4000);
for (const [k, f] of Object.entries(FORMATIONS)) { let w = 0; for (let i = 0; i < N; i++) w += +(simulate(f.f, f.f, 'fair' + i).winner === 'attacker'); console.log(k, ((100 * w) / N).toFixed(1), '+-', (196 * Math.sqrt(0.25 / N)).toFixed(1)); }
