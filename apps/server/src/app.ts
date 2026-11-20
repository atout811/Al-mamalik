import Fastify, { type FastifyInstance } from 'fastify';
import { STORAGE_HOURS } from '@mamalik/shared';

export function buildApp(): FastifyInstance {
  const app = Fastify({ logger: false });

  app.get('/health', () => ({ ok: true, storageHours: STORAGE_HOURS }));

  return app;
}
