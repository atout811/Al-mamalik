import { describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { createTestDb } from './test/testDb.ts';

describe('CORS', () => {
  it('answers preflight only for listed origins', async () => {
    const db = await createTestDb();
    const app = buildApp({
      db,
      verifyToken: async () => ({ id: 'x' }),
      corsOrigins: ['https://game.pages.dev/'],
    });
    const ok = await app.inject({
      method: 'OPTIONS',
      url: '/me',
      headers: { origin: 'https://game.pages.dev' },
    });
    expect(ok.statusCode).toBe(204);
    expect(ok.headers['access-control-allow-origin']).toBe('https://game.pages.dev');
    const health = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'https://evil.example' },
    });
    expect(health.headers['access-control-allow-origin']).toBeUndefined();
  });
});
