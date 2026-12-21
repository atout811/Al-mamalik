import { defineProject } from 'vitest/config';

export default defineProject({
  // Whole battles and in-memory databases are slow under coverage on a small CI machine; 5 s is too tight.
  test: { name: 'server', environment: 'node', testTimeout: 60_000, setupFiles: ['./src/test/setup.ts'] },
});
