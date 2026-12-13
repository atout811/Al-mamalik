import { it, expect } from 'vitest';
import type { Duel, Terrain } from './model.ts';
import { formation, legalDrop } from './plan.ts';
import { simulate } from './sim.ts';
const places = [
  [85, 704],
  [300, 640],
  [510, 640],
] as const;
// PowerShell: $env:DUEL_MATRIX='river'; pnpm --filter @mamalik/shared test src/duel/matrix.test.ts
// Coordinates in blue deployment space, mirrored vertically for red.
// Missing strikes are an investigation signal, not always a routing failure.
const terrains: Terrain[] = ['plain', 'river', 'forest', 'mountain'];
for (const terrain of terrains)
  it.runIf(process.env.DUEL_MATRIX === terrain || process.env.DUEL_MATRIX === 'all')(
    `cavalry placement sensitivity on ${terrain}`,
    () => {
      for (const [blue, by] of places)
        for (const [red, ry] of places) {
          const outcomes: Duel['winner'][] = [];
          const rows = [];
          for (const dx of [0, -10, 10]) {
            const p = formation();
            const b = p[5],
              r = p[12];
            if (!b || !r || !legalDrop(p, b, blue + dx, by)) throw Error('Illegal drop');
            Object.assign(b, { x: blue + dx, y: by });
            Object.assign(r, { x: red, y: 800 - ry });
            let wins = 0,
              draw = 0,
              noBlue = 0,
              noRed = 0,
              flips = 0;
            for (let seed = 0; seed < 30; seed++) {
              const d = simulate(p, terrain, seed);
              wins += Number(d.winner === 0);
              draw += Number(d.winner === null);
              noBlue += Number(!d.frames.some((f) => f.units[5]?.action === 'strike'));
              noRed += Number(!d.frames.some((f) => f.units[12]?.action === 'strike'));
              if (dx === 0) outcomes.push(d.winner);
              else flips += Number(outcomes[seed] !== d.winner);
            }
            rows.push({ dx, wins, draw, noBlue, noRed, flips });
          }
          console.log({ blue, red, rows });
          expect(outcomes).toHaveLength(30);
        }
    },
    30000,
  );
