import { describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';

describe('server', () => {
  it('answers /health', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, storageHours: 12 });
    await app.close();
  });
});
