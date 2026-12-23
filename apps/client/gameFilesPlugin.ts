import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

/** Music is left out: phones play it in ranges, which a stored copy cannot answer, and it is a third of the game. */
const SKIP = /^assets\/music\/|\.(md|map)$/;

/** Writes `game-files.json`: every file under `/assets` with its size and hash, for `src/gameFiles.ts` to store. */
export function gameFilesPlugin(): Plugin {
  let out = '';
  return {
    name: 'game-files',
    apply: 'build',
    configResolved(config) {
      out = join(config.root, config.build.outDir);
      if (/^([a-z]:)?[\\/]/i.test(config.build.outDir)) out = config.build.outDir;
    },
    closeBundle() {
      const files = readdirSync(join(out, 'assets'), { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => relative(out, join(f.parentPath, f.name)).replaceAll('\\', '/'))
        .filter((path) => !SKIP.test(path))
        .sort()
        .map((path) => {
          const bytes = readFileSync(join(out, path));
          return [`/${path}`, bytes.length, createHash('sha256').update(bytes).digest('hex').slice(0, 12)];
        });
      writeFileSync(join(out, 'game-files.json'), JSON.stringify(files));
    },
  };
}
