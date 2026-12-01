import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('writes the training quote before declining an order on the same output stream', () => {
  const fixture = {
    '/me': { kingdoms: [{ id: 'one', seasonId: 'season' }] },
    '/kingdoms/one': {
      serverNow: 0,
      kingdom: {
        capitalRegionId: 'capital',
        population: 40,
        populationCap: 110,
        militaryPopulation: 0,
        buildings: [{ regionId: 'capital', type: 'barracks', level: 1 }],
        resources: Object.fromEntries(
          ['food', 'wood', 'stone', 'iron', 'gold', 'horses'].map((id) => [
            id,
            { amount: 1000, ratePerHour: 30, cap: 1000, updatedAt: 0 },
          ]),
        ),
      },
    },
    '/seasons/season/map': { map: { scores: [] } },
  };
  const stub =
    'const replies = ' +
    JSON.stringify(fixture) +
    '; globalThis.fetch = async (url) => Response.json(replies[new URL(url).pathname]);';
  const script = fileURLToPath(new URL('./bot.ts', import.meta.url));
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--import',
      'data:text/javascript;base64,' + Buffer.from(stub).toString('base64'),
      script,
      'bot1',
      'train',
      'spearman',
      '31',
    ],
    // Run from the worker package so `--import tsx` resolves however vitest was started.
    { encoding: 'utf8', cwd: fileURLToPath(new URL('../..', import.meta.url)) },
  );
  expect(result.stderr).toBe('');
  expect(result.status).toBe(1);
  expect(result.stdout.split(/\r?\n/)).toEqual([
    expect.stringMatching(/^Order: 31 spearman/),
    expect.stringMatching(/^Upkeep once trained/),
    expect.stringMatching(/^WARNING income below zero/),
    expect.stringMatching(/^Not ordered:/),
    '',
  ]);
});
