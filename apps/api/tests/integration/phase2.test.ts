import { randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getBusinessLocalDate, type AdminDailyReportDto, type EmployeeDailyReportDto } from '@salonlive/shared';
import { buildApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';
import { createDbClient, type DbClient } from '../../src/db/client.js';
import {
  auditEvents,
  businessDayClosures,
  businesses,
  employees,
  employeeServiceRates,
  invitations,
  locations,
  memberships,
  serviceEntries,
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
    if (first?.startsWith(`${name}=`)) return first;
  }
  throw new Error(`Cookie ${name} not found`);
}

describe('Phase 2 Real-MySQL Integration: Entries, Snapshots, Idempotency, Closures & Reports', () => {
  const env = { ...getEnv(), NODE_ENV: 'test' as const };
  let app: FastifyInstance;
  let dbClient: DbClient;

  const runId = randomUUID().slice(0, 8);
  const bizId = randomUUID();
  const locId = randomUUID();
  const adminUserId = randomUUID();
  const empAUserId = randomUUID();
  const empBUserId = randomUUID();
  const adminMemId = randomUUID();
  const empAMemId = randomUUID();
  const empBMemId = randomUUID();
  const empAId = randomUUID();
  const empBId = randomUUID();
  const svcHaircutId = randomUUID();
  const svcBeardId = randomUUID();
  const passwordPlain = 'Phase2Pass!2026';

  beforeAll(async () => {
    dbClient = createDbClient(env.DATABASE_URL);
    const built = await buildApp({ env, dbClient });
    app = built.app;

    const now = new Date();
    const rateStart = new Date(now.getTime() - 60_000);
    const pwHash = await hash(passwordPlain);

    await dbClient.db.transaction(async (tx) => {
      await tx.insert(businesses).values({
        id: bizId,
        name: `Phase2 Salon ${runId}`,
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
        slug: `p2-${runId}`,
        publicEnabled: true,
        active: true,
        createdAt: now,
      });
      await tx.insert(users).values([
        { id: adminUserId, identifier: `p2-admin-${runId}@test.local`, displayName: 'Owner', passwordHash: pwHash, active: true, createdAt: now },
        { id: empAUserId, identifier: `p2-a-${runId}@test.local`, displayName: 'Emp A', passwordHash: pwHash, active: true, createdAt: now },
        { id: empBUserId, identifier: `p2-b-${runId}@test.local`, displayName: 'Emp B', passwordHash: pwHash, active: true, createdAt: now },
      ]);
      await tx.insert(memberships).values([
        { id: adminMemId, businessId: bizId, userId: adminUserId, role: 'OWNER_ADMIN', active: true, createdAt: now },
        { id: empAMemId, businessId: bizId, userId: empAUserId, role: 'EMPLOYEE', active: true, createdAt: now },
        { id: empBMemId, businessId: bizId, userId: empBUserId, role: 'EMPLOYEE', active: true, createdAt: now },
      ]);
      await tx.insert(employees).values([
        { id: empAId, businessId: bizId, locationId: locId, membershipId: empAMemId, displayName: 'Emp A', active: true, createdAt: now },
        { id: empBId, businessId: bizId, locationId: locId, membershipId: empBMemId, displayName: 'Emp B', active: true, createdAt: now },
      ]);
      await tx.insert(services).values([
        { id: svcHaircutId, businessId: bizId, name: 'Haircut', category: 'Hair', defaultPricePaise: 20_000, active: true, version: 1, createdAt: now },
        { id: svcBeardId, businessId: bizId, name: 'Beard Trim', category: 'Beard', defaultPricePaise: 10_000, active: true, version: 1, createdAt: now },
      ]);
      // Note: Emp B intentionally has NO rate for Beard Trim
      await tx.insert(employeeServiceRates).values([
        { id: randomUUID(), businessId: bizId, employeeId: empAId, serviceId: svcHaircutId, mode: 'FIXED', value: 8_000, effectiveFrom: rateStart, effectiveTo: null, createdAt: now },
        { id: randomUUID(), businessId: bizId, employeeId: empAId, serviceId: svcBeardId, mode: 'FIXED', value: 4_000, effectiveFrom: rateStart, effectiveTo: null, createdAt: now },
        { id: randomUUID(), businessId: bizId, employeeId: empBId, serviceId: svcHaircutId, mode: 'FIXED', value: 6_000, effectiveFrom: rateStart, effectiveTo: null, createdAt: now },
      ]);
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
        isOpen: false,
        crowdLevel: 'CLOSED',
        updatedAt: now,
        updatedBy: adminUserId,
        version: 1,
      });
    });
  });

  afterAll(async () => {
    await dbClient.db.delete(auditEvents).where(eq(auditEvents.businessId, bizId));
    await dbClient.db.delete(serviceEntries).where(eq(serviceEntries.businessId, bizId));
    await dbClient.db.delete(businessDayClosures).where(eq(businessDayClosures.businessId, bizId));
    await dbClient.db.delete(employeeServiceRates).where(eq(employeeServiceRates.businessId, bizId));
    await dbClient.db.delete(employees).where(eq(employees.businessId, bizId));
    await dbClient.db.delete(services).where(eq(services.businessId, bizId));
    await dbClient.db.delete(invitations).where(eq(invitations.businessId, bizId));
    await dbClient.db.delete(sessions).where(eq(sessions.activeBusinessId, bizId));
    await dbClient.db.delete(memberships).where(eq(memberships.businessId, bizId));
    await dbClient.db.delete(trafficState).where(eq(trafficState.businessId, bizId));
    await dbClient.db.delete(trafficSettings).where(eq(trafficSettings.businessId, bizId));
    await dbClient.db.delete(locations).where(eq(locations.businessId, bizId));
    await dbClient.db.delete(users).where(inArray(users.id, [adminUserId, empAUserId, empBUserId]));
    await dbClient.db.delete(businesses).where(eq(businesses.id, bizId));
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

  it('passes Section 6 totals, snapshots, idempotency, voiding, closures, and role scoping', async () => {
    const admin = await loginAs(`p2-admin-${runId}@test.local`);
    const empA = await loginAs(`p2-a-${runId}@test.local`);
    const empB = await loginAs(`p2-b-${runId}@test.local`);

    const todayLocal = getBusinessLocalDate(new Date(), 'Asia/Kolkata');

    // 1. Emp B blocked when logging service with missing rate
    const missingRate = await app.inject({
      method: 'POST',
      url: '/api/v1/entries',
      headers: { cookie: empB.cookie, 'x-csrf-token': empB.csrf },
      payload: { serviceId: svcBeardId, quantity: 1, idempotencyKey: 'empb-missing-rate-1' },
    });
    expect(missingRate.statusCode).toBe(400);

    // 2. Section 6 Example: A logs 5 haircuts + 2 beard trims; B logs 3 haircuts
    const keyA1 = 'emp-a-haircut-5';
    const entryA1 = await app.inject({
      method: 'POST',
      url: '/api/v1/entries',
      headers: { cookie: empA.cookie, 'x-csrf-token': empA.csrf },
      payload: { serviceId: svcHaircutId, quantity: 5, idempotencyKey: keyA1 },
    });
    expect(entryA1.statusCode).toBe(201);
    const a1Json = entryA1.json() as { id: string; totalRevenuePaise: number; totalEarningPaise: number };
    expect(a1Json.totalRevenuePaise).toBe(100_000);
    expect(a1Json.totalEarningPaise).toBe(40_000);

    // Idempotent retry returns 200 with exact same ID
    const retryA1 = await app.inject({
      method: 'POST',
      url: '/api/v1/entries',
      headers: { cookie: empA.cookie, 'x-csrf-token': empA.csrf },
      payload: { serviceId: svcHaircutId, quantity: 5, idempotencyKey: keyA1 },
    });
    expect(retryA1.statusCode).toBe(200);
    expect((retryA1.json() as { id: string }).id).toBe(a1Json.id);

    // Same key with different payload conflicts (409)
    const conflictA1 = await app.inject({
      method: 'POST',
      url: '/api/v1/entries',
      headers: { cookie: empA.cookie, 'x-csrf-token': empA.csrf },
      payload: { serviceId: svcHaircutId, quantity: 6, idempotencyKey: keyA1 },
    });
    expect(conflictA1.statusCode).toBe(409);

    const entryA2 = await app.inject({
      method: 'POST',
      url: '/api/v1/entries',
      headers: { cookie: empA.cookie, 'x-csrf-token': empA.csrf },
      payload: { serviceId: svcBeardId, quantity: 2, idempotencyKey: 'emp-a-beard-2' },
    });
    expect(entryA2.statusCode).toBe(201);

    const entryB1 = await app.inject({
      method: 'POST',
      url: '/api/v1/entries',
      headers: { cookie: empB.cookie, 'x-csrf-token': empB.csrf },
      payload: { serviceId: svcHaircutId, quantity: 3, idempotencyKey: 'emp-b-haircut-3' },
    });
    expect(entryB1.statusCode).toBe(201);
    const b1Json = entryB1.json() as { id: string; version: number };

    // 3. Verify Admin Daily Report exact totals: ₹1,800 revenue / ₹660 earnings
    const adminRepRes = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/daily?date=${todayLocal}`,
      headers: { cookie: admin.cookie },
    });
    expect(adminRepRes.statusCode).toBe(200);
    const adminRep = adminRepRes.json() as AdminDailyReportDto;
    expect(adminRep.totalRevenuePaise).toBe(180_000);
    expect(adminRep.totalEarningPaise).toBe(66_000);
    expect(adminRep.remainingBeforeExpensesPaise).toBe(114_000);
    expect(adminRep.servicesCount).toBe(10);

    // 4. Employee report only exposes own earnings (₹480 for Emp A)
    const empARepRes = await app.inject({
      method: 'GET',
      url: `/api/v1/reports/daily?date=${todayLocal}`,
      headers: { cookie: empA.cookie },
    });
    expect(empARepRes.statusCode).toBe(200);
    const empARep = empARepRes.json() as EmployeeDailyReportDto;
    expect(empARep.role).toBe('EMPLOYEE');
    expect(empARep.totalEarningPaise).toBe(48_000);
    expect('totalRevenuePaise' in empARep).toBe(false);
    expect('byEmployee' in empARep).toBe(false);

    // Emp A cannot edit Emp B's entry
    const crossEdit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/entries/${b1Json.id}`,
      headers: { cookie: empA.cookie, 'x-csrf-token': empA.csrf },
      payload: { version: b1Json.version, quantity: 10 },
    });
    expect(crossEdit.statusCode).toBe(403);

    // 5. Rate & price change does NOT alter past snapshots or totals
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/services/${svcHaircutId}`,
      headers: { cookie: admin.cookie, 'x-csrf-token': admin.csrf },
      payload: { version: 1, defaultPricePaise: 30_000 },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/v1/employees/${empAId}/rates`,
      headers: { cookie: admin.cookie, 'x-csrf-token': admin.csrf },
      payload: { items: [{ serviceId: svcHaircutId, mode: 'FIXED', value: 12_000 }] },
    });

    const afterRateChange = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/reports/daily?date=${todayLocal}`,
        headers: { cookie: admin.cookie },
      })
    ).json() as AdminDailyReportDto;
    expect(afterRateChange.totalRevenuePaise).toBe(180_000);
    expect(afterRateChange.totalEarningPaise).toBe(66_000);

    // 6. Admin adds an extra entry then voids it -> excluded from totals
    const extraRes = await app.inject({
      method: 'POST',
      url: '/api/v1/entries',
      headers: { cookie: admin.cookie, 'x-csrf-token': admin.csrf },
      payload: { employeeId: empBId, serviceId: svcHaircutId, quantity: 1, idempotencyKey: 'admin-mistake-1' },
    });
    expect(extraRes.statusCode).toBe(201);
    const extra = extraRes.json() as { id: string; version: number };

    const voidRes = await app.inject({
      method: 'POST',
      url: `/api/v1/entries/${extra.id}/void`,
      headers: { cookie: admin.cookie, 'x-csrf-token': admin.csrf },
      payload: { version: extra.version, reason: 'Duplicate manual tap' },
    });
    expect(voidRes.statusCode).toBe(200);

    const afterVoid = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/reports/daily?date=${todayLocal}`,
        headers: { cookie: admin.cookie },
      })
    ).json() as AdminDailyReportDto;
    expect(afterVoid.totalRevenuePaise).toBe(180_000);
    expect(afterVoid.totalEarningPaise).toBe(66_000);

    // 7. Close Day -> blocks employee edits/adds, requires reason for admin corrections
    const closeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/days/${todayLocal}/close`,
      headers: { cookie: admin.cookie, 'x-csrf-token': admin.csrf },
      payload: {},
    });
    expect(closeRes.statusCode).toBe(201);

    const closeAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/days/${todayLocal}/close`,
      headers: { cookie: admin.cookie, 'x-csrf-token': admin.csrf },
      payload: {},
    });
    expect(closeAgain.statusCode).toBe(409);

    const empAddAfterClose = await app.inject({
      method: 'POST',
      url: '/api/v1/entries',
      headers: { cookie: empB.cookie, 'x-csrf-token': empB.csrf },
      payload: { serviceId: svcHaircutId, quantity: 1, idempotencyKey: 'empb-after-close' },
    });
    expect(empAddAfterClose.statusCode).toBe(409);

    const empEditAfterClose = await app.inject({
      method: 'PATCH',
      url: `/api/v1/entries/${b1Json.id}`,
      headers: { cookie: empB.cookie, 'x-csrf-token': empB.csrf },
      payload: { version: b1Json.version, quantity: 4 },
    });
    expect(empEditAfterClose.statusCode).toBe(409);

    // Admin correction on closed day fails without reason (400), succeeds with reason (200), fails on stale version (409)
    const adminNoReason = await app.inject({
      method: 'PATCH',
      url: `/api/v1/entries/${b1Json.id}`,
      headers: { cookie: admin.cookie, 'x-csrf-token': admin.csrf },
      payload: { version: b1Json.version, quantity: 4 },
    });
    expect(adminNoReason.statusCode).toBe(400);

    const adminWithReason = await app.inject({
      method: 'PATCH',
      url: `/api/v1/entries/${b1Json.id}`,
      headers: { cookie: admin.cookie, 'x-csrf-token': admin.csrf },
      payload: { version: b1Json.version, quantity: 4, reason: 'Forgot 1 haircut before closing' },
    });
    expect(adminWithReason.statusCode).toBe(200);

    const staleEdit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/entries/${b1Json.id}`,
      headers: { cookie: admin.cookie, 'x-csrf-token': admin.csrf },
      payload: { version: b1Json.version, quantity: 5, reason: 'Stale test' },
    });
    expect(staleEdit.statusCode).toBe(409);
  });
});
