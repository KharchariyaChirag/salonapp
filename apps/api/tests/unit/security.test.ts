import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';

describe('Phase 5 Security & Architecture Guards', () => {
  it('sets defensive security headers and hides internal details on 500 in production mode', async () => {
    const env = getEnv();
    const { app } = await buildApp({
      env: { ...env, NODE_ENV: 'production', LOG_LEVEL: 'silent' },
      skipDbPool: true,
      checkDb: async () => true,
    });

    app.get('/api/v1/_test-boom', async () => {
      throw new Error('Sensitive SQL connection string leak');
    });

    const health = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['x-frame-options']).toBe('DENY');
    expect(health.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');

    const corsShop = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/health',
      headers: {
        origin: 'http://localhost:3002',
        'access-control-request-method': 'GET',
      },
    });
    expect(corsShop.headers['access-control-allow-origin']).toBe('http://localhost:3002');

    const corsBlocked = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/health',
      headers: {
        origin: 'https://evil.example',
        'access-control-request-method': 'GET',
      },
    });
    expect(corsBlocked.headers['access-control-allow-origin']).toBeUndefined();

    const boom = await app.inject({ method: 'GET', url: '/api/v1/_test-boom' });
    expect(boom.statusCode).toBe(500);
    expect(boom.headers['content-type']).toContain('application/problem+json');
    expect(boom.body).not.toContain('Sensitive SQL connection string leak');

    await app.close();
  });

  it('enforces strict module decoupling: traffic & realtime never import salon-management, earnings, or commerce', () => {
    const dirsToCheck = [
      resolve(process.cwd(), 'src/modules/traffic'),
      resolve(process.cwd(), 'src/realtime'),
    ];

    for (const dir of dirsToCheck) {
      for (const file of readdirSync(dir)) {
        if (!file.endsWith('.ts')) continue;
        const src = readFileSync(resolve(dir, file), 'utf8');
        expect(src).not.toMatch(/from\s+['"][^'"]*(salon-management|earnings|commerce)/);
        expect(src).not.toMatch(
          /\b(serviceEntries|employeeServiceRates|employees|services|products|pickupOrders|pickupOrderItems)\b/,
        );
      }
    }
  });
});
