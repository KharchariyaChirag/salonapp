import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';

describe('GET /api/v1/health', () => {
  it('returns 200 ok when MySQL check succeeds', async () => {
    const env = getEnv();
    const { app } = await buildApp({
      env: { ...env, NODE_ENV: 'test' },
      skipDbPool: true,
      checkDb: async () => true,
    });

    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      status: 'ok',
      service: 'salonlive-api',
      db: 'connected',
    });

    await app.close();
  });

  it('returns 503 degraded when MySQL check fails', async () => {
    const env = getEnv();
    const { app } = await buildApp({
      env: { ...env, NODE_ENV: 'test' },
      skipDbPool: true,
      checkDb: async () => false,
    });

    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({
      status: 'degraded',
      service: 'salonlive-api',
      db: 'disconnected',
    });

    await app.close();
  });
});
