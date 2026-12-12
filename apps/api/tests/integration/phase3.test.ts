import { randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AdminTrafficViewDto, PublicTrafficDto, TrafficWsServerMessage } from '@salonlive/shared';
import { buildApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';
import { createDbClient, type DbClient } from '../../src/db/client.js';
import {
  auditEvents,
  businesses,
  locations,
  memberships,
  sessions,
  trafficEvents,
  trafficResources,
  trafficSettings,
  trafficState,
  users,
} from '../../src/db/schema.js';

function extractCookie(setCookieHeader: string | string[] | undefined, name: string): string {
  const arr = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  for (const raw of arr) {
    const first = raw.split(';')[0];
    if (first?.startsWith(`${name}=`)) return first;
  }
  throw new Error(`Cookie ${name} not found`);
}

function connectWs(url: string): Promise<{
  ws: WebSocket;
  messages: TrafficWsServerMessage[];
  waitForMessage: (predicate: (m: TrafficWsServerMessage) => boolean, timeoutMs?: number) => Promise<TrafficWsServerMessage>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: TrafficWsServerMessage[] = [];
    const waiters: { predicate: (m: TrafficWsServerMessage) => boolean; resolve: (m: TrafficWsServerMessage) => void }[] = [];

    ws.addEventListener('message', (event) => {
      const parsed = JSON.parse(String(event.data)) as TrafficWsServerMessage;
      messages.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        const w = waiters[i]!;
        if (w.predicate(parsed)) {
          waiters.splice(i, 1);
          w.resolve(parsed);
        }
      }
    });

    ws.addEventListener('open', () => {
      resolve({
        ws,
        messages,
        waitForMessage: (predicate, timeoutMs = 4000) => {
          const existing = messages.find(predicate);
          if (existing) return Promise.resolve(existing);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              rej(new Error('Timed out waiting for WebSocket message'));
            }, timeoutMs);
            waiters.push({
              predicate,
              resolve: (m) => {
                clearTimeout(timer);
                res(m);
              },
            });
          });
        },
      });
    });

    ws.addEventListener('error', (err) => {
      reject(err);
    });
  });
}

