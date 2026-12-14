import { randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  AdminOrdersListResponse,
  AdminPickupOrderDto,
  ProductDto,
  PublicPickupOrderDto,
} from '@salonlive/shared';
import { buildApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';
import { createDbClient, type DbClient } from '../../src/db/client.js';
import {
  auditEvents,
  businesses,
  employees,
  locations,
  memberships,
  pickupOrderItems,
  pickupOrders,
  products,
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

describe('Phase S2 Real-MySQL Integration: Concurrent Stock Reservation, Idempotency, Cancellation & Expiry', () => {
  const runId = randomUUID().slice(0, 8);
  const env = { ...getEnv(), NODE_ENV: 'test' as const };
  let app: FastifyInstance;
  let dbClient: DbClient;

  const bizA = randomUUID();
  const locA = randomUUID();
  const slugA = `s2-a-${runId}`;
  const adminA = randomUUID();
  const staffAUser = randomUUID();
  const staffAMem = randomUUID();

  const bizB = randomUUID();
  const locB = randomUUID();
  const slugB = `s2-b-${runId}`;
  const adminB = randomUUID();

  const passwordPlain = 'PhaseS2Pass!2026';

  let cookieAdminA = '';
  let csrfAdminA = '';
  let cookieStaffA = '';
  let cookieAdminB = '';
  let csrfAdminB = '';

  beforeAll(async () => {
    dbClient = createDbClient(env.DATABASE_URL);
    const built = await buildApp({ env, dbClient });
    app = built.app;

    const now = new Date();
    const pwHash = await hash(passwordPlain);

    await dbClient.db.transaction(async (tx) => {
      await tx.insert(businesses).values([
        {
          id: bizA,
          name: `Glow Shop ${runId}`,
          type: 'salon',
          timezone: 'Asia/Kolkata',
          currency: 'INR',
          active: true,
          createdAt: now,
        },
        {
          id: bizB,
          name: `Other Shop ${runId}`,
          type: 'salon',
          timezone: 'Asia/Kolkata',
          currency: 'INR',
          active: true,
          createdAt: now,
        },
      ]);

      await tx.insert(locations).values([
        {
          id: locA,
          businessId: bizA,
          name: 'CG Road',
          slug: slugA,
          city: 'Ahmedabad',
          areaName: 'Navrangpura',
          pincode: '380009',
          addressLine: 'Shop 9, CG Arcade',
          publicEnabled: true,
          active: true,
          createdAt: now,
        },
        {
          id: locB,
          businessId: bizB,
          name: 'Bopal',
          slug: slugB,
          publicEnabled: true,
          active: true,
          createdAt: now,
        },
      ]);

      await tx.insert(users).values([
        {
          id: adminA,
          identifier: `s2-admin-a-${runId}@test.local`,
          displayName: 'Owner A',
          passwordHash: pwHash,
          active: true,
          createdAt: now,
        },
        {
          id: staffAUser,
          identifier: `s2-staff-a-${runId}@test.local`,
          displayName: 'Staff A',
          passwordHash: pwHash,
          active: true,
          createdAt: now,
        },
        {
          id: adminB,
          identifier: `s2-admin-b-${runId}@test.local`,
          displayName: 'Owner B',
          passwordHash: pwHash,
          active: true,
          createdAt: now,
        },
      ]);

      await tx.insert(memberships).values([
        {
          id: randomUUID(),
          businessId: bizA,
          userId: adminA,
          role: 'OWNER_ADMIN',
          active: true,
          createdAt: now,
        },
        {
          id: staffAMem,
          businessId: bizA,
          userId: staffAUser,
          role: 'EMPLOYEE',
          active: true,
          createdAt: now,
        },
        {
          id: randomUUID(),
          businessId: bizB,
          userId: adminB,
          role: 'OWNER_ADMIN',
          active: true,
          createdAt: now,
        },
      ]);

      await tx.insert(employees).values({
        id: randomUUID(),
        businessId: bizA,
        locationId: locA,
        membershipId: staffAMem,
        displayName: 'Staff A',
        active: true,
        createdAt: now,
      });

      await tx.insert(trafficSettings).values([
        {
          id: randomUUID(),
          businessId: bizA,
          locationId: locA,
          resourceSingular: 'Stylist',
          resourcePlural: 'Stylists',
          staleAfterMinutes: 30,
          thresholdSettings: {},
        },
        {
          id: randomUUID(),
          businessId: bizB,
          locationId: locB,
          resourceSingular: 'Stylist',
          resourcePlural: 'Stylists',
          staleAfterMinutes: 30,
          thresholdSettings: {},
        },
      ]);

      await tx.insert(trafficState).values([
        {
          id: randomUUID(),
          businessId: bizA,
          locationId: locA,
          isOpen: true,
          crowdLevel: 'QUIET',
          waitingCount: 0,
          waitMin: 0,
          waitMax: 5,
          updatedAt: now,
          updatedBy: adminA,
          version: 1,
        },
        {
          id: randomUUID(),
          businessId: bizB,
          locationId: locB,
          isOpen: true,
          crowdLevel: 'QUIET',
          waitingCount: 0,
          waitMin: 0,
          waitMax: 5,
          updatedAt: now,
          updatedBy: adminB,
          version: 1,
        },
      ]);
    });

    const loginAdminA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: `s2-admin-a-${runId}@test.local`, password: passwordPlain },
    });
    cookieAdminA = extractCookie(loginAdminA.headers['set-cookie'], env.SESSION_COOKIE_NAME);
    csrfAdminA = loginAdminA.json().csrfToken;

    const loginStaffA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: `s2-staff-a-${runId}@test.local`, password: passwordPlain },
    });
    cookieStaffA = extractCookie(loginStaffA.headers['set-cookie'], env.SESSION_COOKIE_NAME);

    const loginAdminB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: `s2-admin-b-${runId}@test.local`, password: passwordPlain },
    });
    cookieAdminB = extractCookie(loginAdminB.headers['set-cookie'], env.SESSION_COOKIE_NAME);
    csrfAdminB = loginAdminB.json().csrfToken;
  });

  afterAll(async () => {
    await dbClient.db.delete(pickupOrderItems).where(inArray(pickupOrderItems.businessId, [bizA, bizB]));
    await dbClient.db.delete(pickupOrders).where(inArray(pickupOrders.businessId, [bizA, bizB]));
    await dbClient.db.delete(products).where(inArray(products.businessId, [bizA, bizB]));
    await dbClient.db.delete(auditEvents).where(inArray(auditEvents.businessId, [bizA, bizB]));
    await dbClient.db.delete(sessions).where(inArray(sessions.activeBusinessId, [bizA, bizB]));
    await dbClient.db.delete(trafficState).where(inArray(trafficState.businessId, [bizA, bizB]));
    await dbClient.db.delete(trafficSettings).where(inArray(trafficSettings.businessId, [bizA, bizB]));
    await dbClient.db.delete(employees).where(inArray(employees.businessId, [bizA, bizB]));
    await dbClient.db.delete(memberships).where(inArray(memberships.businessId, [bizA, bizB]));
    await dbClient.db.delete(locations).where(inArray(locations.businessId, [bizA, bizB]));
    await dbClient.db.delete(users).where(inArray(users.id, [adminA, staffAUser, adminB]));
    await dbClient.db.delete(businesses).where(inArray(businesses.id, [bizA, bizB]));
    await app.close();
  });

  it('prevents concurrent overselling of the last item with SELECT ... FOR UPDATE and enforces idempotency', async () => {
    const createProd = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { cookie: cookieAdminA, 'x-csrf-token': csrfAdminA },
      payload: {
        name: 'Last Bottle Serum',
        category: 'Hair Care',
        pricePaise: 55000,
        availableQty: 1,
        active: true,
      },
    });
    expect(createProd.statusCode).toBe(201);
    const prod = createProd.json<ProductDto>();

    const key1 = `idem-race-1-${randomUUID()}`;
    const key2 = `idem-race-2-${randomUUID()}`;

    const [r1, r2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/v1/public/shop/orders',
        payload: {
          locationSlug: slugA,
          customerName: 'Riya Patel',
          customerPhone: '9876543210',
          pickupSlotLabel: 'Today Evening',
          idempotencyKey: key1,
          items: [{ productId: prod.id, quantity: 1 }],
        },
      }),
      app.inject({
        method: 'POST',
        url: '/api/v1/public/shop/orders',
        payload: {
          locationSlug: slugA,
          customerName: 'Dev Mehta',
          customerPhone: '9876501234',
          pickupSlotLabel: 'Today Evening',
          idempotencyKey: key2,
          items: [{ productId: prod.id, quantity: 1 }],
        },
      }),
    ]);

    const codes = [r1.statusCode, r2.statusCode].sort();
    expect(codes).toEqual([201, 409]);

    const winnerRes = r1.statusCode === 201 ? r1 : r2;
    const loserRes = r1.statusCode === 409 ? r1 : r2;
    expect(loserRes.json().title).toBe('Out of Stock');

    const winnerOrder = winnerRes.json<PublicPickupOrderDto>();
    expect(winnerOrder.orderCode).toMatch(/^RM-[23456789A-Z]{5}$/);
    expect(winnerOrder.paymentMethod).toBe('PAY_AT_SHOP');
    expect(winnerOrder.fulfillmentType).toBe('SHOP_PICKUP');
    expect(winnerOrder.status).toBe('CONFIRMED');
    expect(winnerOrder.totalPaise).toBe(55000);
    expect(winnerOrder.location.areaName).toBe('Navrangpura');

    // Verify availableQty = 0 and reservedQty = 1
    const [dbProd] = await dbClient.db
      .select()
      .from(products)
      .where(eq(products.id, prod.id))
      .limit(1);
    expect(dbProd?.availableQty).toBe(0);
    expect(dbProd?.reservedQty).toBe(1);

    // Same idempotencyKey + exact payload returns 200 without duplicating or failing stock
    const winnerKey = r1.statusCode === 201 ? key1 : key2;
    const winnerName = winnerOrder.customerName;
    const winnerPhone = r1.statusCode === 201 ? '9876543210' : '9876501234';

    const retryRes = await app.inject({
      method: 'POST',
      url: '/api/v1/public/shop/orders',
      payload: {
        locationSlug: slugA,
        customerName: winnerName,
        customerPhone: winnerPhone,
        pickupSlotLabel: 'Today Evening',
        idempotencyKey: winnerKey,
        items: [{ productId: prod.id, quantity: 1 }],
      },
    });
    expect(retryRes.statusCode).toBe(200);
    expect(retryRes.json<PublicPickupOrderDto>().orderCode).toBe(winnerOrder.orderCode);

    // Same idempotencyKey with different payload returns 409
    const conflictRes = await app.inject({
      method: 'POST',
      url: '/api/v1/public/shop/orders',
      payload: {
        locationSlug: slugA,
        customerName: 'Different Person',
        customerPhone: winnerPhone,
        pickupSlotLabel: 'Tomorrow',
        idempotencyKey: winnerKey,
        items: [{ productId: prod.id, quantity: 1 }],
      },
    });
    expect(conflictRes.statusCode).toBe(409);

    // Public order lookup verifies orderCode + phoneLast4
    const lookupOk = await app.inject({
      method: 'GET',
      url: `/api/v1/public/shop/orders/lookup?orderCode=${winnerOrder.orderCode}&phoneLast4=${winnerOrder.phoneLast4}`,
    });
    expect(lookupOk.statusCode).toBe(200);
    expect(lookupOk.json<PublicPickupOrderDto>().orderCode).toBe(winnerOrder.orderCode);

    const lookupWrongPhone = await app.inject({
      method: 'GET',
      url: `/api/v1/public/shop/orders/lookup?orderCode=${winnerOrder.orderCode}&phoneLast4=9999`,
    });
    expect(lookupWrongPhone.statusCode).toBe(404);
  });

  it('handles READY -> PICKED_UP, CANCEL stock restoration, expired hold release, and tenant/role isolation', async () => {
    const createProd = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { cookie: cookieAdminA, 'x-csrf-token': csrfAdminA },
      payload: {
        name: 'Keratin Mask 200ml',
        category: 'Hair Care',
        pricePaise: 40000,
        availableQty: 5,
        active: true,
      },
    });
    const prod = createProd.json<ProductDto>();

    // Order 1 (qty 2): CONFIRMED -> READY -> PICKED_UP
    const ord1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/public/shop/orders',
      payload: {
        locationSlug: slugA,
        customerName: 'Kiran Shah',
        customerPhone: '9825011111',
        pickupSlotLabel: 'Today',
        idempotencyKey: `ord-1-${randomUUID()}`,
        items: [{ productId: prod.id, quantity: 2 }],
      },
    });
    expect(ord1Res.statusCode).toBe(201);
    const ord1 = ord1Res.json<PublicPickupOrderDto>();

    // Employee forbidden from admin orders queue
    const staffForbidden = await app.inject({
      method: 'GET',
      url: '/api/v1/orders',
      headers: { cookie: cookieStaffA },
    });
    expect(staffForbidden.statusCode).toBe(403);

    // Cross-tenant admin cannot view or patch Tenant A order
    const crossList = await app.inject({
      method: 'GET',
      url: '/api/v1/orders',
      headers: { cookie: cookieAdminB },
    });
    expect(crossList.statusCode).toBe(200);
    expect(crossList.json<AdminOrdersListResponse>().items).toHaveLength(0);

    const crossPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${ord1.id}`,
      headers: { cookie: cookieAdminB, 'x-csrf-token': csrfAdminB },
      payload: { version: 1, action: 'MARK_READY' },
    });
    expect(crossPatch.statusCode).toBe(404);

    // Mark Ready (v1 -> v2) & optimistic lock check
    const readyRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${ord1.id}`,
      headers: { cookie: cookieAdminA, 'x-csrf-token': csrfAdminA },
      payload: { version: 1, action: 'MARK_READY' },
    });
    expect(readyRes.statusCode).toBe(200);
    expect(readyRes.json<AdminPickupOrderDto>().status).toBe('READY');

    const staleRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${ord1.id}`,
      headers: { cookie: cookieAdminA, 'x-csrf-token': csrfAdminA },
      payload: { version: 1, action: 'COMPLETE_PICKUP' },
    });
    expect(staleRes.statusCode).toBe(409);

    const completeRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${ord1.id}`,
      headers: { cookie: cookieAdminA, 'x-csrf-token': csrfAdminA },
      payload: { version: 2, action: 'COMPLETE_PICKUP' },
    });
    expect(completeRes.statusCode).toBe(200);
    expect(completeRes.json<AdminPickupOrderDto>().status).toBe('PICKED_UP');

    // Stock after PICKED_UP: 5 - 2 sold = 3 available, 0 reserved
    const [afterCompleteProd] = await dbClient.db
      .select()
      .from(products)
      .where(eq(products.id, prod.id))
      .limit(1);
    expect(afterCompleteProd?.availableQty).toBe(3);
    expect(afterCompleteProd?.reservedQty).toBe(0);

    // Order 2 (qty 2): CONFIRMED -> CANCELLED restores availableQty to 3 and clears reservedQty
    const ord2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/public/shop/orders',
      payload: {
        locationSlug: slugA,
        customerName: 'Neha Joshi',
        customerPhone: '9825022222',
        pickupSlotLabel: 'Tomorrow',
        idempotencyKey: `ord-2-${randomUUID()}`,
        items: [{ productId: prod.id, quantity: 2 }],
      },
    });
    expect(ord2Res.statusCode).toBe(201);
    const ord2 = ord2Res.json<PublicPickupOrderDto>();

    const [whileHeldProd] = await dbClient.db
      .select()
      .from(products)
      .where(eq(products.id, prod.id))
      .limit(1);
    expect(whileHeldProd?.availableQty).toBe(1);
    expect(whileHeldProd?.reservedQty).toBe(2);

    const cancelRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/orders/${ord2.id}`,
      headers: { cookie: cookieAdminA, 'x-csrf-token': csrfAdminA },
      payload: { version: 1, action: 'CANCEL', reason: 'Customer changed mind' },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json<AdminPickupOrderDto>().status).toBe('CANCELLED');

    const [afterCancelProd] = await dbClient.db
      .select()
      .from(products)
      .where(eq(products.id, prod.id))
      .limit(1);
    expect(afterCancelProd?.availableQty).toBe(3);
    expect(afterCancelProd?.reservedQty).toBe(0);

    // Order 3 (qty 1): simulate past 24h expiry -> release-expired restores stock
    const ord3Res = await app.inject({
      method: 'POST',
      url: '/api/v1/public/shop/orders',
      payload: {
        locationSlug: slugA,
        customerName: 'Expired Buyer',
        customerPhone: '9825033333',
        pickupSlotLabel: 'Today',
        idempotencyKey: `ord-3-${randomUUID()}`,
        items: [{ productId: prod.id, quantity: 1 }],
      },
    });
    const ord3 = ord3Res.json<PublicPickupOrderDto>();

    await dbClient.db
      .update(pickupOrders)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(pickupOrders.id, ord3.id));

    const releaseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders/release-expired',
      headers: { cookie: cookieAdminA, 'x-csrf-token': csrfAdminA },
      payload: {},
    });
    expect(releaseRes.statusCode).toBe(200);
    expect(releaseRes.json<{ releasedCount: number; releasedOrderCodes: string[] }>()).toEqual({
      releasedCount: 1,
      releasedOrderCodes: [ord3.orderCode],
    });

    const [afterExpireProd] = await dbClient.db
      .select()
      .from(products)
      .where(eq(products.id, prod.id))
      .limit(1);
    expect(afterExpireProd?.availableQty).toBe(3);
    expect(afterExpireProd?.reservedQty).toBe(0);
  });
});
