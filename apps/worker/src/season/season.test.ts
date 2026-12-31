import { describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { hashSeed, mulberry32 } from './bots.ts';

/** Not the sync call: a season outlasts the minute vitest waits for a blocked worker. */
const run = (out: string) =>
  promisify(execFile)(
    process.execPath,
    ['--import', 'tsx', 'src/season/run.ts', '--players', '3', '--days', '4', '--seed', 'ci', '--out', out],
    { cwd: join(import.meta.dirname, '..', '..'), encoding: 'utf8' },
  );

describe('bot season runner', () => {
  it('seeded rng is reproducible', () => {
    const a = mulberry32(hashSeed('x'));
    const b = mulberry32(hashSeed('x'));
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('plays 4 days headless, with no invariant violations, and the same seed gives the same report', async () => {
    const [o1, o2] = [mkdtempSync(join(tmpdir(), 'season-')), mkdtempSync(join(tmpdir(), 'season-'))] as [
      string,
      string,
    ];
    await Promise.all([run(o1), run(o2)]);
    const read = (d: string) => {
      const j = JSON.parse(readFileSync(join(d, 'p3-sci.json'), 'utf8')) as {
        violations: string[];
        days: unknown;
      };
      return j;
    };
    expect(read(o1).violations).toEqual([]);
    expect(read(o1).days).toEqual(read(o2).days);
  }, 120_000);
});
