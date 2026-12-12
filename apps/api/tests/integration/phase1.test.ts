import { randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';
import { createDbClient, type DbClient } from '../../src/db/client.js';
import {
  auditEvents,
  businesses,
  employees,
  employeeServiceRates,
  invitations,
  locations,
  memberships,
  services,
  sessions,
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
    if (first?.startsWith(`${name}=`)) {
      return first;
    }
  }
  throw new Error(`Cookie ${name} not found in Set-Cookie header`);
}

describe('Phase 1 Real-MySQL Integration: Auth, Tenant Isolation, Services & Rates', () => {
  const env = { ...getEnv(), NODE_ENV: 'test' as const };
  let app: FastifyInstance;
  let dbClient: DbClient;

  const runId = randomUUID().slice(0, 8);
  const bizA = randomUUID();
  const bizB = randomUUID();
  const locA = randomUUID();
  const locB = randomUUID();
  const adminUserA = randomUUID();
  const adminUserB = randomUUID();
  const memA = randomUUID();
  const memB = randomUUID();
  const createdUserIds: string[] = [adminUserA, adminUserB];

  const passwordPlain = 'TestPass!2026';

  beforeAll(async () => {
    dbClient = createDbClient(env.DATABASE_URL);
    const built = await buildApp({ env, dbClient });
    app = built.app;

    const now = new Date();
    const pwHash = await hash(passwordPlain);

    await dbClient.db.transaction(async (tx) => {
      await tx.insert(businesses).values([
        { id: bizA, name: `Test Salon A ${runId}`, type: 'salon', timezone: 'Asia/Kolkata', currency: 'INR', active: true, createdAt: now },
        { id: bizB, name: `Test Salon B ${runId}`, type: 'salon', timezone: 'Asia/Kolkata', currency: 'INR', active: true, createdAt: now },
      ]);
      await tx.insert(locations).values([
        { id: locA, businessId: bizA, name: 'Branch A', slug: `test-a-${runId}`, publicEnabled: true, active: true, createdAt: now },
        { id: locB, businessId: bizB, name: 'Branch B', slug: `test-b-${runId}`, publicEnabled: true, active: true, createdAt: now },
      ]);
      await tx.insert(users).values([
        { id: adminUserA, identifier: `admin-a-${runId}@test.local`, displayName: 'Admin A', passwordHash: pwHash, active: true, createdAt: now },
        { id: adminUserB, identifier: `admin-b-${runId}@test.local`, displayName: 'Admin B', passwordHash: pwHash, active: true, createdAt: now },
      ]);
      await tx.insert(memberships).values([
        { id: memA, businessId: bizA, userId: adminUserA, role: 'OWNER_ADMIN', active: true, createdAt: now },
        { id: memB, businessId: bizB, userId: adminUserB, role: 'OWNER_ADMIN', active: true, createdAt: now },
      ]);
      await tx.insert(trafficSettings).values([
        { id: randomUUID(), businessId: bizA, locationId: locA, resourceSingular: 'Stylist', resourcePlural: 'Stylists', staleAfterMinutes: 30, thresholdSettings: {} },
        { id: randomUUID(), businessId: bizB, locationId: locB, resourceSingular: 'Stylist', resourcePlural: 'Stylists', staleAfterMinutes: 30, thresholdSettings: {} },
      ]);
      await tx.insert(trafficState).values([
        { id: randomUUID(), businessId: bizA, locationId: locA, isOpen: false, crowdLevel: 'CLOSED', updatedAt: now, updatedBy: adminUserA, version: 1 },
        { id: randomUUID(), businessId: bizB, locationId: locB, isOpen: false, crowdLevel: 'CLOSED', updatedAt: now, updatedBy: adminUserB, version: 1 },
      ]);
    });
  });

  afterAll(async () => {
    const bizIds = [bizA, bizB];
    await dbClient.db.delete(auditEvents).where(inArray(auditEvents.businessId, bizIds));
    await dbClient.db.delete(employeeServiceRates).where(inArray(employeeServiceRates.businessId, bizIds));
    await dbClient.db.delete(employees).where(inArray(employees.businessId, bizIds));
    await dbClient.db.delete(services).where(inArray(services.businessId, bizIds));
    await dbClient.db.delete(invitations).where(inArray(invitations.businessId, bizIds));
    await dbClient.db.delete(sessions).where(inArray(sessions.activeBusinessId, bizIds));
    await dbClient.db.delete(memberships).where(inArray(memberships.businessId, bizIds));
    await dbClient.db.delete(trafficState).where(inArray(trafficState.businessId, bizIds));
    await dbClient.db.delete(trafficSettings).where(inArray(trafficSettings.businessId, bizIds));
    await dbClient.db.delete(locations).where(inArray(locations.businessId, bizIds));
    await dbClient.db.delete(users).where(inArray(users.id, createdUserIds));
    await dbClient.db.delete(businesses).where(inArray(businesses.id, bizIds));
    await app.close();
    await dbClient.pool.end();
  });

  it('enforces cookies, CSRF, tenant isolation, instant session revocation, version conflicts, and non-overlapping rates', async () => {
    // 1. Login as Admin A
    const loginA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: `admin-a-${runId}@test.local`, password: passwordPlain },
    });
    expect(loginA.statusCode).toBe(200);
    const setCookieHeader = loginA.headers['set-cookie'];
    const rawSetCookie = Array.isArray(setCookieHeader) ? setCookieHeader.join(';') : String(setCookieHeader);
    expect(rawSetCookie).toContain('HttpOnly');
    expect(rawSetCookie).toContain('SameSite=Lax');

    const cookieA = extractCookie(setCookieHeader, env.SESSION_COOKIE_NAME);
    const csrfA = (loginA.json() as { csrfToken: string }).csrfToken;

    // 2. Rejects mutation missing CSRF token
    const missingCsrf = await app.inject({
      method: 'POST',
      url: '/api/v1/services',
      headers: { cookie: cookieA },
      payload: { name: 'No CSRF Cut', category: 'Hair', defaultPricePaise: 20_000 },
    });
    expect(missingCsrf.statusCode).toBe(403);

    // 3. Admin A creates a service
    const createSvc = await app.inject({
      method: 'POST',
      url: '/api/v1/services',
      headers: { cookie: cookieA, 'x-csrf-token': csrfA },
      payload: { name: 'Signature Haircut', category: 'Hair', defaultPricePaise: 20_000 },
    });
    expect(createSvc.statusCode).toBe(201);
    const svcA = createSvc.json() as { id: string; version: number };

    // 4. Optimistic version conflict on PATCH /services/:id
    const updateOk = await app.inject({
      method: 'PATCH',
      url: `/api/v1/services/${svcA.id}`,
      headers: { cookie: cookieA, 'x-csrf-token': csrfA },
      payload: { version: 1, defaultPricePaise: 25_000 },
    });
    expect(updateOk.statusCode).toBe(200);

    const stalePatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/services/${svcA.id}`,
      headers: { cookie: cookieA, 'x-csrf-token': csrfA },
      payload: { version: 1, defaultPricePaise: 30_000 },
    });
    expect(stalePatch.statusCode).toBe(409);

    // 5. Admin A creates Employee A and receives one-time invite URL
    const createEmp = await app.inject({
      method: 'POST',
      url: '/api/v1/employees',
      headers: { cookie: cookieA, 'x-csrf-token': csrfA },
      payload: { displayName: 'Rohan', identifier: `rohan-${runId}@test.local` },
    });
    expect(createEmp.statusCode).toBe(201);
    const empBody = createEmp.json() as { employee: { id: string }; inviteUrl: string };
    const empAId = empBody.employee.id;

    // Track user ID for cleanup
    const [rohanUser] = await dbClient.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.identifier, `rohan-${runId}@test.local`))
      .limit(1);
    if (rohanUser) createdUserIds.push(rohanUser.id);

    // 6. Set rates: reject fixed pay > service price without confirmation, then confirm & update
    const rejectHighPay = await app.inject({
      method: 'PUT',
      url: `/api/v1/employees/${empAId}/rates`,
      headers: { cookie: cookieA, 'x-csrf-token': csrfA },
      payload: { items: [{ serviceId: svcA.id, mode: 'FIXED', value: 30_000 }] },
    });
    expect(rejectHighPay.statusCode).toBe(400);

    const setRate1 = await app.inject({
      method: 'PUT',
      url: `/api/v1/employees/${empAId}/rates`,
      headers: { cookie: cookieA, 'x-csrf-token': csrfA },
      payload: { items: [{ serviceId: svcA.id, mode: 'FIXED', value: 8_000 }] },
    });
    expect(setRate1.statusCode).toBe(200);

    const setRate2 = await app.inject({
      method: 'PUT',
      url: `/api/v1/employees/${empAId}/rates`,
      headers: { cookie: cookieA, 'x-csrf-token': csrfA },
      payload: { items: [{ serviceId: svcA.id, mode: 'PERCENT', value: 4_000 }] },
    });
    expect(setRate2.statusCode).toBe(200);

    const rateHistory = await dbClient.db
      .select()
      .from(employeeServiceRates)
      .where(
        and(
          eq(employeeServiceRates.businessId, bizA),
          eq(employeeServiceRates.employeeId, empAId),
          eq(employeeServiceRates.serviceId, svcA.id),
        ),
      );
    expect(rateHistory).toHaveLength(2);
    const openRates = rateHistory.filter((r) => r.effectiveTo === null);
    const closedRates = rateHistory.filter((r) => r.effectiveTo !== null);
    expect(openRates).toHaveLength(1);
    expect(closedRates).toHaveLength(1);

    // 7. Tenant B cannot read or mutate Tenant A's records by guessed IDs
    const loginB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: `admin-b-${runId}@test.local`, password: passwordPlain },
    });
    expect(loginB.statusCode).toBe(200);
    const cookieB = extractCookie(loginB.headers['set-cookie'], env.SESSION_COOKIE_NAME);
    const csrfB = (loginB.json() as { csrfToken: string }).csrfToken;

    const crossListServices = await app.inject({
      method: 'GET',
      url: '/api/v1/services',
      headers: { cookie: cookieB },
    });
    expect(crossListServices.statusCode).toBe(200);
    expect((crossListServices.json() as { items: unknown[] }).items).toHaveLength(0);

    const crossPatchService = await app.inject({
      method: 'PATCH',
      url: `/api/v1/services/${svcA.id}`,
      headers: { cookie: cookieB, 'x-csrf-token': csrfB },
      payload: { version: 2, name: 'Hijacked' },
    });
    expect(crossPatchService.statusCode).toBe(404);

    const crossGetRates = await app.inject({
      method: 'GET',
      url: `/api/v1/employees/${empAId}/rates`,
      headers: { cookie: cookieB },
    });
    expect(crossGetRates.statusCode).toBe(404);

    // 8. Employee accepts invite, logs in, and is blocked from admin endpoints
    const inviteToken = new URL(empBody.inviteUrl).searchParams.get('token');
    expect(inviteToken).toBeTruthy();

    const acceptRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      payload: { token: inviteToken, newPassword: 'StaffPassword!99' },
    });
    expect(acceptRes.statusCode).toBe(200);

    // Replay of one-time invite fails
    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/invitations/accept',
      payload: { token: inviteToken, newPassword: 'StaffPassword!99' },
    });
    expect(replayRes.statusCode).toBe(400);

    const empLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: `rohan-${runId}@test.local`, password: 'StaffPassword!99' },
    });
    expect(empLogin.statusCode).toBe(200);
    const empCookie = extractCookie(empLogin.headers['set-cookie'], env.SESSION_COOKIE_NAME);

    const empMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: empCookie },
    });
    expect(empMe.statusCode).toBe(200);

    const empAdminForbidden = await app.inject({
      method: 'GET',
      url: '/api/v1/services',
      headers: { cookie: empCookie },
    });
    expect(empAdminForbidden.statusCode).toBe(403);

    // 9. Deactivating employee immediately revokes their active DB session
    const deactivate = await app.inject({
      method: 'PATCH',
      url: `/api/v1/employees/${empAId}`,
      headers: { cookie: cookieA, 'x-csrf-token': csrfA },
      payload: { active: false },
    });
    expect(deactivate.statusCode).toBe(200);

    const empMeAfterDisable = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: empCookie },
    });
    expect(empMeAfterDisable.statusCode).toBe(401);
  });
});
