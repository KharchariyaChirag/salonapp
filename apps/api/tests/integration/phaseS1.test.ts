import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { hash } from '@node-rs/argon2';
import { inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  BusinessSummaryDto,
  ProductDto,
  PublicBrandingDto,
  PublicLocationProductsResponse,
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

// Minimal valid 1x1 PNG buffer (magic bytes + IHDR + IDAT + IEND)
const VALID_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

describe('Phase S1 Real-MySQL Integration: Location Areas, Products Catalog, Uploads & Public Showcase', () => {
  const runId = randomUUID().slice(0, 8);
  const uploadDir = resolve(tmpdir(), `salonlive-test-uploads-${runId}`);
  const env = { ...getEnv(), NODE_ENV: 'test' as const, UPLOAD_DIR: uploadDir };
  let app: FastifyInstance;
  let dbClient: DbClient;

  const bizA = randomUUID();
  const locA = randomUUID();
  const slugA = `shop-a-${runId}`;
  const adminA = randomUUID();
  const staffAUser = randomUUID();
  const staffAMem = randomUUID();
  const staffAEmp = randomUUID();

  const bizB = randomUUID();
  const locB = randomUUID();
  const slugB = `shop-b-${runId}`;
  const adminB = randomUUID();

  const passwordPlain = 'PhaseS1Pass!2026';

  let cookieAdminA = '';
  let csrfAdminA = '';
  let cookieStaffA = '';
  let csrfStaffA = '';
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
          name: `Glow Salon ${runId}`,
          type: 'salon',
          timezone: 'Asia/Kolkata',
          currency: 'INR',
          active: true,
          createdAt: now,
        },
        {
          id: bizB,
          name: `Velvet Salon ${runId}`,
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
          name: 'Main Branch',
          slug: slugA,
          publicEnabled: true,
          active: true,
          createdAt: now,
        },
        {
          id: locB,
          businessId: bizB,
          name: 'West Branch',
          slug: slugB,
          publicEnabled: true,
          active: true,
          createdAt: now,
        },
      ]);

      await tx.insert(users).values([
        {
          id: adminA,
          identifier: `s1-admin-a-${runId}@test.local`,
          displayName: 'Admin A',
          passwordHash: pwHash,
          active: true,
          createdAt: now,
        },
        {
          id: staffAUser,
          identifier: `s1-staff-a-${runId}@test.local`,
          displayName: 'Staff A',
          passwordHash: pwHash,
          active: true,
          createdAt: now,
        },
        {
          id: adminB,
          identifier: `s1-admin-b-${runId}@test.local`,
          displayName: 'Admin B',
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
        id: staffAEmp,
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
          crowdLevel: 'MODERATE',
          waitingCount: 1,
          waitMin: 10,
          waitMax: 15,
          updatedAt: now,
          updatedBy: adminB,
          version: 1,
        },
      ]);
    });

    const loginAdminA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: `s1-admin-a-${runId}@test.local`, password: passwordPlain },
    });
    cookieAdminA = extractCookie(loginAdminA.headers['set-cookie'], env.SESSION_COOKIE_NAME);
    csrfAdminA = loginAdminA.json().csrfToken;

    const loginStaffA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: `s1-staff-a-${runId}@test.local`, password: passwordPlain },
    });
    cookieStaffA = extractCookie(loginStaffA.headers['set-cookie'], env.SESSION_COOKIE_NAME);
    csrfStaffA = loginStaffA.json().csrfToken;

    const loginAdminB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: `s1-admin-b-${runId}@test.local`, password: passwordPlain },
    });
    cookieAdminB = extractCookie(loginAdminB.headers['set-cookie'], env.SESSION_COOKIE_NAME);
    csrfAdminB = loginAdminB.json().csrfToken;
  });

  afterAll(async () => {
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
    await rm(uploadDir, { recursive: true, force: true });
  });

  it('updates and exposes salon area metadata on business & public branding endpoints', async () => {
    const halfCoordRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/business',
      headers: { cookie: cookieAdminA, 'x-csrf-token': csrfAdminA },
      payload: { latitude: 23.0372 },
    });
    expect(halfCoordRes.statusCode).toBe(400);

    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/business',
      headers: { cookie: cookieAdminA, 'x-csrf-token': csrfAdminA },
      payload: {
        city: 'Ahmedabad',
        areaName: 'Navrangpura',
        pincode: '380009',
        addressLine: 'Shop 4, Emerald Arcade',
        latitude: 23.0372,
        longitude: 72.5612,
      },
    });
    expect(patchRes.statusCode).toBe(200);

    const bizRes = await app.inject({
      method: 'GET',
      url: '/api/v1/business',
      headers: { cookie: cookieAdminA },
    });
    expect(bizRes.statusCode).toBe(200);
    const bizBody = bizRes.json<BusinessSummaryDto>();
    expect(bizBody.location.city).toBe('Ahmedabad');
    expect(bizBody.location.areaName).toBe('Navrangpura');
    expect(bizBody.location.pincode).toBe('380009');
    expect(bizBody.location.latitude).toBeCloseTo(23.0372, 4);
    expect(bizBody.location.longitude).toBeCloseTo(72.5612, 4);

    const brandingRes = await app.inject({
      method: 'GET',
      url: `/api/v1/public/locations/${slugA}/branding`,
    });
    expect(brandingRes.statusCode).toBe(200);
    const branding = brandingRes.json<PublicBrandingDto>();
    expect(branding.city).toBe('Ahmedabad');
    expect(branding.areaName).toBe('Navrangpura');
    expect(branding.pincode).toBe('380009');
    expect(branding.addressLine).toBe('Shop 4, Emerald Arcade');
  });

  it('validates product image uploads with magic bytes and serves static files safely', async () => {
    const spoofedRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/upload-image',
      headers: {
        cookie: cookieAdminA,
        'x-csrf-token': csrfAdminA,
        'content-type': 'image/png',
      },
      payload: Buffer.from('not actually a png image'),
    });
    expect(spoofedRes.statusCode).toBe(400);

    const staffUploadRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/upload-image',
      headers: {
        cookie: cookieStaffA,
        'x-csrf-token': csrfStaffA,
        'content-type': 'image/png',
      },
      payload: VALID_PNG_BYTES,
    });
    expect(staffUploadRes.statusCode).toBe(403);

    const uploadRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/upload-image',
      headers: {
        cookie: cookieAdminA,
        'x-csrf-token': csrfAdminA,
        'content-type': 'image/png',
      },
      payload: VALID_PNG_BYTES,
    });
    expect(uploadRes.statusCode).toBe(201);
    const { imageUrl } = uploadRes.json<{ imageUrl: string }>();
    expect(imageUrl).toMatch(/^\/uploads\/products\/[0-9a-f-]+\.png$/);

    const fetchImgRes = await app.inject({
      method: 'GET',
      url: imageUrl,
    });
    expect(fetchImgRes.statusCode).toBe(200);
    expect(fetchImgRes.headers['content-type']).toBe('image/png');
    expect(fetchImgRes.headers['x-content-type-options']).toBe('nosniff');
    expect(fetchImgRes.rawPayload).toEqual(VALID_PNG_BYTES);

    const badPathRes = await app.inject({
      method: 'GET',
      url: '/uploads/products/not-a-uuid.png',
    });
    expect(badPathRes.statusCode).toBe(400);
  });

  it('enforces product CRUD, optimistic version locking, tenant isolation, and public catalog filtering', async () => {
    const uploadRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products/upload-image',
      headers: {
        cookie: cookieAdminA,
        'x-csrf-token': csrfAdminA,
        'content-type': 'image/png',
      },
      payload: VALID_PNG_BYTES,
    });
    const { imageUrl } = uploadRes.json<{ imageUrl: string }>();

    const staffCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { cookie: cookieStaffA, 'x-csrf-token': csrfStaffA },
      payload: { name: 'Blocked Serum', pricePaise: 25000, availableQty: 2 },
    });
    expect(staffCreate.statusCode).toBe(403);

    const createActive = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { cookie: cookieAdminA, 'x-csrf-token': csrfAdminA },
      payload: {
        name: 'Argan Hair Serum',
        category: 'Hair Care',
        brand: 'Botanica',
        description: 'Anti-frizz shine serum',
        imageUrl,
        pricePaise: 49900,
        availableQty: 4,
        active: true,
      },
    });
    expect(createActive.statusCode).toBe(201);
    const prod1 = createActive.json<ProductDto>();
    expect(prod1.version).toBe(1);
    expect(prod1.reservedQty).toBe(0);

    const createPaused = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { cookie: cookieAdminA, 'x-csrf-token': csrfAdminA },
      payload: {
        name: 'Hidden Paused Wax',
        category: 'Styling',
        pricePaise: 29900,
        availableQty: 3,
        active: false,
      },
    });
    expect(createPaused.statusCode).toBe(201);

    // Quick stock adjust + optimistic version check
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${prod1.id}`,
      headers: { cookie: cookieAdminA, 'x-csrf-token': csrfAdminA },
      payload: { version: 1, adjustAvailableQty: 2 },
    });
    expect(patchRes.statusCode).toBe(200);
    const updatedProd1 = patchRes.json<ProductDto>();
    expect(updatedProd1.availableQty).toBe(6);
    expect(updatedProd1.version).toBe(2);

    const stalePatchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${prod1.id}`,
      headers: { cookie: cookieAdminA, 'x-csrf-token': csrfAdminA },
      payload: { version: 1, pricePaise: 10000 },
    });
    expect(stalePatchRes.statusCode).toBe(409);

    // Cross-tenant isolation: Tenant B cannot read or update Tenant A products
    const listB = await app.inject({
      method: 'GET',
      url: '/api/v1/products',
      headers: { cookie: cookieAdminB },
    });
    expect(listB.statusCode).toBe(200);
    expect(listB.json().items).toHaveLength(0);

    const crossPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${prod1.id}`,
      headers: { cookie: cookieAdminB, 'x-csrf-token': csrfAdminB },
      payload: { version: 2, pricePaise: 100 },
    });
    expect(crossPatch.statusCode).toBe(404);

    // Anonymous public catalog shows only active products without internal fields
    const pubRes = await app.inject({
      method: 'GET',
      url: `/api/v1/public/locations/${slugA}/products`,
    });
    expect(pubRes.statusCode).toBe(200);
    const pubBody = pubRes.json<PublicLocationProductsResponse>();
    expect(pubBody.location.areaName).toBe('Navrangpura');
    expect(pubBody.items).toHaveLength(1);
    expect(pubBody.items[0]!.name).toBe('Argan Hair Serum');
    expect(pubBody.items[0]!.availableQty).toBe(6);
    expect(pubBody.items[0]!.inStock).toBe(true);
    expect('reservedQty' in pubBody.items[0]!).toBe(false);
    expect('businessId' in pubBody.items[0]!).toBe(false);
  });
});