describe('Phase 3 Real-MySQL & WebSocket Integration: Decoupled Traffic, Rooms, Outbox & Privacy', () => {
  const env = { ...getEnv(), NODE_ENV: 'test' as const };
  let app: FastifyInstance;
  let dbClient: DbClient;
  let flushOutbox: () => Promise<number>;
  let wsBaseUrl: string;

  const runId = randomUUID().slice(0, 8);
  // Tenant A: generic non-salon Car Wash vertical (proves decoupling from salon modules)
  const bizA = randomUUID();
  const locA = randomUUID();
  const slugA = `wash-${runId}`;
  const adminA = randomUUID();
  // Tenant B: separate salon
  const bizB = randomUUID();
  const locB = randomUUID();
  const slugB = `salon-${runId}`;
  const adminB = randomUUID();

  const passwordPlain = 'Phase3Pass!2026';

  beforeAll(async () => {
    dbClient = createDbClient(env.DATABASE_URL);
    const built = await buildApp({ env, dbClient });
    app = built.app;
    flushOutbox = built.flushOutbox;

    const now = new Date();
    const pwHash = await hash(passwordPlain);

    await dbClient.db.transaction(async (tx) => {
      await tx.insert(businesses).values([
        { id: bizA, name: `Sparkle Car Wash ${runId}`, type: 'car_wash', timezone: 'Asia/Kolkata', currency: 'INR', active: true, createdAt: now },
        { id: bizB, name: `Velvet Salon ${runId}`, type: 'salon', timezone: 'Asia/Kolkata', currency: 'INR', active: true, createdAt: now },
      ]);
      await tx.insert(locations).values([
        { id: locA, businessId: bizA, name: 'SG Highway', slug: slugA, publicEnabled: true, active: true, createdAt: now },
        { id: locB, businessId: bizB, name: 'Prahlad Nagar', slug: slugB, publicEnabled: true, active: true, createdAt: now },
      ]);
      await tx.insert(users).values([
        { id: adminA, identifier: `p3-a-${runId}@test.local`, displayName: 'Wash Manager', passwordHash: pwHash, active: true, createdAt: now },
        { id: adminB, identifier: `p3-b-${runId}@test.local`, displayName: 'Salon Owner', passwordHash: pwHash, active: true, createdAt: now },
      ]);
      await tx.insert(memberships).values([
        { id: randomUUID(), businessId: bizA, userId: adminA, role: 'OWNER_ADMIN', active: true, createdAt: now },
        { id: randomUUID(), businessId: bizB, userId: adminB, role: 'OWNER_ADMIN', active: true, createdAt: now },
      ]);
      await tx.insert(trafficSettings).values([
        { id: randomUUID(), businessId: bizA, locationId: locA, resourceSingular: 'Wash Bay', resourcePlural: 'Wash Bays', staleAfterMinutes: 30, thresholdSettings: {} },
        { id: randomUUID(), businessId: bizB, locationId: locB, resourceSingular: 'Stylist', resourcePlural: 'Stylists', staleAfterMinutes: 30, thresholdSettings: {} },
      ]);
      await tx.insert(trafficState).values([
        { id: randomUUID(), businessId: bizA, locationId: locA, isOpen: false, crowdLevel: 'CLOSED', updatedAt: now, updatedBy: adminA, version: 1 },
        { id: randomUUID(), businessId: bizB, locationId: locB, isOpen: false, crowdLevel: 'CLOSED', updatedAt: now, updatedBy: adminB, version: 1 },
      ]);
    });

    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    wsBaseUrl = address.replace('http://', 'ws://') + '/ws/traffic';
  });

  afterAll(async () => {
    const bizIds = [bizA, bizB];
    await dbClient.db.delete(auditEvents).where(inArray(auditEvents.businessId, bizIds));
    await dbClient.db.delete(trafficEvents).where(inArray(trafficEvents.businessId, bizIds));
    await dbClient.db.delete(trafficResources).where(inArray(trafficResources.businessId, bizIds));
    await dbClient.db.delete(trafficState).where(inArray(trafficState.businessId, bizIds));
    await dbClient.db.delete(trafficSettings).where(inArray(trafficSettings.businessId, bizIds));
    await dbClient.db.delete(sessions).where(inArray(sessions.activeBusinessId, bizIds));
    await dbClient.db.delete(memberships).where(inArray(memberships.businessId, bizIds));
    await dbClient.db.delete(locations).where(inArray(locations.businessId, bizIds));
    await dbClient.db.delete(users).where(inArray(users.id, [adminA, adminB]));
    await dbClient.db.delete(businesses).where(inArray(businesses.id, bizIds));
    await app.close();
    await dbClient.pool.end();
  });

  async function loginAs(identifier: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier, password: passwordPlain },
    });
    expect(res.statusCode).toBe(200);
    return {
      cookie: extractCookie(res.headers['set-cookie'], env.SESSION_COOKIE_NAME),
      csrf: (res.json() as { csrfToken: string }).csrfToken,
    };
  }

  it('supports non-salon generic resources, WebSocket room isolation, outbox retry, closed overrides, and public disable', async () => {
    const authA = await loginAs(`p3-a-${runId}@test.local`);
    const authB = await loginAs(`p3-b-${runId}@test.local`);

    // 1. Add generic car wash bay resources without any salon services/employees
    const addBay1 = await app.inject({
      method: 'POST',
      url: `/api/v1/locations/${locA}/resources`,
      headers: { cookie: authA.cookie, 'x-csrf-token': authA.csrf },
      payload: { internalLabel: 'Bay 1 (SUV)', resourceType: 'bay', status: 'BUSY' },
    });
    expect(addBay1.statusCode).toBe(201);

    const addBay2 = await app.inject({
      method: 'POST',
      url: `/api/v1/locations/${locA}/resources`,
      headers: { cookie: authA.cookie, 'x-csrf-token': authA.csrf },
      payload: { internalLabel: 'Bay 2 (Sedan)', resourceType: 'bay', status: 'AVAILABLE' },
    });
    expect(addBay2.statusCode).toBe(201);
    const viewAfterBays = addBay2.json() as AdminTrafficViewDto;

    // Cross-tenant admin B cannot read or update locA
    const crossRead = await app.inject({
      method: 'GET',
      url: `/api/v1/locations/${locA}/traffic`,
      headers: { cookie: authB.cookie },
    });
    expect(crossRead.statusCode).toBe(404);

    // 2. Connect 2 WebSocket clients to Location A and 1 to Location B
    const clientA1 = await connectWs(wsBaseUrl);
    const clientA2 = await connectWs(wsBaseUrl);
    const clientB1 = await connectWs(wsBaseUrl);

    try {
      clientA1.ws.send(JSON.stringify({ type: 'subscribe', slug: slugA }));
      clientA2.ws.send(JSON.stringify({ type: 'subscribe', slug: slugA }));
      clientB1.ws.send(JSON.stringify({ type: 'subscribe', slug: slugB }));

      const subA1 = await clientA1.waitForMessage((m) => m.type === 'subscribed');
      await clientA2.waitForMessage((m) => m.type === 'subscribed');
      await clientB1.waitForMessage((m) => m.type === 'subscribed');

      expect(subA1.type === 'subscribed' && subA1.data.isOpen).toBe(false);

      // Reopening requires non-CLOSED crowdLevel
      const badReopen = await app.inject({
        method: 'PATCH',
        url: `/api/v1/locations/${locA}/traffic`,
        headers: { cookie: authA.cookie, 'x-csrf-token': authA.csrf },
        payload: { version: viewAfterBays.state.version, isOpen: true },
      });
      expect(badReopen.statusCode).toBe(400);

      // Open Location A as MODERATE with waitingCount: 2
      const openA = await app.inject({
        method: 'PATCH',
        url: `/api/v1/locations/${locA}/traffic`,
        headers: { cookie: authA.cookie, 'x-csrf-token': authA.csrf },
        payload: {
          version: viewAfterBays.state.version,
          isOpen: true,
          crowdLevel: 'MODERATE',
          waitingCount: 2,
          waitMin: 10,
          waitMax: 15,
        },
      });
      expect(openA.statusCode).toBe(200);
      const openAView = openA.json() as AdminTrafficViewDto;

      // Both Location A clients receive update immediately; Location B client does not!
      const pushA1 = await clientA1.waitForMessage(
        (m) => m.type === 'traffic_updated' && m.data.version === openAView.state.version,
      );
      const pushA2 = await clientA2.waitForMessage(
        (m) => m.type === 'traffic_updated' && m.data.version === openAView.state.version,
      );
      expect(pushA1.type === 'traffic_updated' && pushA1.data.resourceLabel).toBe('Wash Bay');
      expect(pushA2.type === 'traffic_updated' && pushA2.data.availableCount).toBe(1);
      expect(pushA2.type === 'traffic_updated' && pushA2.data.busyCount).toBe(1);

      // Small delay to ensure Location B did not receive Location A's broadcast
      await new Promise((r) => setTimeout(r, 100));
      expect(clientB1.messages.filter((m) => m.type === 'traffic_updated')).toHaveLength(0);

      // Public REST DTO hides internal IDs and internal resource labels
      const pubRes = await app.inject({
        method: 'GET',
        url: `/api/v1/public/locations/${slugA}/traffic`,
      });
      expect(pubRes.statusCode).toBe(200);
      expect(pubRes.headers['cache-control']).toBe('no-store');
      const pubJson = pubRes.json() as PublicTrafficDto & Record<string, unknown>;
      expect(pubJson.crowdLevel).toBe('MODERATE');
      expect(pubJson.waitingCount).toBe(2);
      expect('businessId' in pubJson).toBe(false);
      expect('locationId' in pubJson).toBe(false);
      expect(JSON.stringify(pubJson)).not.toContain('Bay 1 (SUV)');

      // Version conflict (409) when reusing old version
      const conflictUpdate = await app.inject({
        method: 'PATCH',
        url: `/api/v1/locations/${locA}/traffic`,
        headers: { cookie: authA.cookie, 'x-csrf-token': authA.csrf },
        payload: { version: viewAfterBays.state.version, crowdLevel: 'FULL' },
      });
      expect(conflictUpdate.statusCode).toBe(409);

      // Public socket rejects mutations
      clientA1.ws.send(JSON.stringify({ type: 'update_traffic', crowdLevel: 'FULL' }));
      const errMsg = await clientA1.waitForMessage((m) => m.type === 'error');
      expect(errMsg.type).toBe('error');

      // Outbox retry worker delivers unpublished traffic_events (simulates committed DB state whose immediate WS send was missed)
      const outboxVersion = openAView.state.version + 1;
      const outboxSnapshot: PublicTrafficDto = {
        ...openAView.publicPreview,
        crowdLevel: 'BUSY',
        version: outboxVersion,
      };
      const outboxEventId = randomUUID();
      await dbClient.db
        .update(trafficState)
        .set({ version: outboxVersion, crowdLevel: 'BUSY' })
        .where(eq(trafficState.locationId, locA));
      await dbClient.db.insert(trafficEvents).values({
        id: outboxEventId,
        businessId: bizA,
        locationId: locA,
        version: outboxVersion,
        safeSnapshotJson: outboxSnapshot as unknown as Record<string, unknown>,
        changedAt: new Date(),
        publishedAt: null,
      });
      const flushedCount = await flushOutbox();
      expect(flushedCount).toBeGreaterThanOrEqual(1);
      const outboxPush = await clientA1.waitForMessage(
        (m) => m.type === 'traffic_updated' && m.data.version === outboxVersion,
      );
      expect(outboxPush.type === 'traffic_updated' && outboxPush.data.crowdLevel).toBe('BUSY');

      const [evRow] = await dbClient.db
        .select({ publishedAt: trafficEvents.publishedAt })
        .from(trafficEvents)
        .where(eq(trafficEvents.id, outboxEventId))
        .limit(1);
      expect(evRow?.publishedAt).not.toBeNull();

      // Closing clears waiting & availability claims, and reopening does not restore old waiting count
      const closeRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/locations/${locA}/traffic`,
        headers: { cookie: authA.cookie, 'x-csrf-token': authA.csrf },
        payload: { version: outboxVersion, isOpen: false },
      });
      expect(closeRes.statusCode).toBe(200);
      const closedPub = (
        await app.inject({ method: 'GET', url: `/api/v1/public/locations/${slugA}/traffic` })
      ).json() as PublicTrafficDto;
      expect(closedPub.isOpen).toBe(false);
      expect(closedPub.crowdLevel).toBe('CLOSED');
      expect(closedPub.waitingCount).toBeNull();
      expect(closedPub.availableCount).toBe(0);

      const reopenRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/locations/${locA}/traffic`,
        headers: { cookie: authA.cookie, 'x-csrf-token': authA.csrf },
        payload: { version: outboxVersion + 1, isOpen: true, crowdLevel: 'QUIET' },
      });
      expect(reopenRes.statusCode).toBe(200);
      const reopenedPub = (
        await app.inject({ method: 'GET', url: `/api/v1/public/locations/${slugA}/traffic` })
      ).json() as PublicTrafficDto;
      expect(reopenedPub.crowdLevel).toBe('QUIET');
      expect(reopenedPub.waitingCount).toBeNull();

      // Disabling public access sends location_unavailable and public route returns 404
      const disableRes = await app.inject({
        method: 'PATCH',
        url: '/api/v1/business',
        headers: { cookie: authA.cookie, 'x-csrf-token': authA.csrf },
        payload: { publicEnabled: false },
      });
      expect(disableRes.statusCode).toBe(200);

      const unavailA1 = await clientA1.waitForMessage((m) => m.type === 'location_unavailable');
      expect(unavailA1.type).toBe('location_unavailable');

      const pubAfterDisable = await app.inject({
        method: 'GET',
        url: `/api/v1/public/locations/${slugA}/traffic`,
      });
      expect(pubAfterDisable.statusCode).toBe(404);
    } finally {
      clientA1.ws.close();
      clientA2.ws.close();
      clientB1.ws.close();
    }
  });
});
