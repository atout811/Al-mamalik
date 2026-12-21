import { defineProject } from 'vitest/config';

export default defineProject({
  // Whole battles and in-memory databases are slow under coverage on a small CI machine; 5 s is too tight.
  test: { name: 'worker', environment: 'node', testTimeout: 60_000 },
});
