import { randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { eq, inArray } from 'drizzle-orm';
import type { AdminTrafficViewDto, TrafficWsServerMessage } from '@salonlive/shared';
import { buildApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';
import { createDbClient } from '../../src/db/client.js';
import {
  auditEvents,
  businesses,
  locations,
  memberships,
  sessions,
  trafficEvents,
  trafficSettings,
  trafficState,
  users,
} from '../../src/db/schema.js';

function percentile(values: number[], pct: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((pct / 100) * sorted.length) - 1);
  return sorted[idx]!;
}

/**
 * Pilot load benchmark: opens N simultaneous public WebSocket sockets (default 200),
 * runs a live traffic PATCH update, and measures API p95 and WS broadcast propagation p95.
 */
async function main() {
  const socketCountArg = process.argv.find((a) => a.startsWith('--sockets='));
  const socketCount = socketCountArg ? Number(socketCountArg.split('=')[1]) : 200;

  const env = { ...getEnv(), NODE_ENV: 'test' as const, LOG_LEVEL: 'silent' as const };
  const dbClient = createDbClient(env.DATABASE_URL);
  const { app } = await buildApp({ env, dbClient });

  const runId = randomUUID().slice(0, 8);
  const bizId = randomUUID();
  const locId = randomUUID();
  const slug = `load-${runId}`;
  const adminId = randomUUID();
  const passwordPlain = 'LoadPass!2026';

  const sockets: WebSocket[] = [];

  try {
    const now = new Date();
    const pwHash = await hash(passwordPlain);
    await dbClient.db.transaction(async (tx) => {
      await tx.insert(businesses).values({
        id: bizId,
        name: `Load Salon ${runId}`,
        type: 'salon',
        timezone: 'Asia/Kolkata',
        currency: 'INR',
        active: true,
        createdAt: now,
      });
      await tx.insert(locations).values({
        id: locId,
        businessId: bizId,
        name: 'Main',
        slug,
        publicEnabled: true,
        active: true,
        createdAt: now,
      });
      await tx.insert(users).values({
        id: adminId,
        identifier: `load-${runId}@test.local`,
        displayName: 'Load Owner',
        passwordHash: pwHash,
        active: true,
        createdAt: now,
      });
      await tx.insert(memberships).values({
        id: randomUUID(),
        businessId: bizId,
        userId: adminId,
        role: 'OWNER_ADMIN',
        active: true,
        createdAt: now,
      });
      await tx.insert(trafficSettings).values({
        id: randomUUID(),
        businessId: bizId,
        locationId: locId,
        resourceSingular: 'Stylist',
        resourcePlural: 'Stylists',
        staleAfterMinutes: 30,
        thresholdSettings: {},
      });
      await tx.insert(trafficState).values({
        id: randomUUID(),
        businessId: bizId,
        locationId: locId,
        isOpen: true,
        crowdLevel: 'QUIET',
        updatedAt: now,
        updatedBy: adminId,
        version: 1,
      });
    });

    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const wsUrl = address.replace('http://', 'ws://') + '/ws/traffic';

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: `load-${runId}@test.local`, password: passwordPlain },
    });
    const setCookie = loginRes.headers['set-cookie'];
    const rawCookie = Array.isArray(setCookie) ? setCookie[0]! : String(setCookie);
    const cookie = rawCookie.split(';')[0]!;
    const csrf = (loginRes.json() as { csrfToken: string }).csrfToken;

    // 1. Measure public REST snapshot latency over 50 requests
    const apiLatencies: number[] = [];
    for (let i = 0; i < 50; i += 1) {
      const t0 = performance.now();
      const res = await app.inject({ method: 'GET', url: `/api/v1/public/locations/${slug}/traffic` });
      apiLatencies.push(performance.now() - t0);
      if (res.statusCode !== 200) throw new Error(`Public snapshot failed: ${res.statusCode}`);
    }

    // 2. Connect N concurrent public WebSocket clients and wait until all are subscribed
    const deliveryLatencies: number[] = [];
    let broadcastStart = 0;

    const subscribedPromises: Promise<void>[] = [];
    const deliveredPromises: Promise<void>[] = [];

    for (let i = 0; i < socketCount; i += 1) {
      let resolveSubscribed!: () => void;
      let rejectSubscribed!: (err: Error) => void;
      subscribedPromises.push(
        new Promise<void>((res, rej) => {
          resolveSubscribed = res;
          rejectSubscribed = rej;
        }),
      );

      deliveredPromises.push(
        new Promise<void>((resolve, reject) => {
          const ws = new WebSocket(wsUrl);
          sockets.push(ws);

          const timeout = setTimeout(() => {
            reject(new Error('Timed out waiting for WS subscription/broadcast'));
          }, 15_000);

          ws.addEventListener('open', () => {
            ws.send(JSON.stringify({ type: 'subscribe', slug }));
          });

          ws.addEventListener('message', (event) => {
            const msg = JSON.parse(String(event.data)) as TrafficWsServerMessage;
            if (msg.type === 'subscribed') {
              resolveSubscribed();
            } else if (msg.type === 'traffic_updated' && msg.data.version === 2) {
              deliveryLatencies.push(performance.now() - broadcastStart);
              clearTimeout(timeout);
              resolve();
            }
          });

          ws.addEventListener('error', () => {
            clearTimeout(timeout);
            const err = new Error('WebSocket connection error');
            rejectSubscribed(err);
            reject(err);
          });
        }),
      );
    }

    await Promise.all(subscribedPromises);

    broadcastStart = performance.now();
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/locations/${locId}/traffic`,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { version: 1, crowdLevel: 'BUSY', waitingCount: 3 },
    });
    if (patchRes.statusCode !== 200) {
      throw new Error(`PATCH traffic failed: ${patchRes.statusCode}`);
    }
    const patchJson = patchRes.json() as AdminTrafficViewDto;
    if (patchJson.state.version !== 2) {
      throw new Error(`Expected version 2, got ${patchJson.state.version}`);
    }

    await Promise.all(deliveredPromises);

    const apiP95 = percentile(apiLatencies, 95);
    const wsP95 = percentile(deliveryLatencies, 95);
    const wsMax = Math.max(...deliveryLatencies);

    console.log(
      JSON.stringify(
        {
          socketsConnected: socketCount,
          socketsDelivered: deliveryLatencies.length,
          apiSnapshotP95Ms: Number(apiP95.toFixed(2)),
          wsBroadcastP95Ms: Number(wsP95.toFixed(2)),
          wsBroadcastMaxMs: Number(wsMax.toFixed(2)),
          targets: { apiP95Under300ms: apiP95 < 300, wsP95Under2000ms: wsP95 < 2000 },
        },
        null,
        2,
      ),
    );

    if (apiP95 >= 300 || wsP95 >= 2000) {
      throw new Error('Load target exceeded');
    }
  } finally {
    for (const s of sockets) {
      s.close();
    }
    await dbClient.db.delete(auditEvents).where(eq(auditEvents.businessId, bizId));
    await dbClient.db.delete(trafficEvents).where(eq(trafficEvents.businessId, bizId));
    await dbClient.db.delete(trafficState).where(eq(trafficState.businessId, bizId));
    await dbClient.db.delete(trafficSettings).where(eq(trafficSettings.businessId, bizId));
    await dbClient.db.delete(sessions).where(eq(sessions.activeBusinessId, bizId));
    await dbClient.db.delete(memberships).where(eq(memberships.businessId, bizId));
    await dbClient.db.delete(locations).where(eq(locations.businessId, bizId));
    await dbClient.db.delete(users).where(inArray(users.id, [adminId]));
    await dbClient.db.delete(businesses).where(eq(businesses.id, bizId));
    await app.close();
    await dbClient.pool.end();
  }
}

main().catch((err) => {
  console.error('Load benchmark failed:', err);
  process.exit(1);
});
