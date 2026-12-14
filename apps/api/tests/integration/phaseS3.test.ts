import { randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  PublicMarketplaceProductsResponse,
  PublicMarketplaceSalonsResponse,
  PublicShopAreasResponse,
} from '@salonlive/shared';
import { buildApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';
import { createDbClient, type DbClient } from '../../src/db/client.js';
import {
  businesses,
  locations,
  memberships,
  products,
  trafficSettings,
  trafficState,
  users,
} from '../../src/db/schema.js';

describe('Phase S3 Real-MySQL Integration: Marketplace Areas, Filtering, Near-Me Distance & Privacy', () => {
  const runId = randomUUID().slice(0, 8);
  const env = { ...getEnv(), NODE_ENV: 'test' as const };
  let app: FastifyInstance;
  let dbClient: DbClient;

  // Tenant A: Navrangpura (closer to reference pin 23.0372, 72.5612), Open & Quiet
  const bizA = randomUUID();
  const locA = randomUUID();
  const slugA = `near-${runId}`;

  // Tenant B: Bopal (farther ~9 km), Closed
  const bizB = randomUUID();
  const locB = randomUUID();
  const slugB = `far-${runId}`;

  // Tenant C: Public disabled (should never appear)
  const bizC = randomUUID();
  const locC = randomUUID();
  const slugC = `hidden-${runId}`;

  const prodA = randomUUID();
  const prodB = randomUUID();
  const prodC = randomUUID();

  beforeAll(async () => {
    dbClient = createDbClient(env.DATABASE_URL);
    const built = await buildApp({ env, dbClient });
    app = built.app;

    const now = new Date();
    const pwHash = await hash('PhaseS3Pass!2026');

    await dbClient.db.transaction(async (tx) => {
      await tx.insert(businesses).values([
        {
          id: bizA,
          name: `NearGlow ${runId}`,
          type: 'salon',
          timezone: 'Asia/Kolkata',
          currency: 'INR',
          active: true,
          createdAt: now,
        },
        {
          id: bizB,
          name: `FarVelvet ${runId}`,
          type: 'salon',
          timezone: 'Asia/Kolkata',
          currency: 'INR',
          active: true,
          createdAt: now,
        },
        {
          id: bizC,
          name: `PrivateSalon ${runId}`,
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
          name: 'Navrangpura Branch',
          slug: slugA,
          city: 'Ahmedabad',
          areaName: `Navrangpura-${runId}`,
          pincode: '380009',
          addressLine: 'Shop 1, University Road',
          latitude: '23.037200',
          longitude: '72.561200',
          publicEnabled: true,
          active: true,
          createdAt: now,
        },
        {
          id: locB,
          businessId: bizB,
          name: 'Bopal Branch',
          slug: slugB,
          city: 'Ahmedabad',
          areaName: `Bopal-${runId}`,
          pincode: '380058',
          addressLine: 'Shop 8, South Bopal',
          latitude: '23.029800',
          longitude: '72.467000',
          publicEnabled: true,
          active: true,
          createdAt: now,
        },
        {
          id: locC,
          businessId: bizC,
          name: 'Hidden Branch',
          slug: slugC,
          city: 'Ahmedabad',
          areaName: `Hidden-${runId}`,
          pincode: '380099',
          publicEnabled: false,
          active: true,
          createdAt: now,
        },
      ]);

      const uA = randomUUID();
      await tx.insert(users).values({
        id: uA,
        identifier: `s3-owner-${runId}@test.local`,
        displayName: 'Owner S3',
        passwordHash: pwHash,
        active: true,
        createdAt: now,
      });
      await tx.insert(memberships).values({
        id: randomUUID(),
        businessId: bizA,
        userId: uA,
        role: 'OWNER_ADMIN',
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
          updatedBy: uA,
          version: 1,
        },
        {
          id: randomUUID(),
          businessId: bizB,
          locationId: locB,
          isOpen: false,
          crowdLevel: 'CLOSED',
          waitingCount: null,
          waitMin: null,
          waitMax: null,
          updatedAt: now,
          updatedBy: uA,
          version: 1,
        },
      ]);

      await tx.insert(products).values([
        {
          id: prodA,
          businessId: bizA,
          locationId: locA,
          name: `Near Serum ${runId}`,
          slug: `near-serum-${runId}`,
          category: 'Hair Care',
          brand: 'Botanica',
          pricePaise: 45000,
          availableQty: 5,
          reservedQty: 0,
          active: true,
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: prodB,
          businessId: bizB,
          locationId: locB,
          name: `Far Clay ${runId}`,
          slug: `far-clay-${runId}`,
          category: 'Styling',
          brand: 'Craft',
          pricePaise: 32000,
          availableQty: 3,
          reservedQty: 0,
          active: true,
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: prodC,
          businessId: bizC,
          locationId: locC,
          name: `Secret Item ${runId}`,
          slug: `secret-item-${runId}`,
          category: 'Hair Care',
          pricePaise: 99000,
          availableQty: 9,
          reservedQty: 0,
          active: true,
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
      ]);
    });
  });

  afterAll(async () => {
    await dbClient.db.delete(products).where(inArray(products.businessId, [bizA, bizB, bizC]));
    await dbClient.db.delete(trafficState).where(inArray(trafficState.businessId, [bizA, bizB]));
    await dbClient.db.delete(trafficSettings).where(inArray(trafficSettings.businessId, [bizA, bizB]));
    await dbClient.db.delete(memberships).where(inArray(memberships.businessId, [bizA, bizB, bizC]));
    await dbClient.db.delete(locations).where(inArray(locations.businessId, [bizA, bizB, bizC]));
    await dbClient.db.delete(businesses).where(inArray(businesses.id, [bizA, bizB, bizC]));
    await app.close();
  });

  it('lists public areas and excludes hidden/private locations', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/public/shop/areas' });
    expect(res.statusCode).toBe(200);
    const body = res.json<PublicShopAreasResponse>();

    expect(body.areas.some((a) => a.areaName === `Navrangpura-${runId}`)).toBe(true);
    expect(body.areas.some((a) => a.areaName === `Bopal-${runId}`)).toBe(true);
    expect(body.areas.some((a) => a.areaName === `Hidden-${runId}`)).toBe(false);
  });

  it('filters marketplace products by area, pincode, openNowOnly and sorts Near Me by Haversine distance', async () => {
    // Near-me query anchored near Navrangpura (23.0372, 72.5612) searching our runId
    const nearRes = await app.inject({
      method: 'GET',
      url: `/api/v1/public/shop/products?search=${runId}&lat=23.0372&lng=72.5612`,
    });
    expect(nearRes.statusCode).toBe(200);
    const nearBody = nearRes.json<PublicMarketplaceProductsResponse>();
    expect(nearBody.items).toHaveLength(2);
    expect(nearBody.items[0]!.id).toBe(prodA);
    expect(nearBody.items[0]!.distanceKm).toBe(0);
    expect(nearBody.items[0]!.salon.isOpen).toBe(true);
    expect(nearBody.items[0]!.salon.crowdLevel).toBe('QUIET');

    expect(nearBody.items[1]!.id).toBe(prodB);
    expect(nearBody.items[1]!.distanceKm!).toBeGreaterThan(8);
    expect(nearBody.items[1]!.salon.isOpen).toBe(false);
    expect(nearBody.items[1]!.salon.crowdLevel).toBe('CLOSED');

    // Open-now filter returns only open salon product
    const openRes = await app.inject({
      method: 'GET',
      url: `/api/v1/public/shop/products?search=${runId}&openNowOnly=true`,
    });
    expect(openRes.statusCode).toBe(200);
    expect(openRes.json<PublicMarketplaceProductsResponse>().items.map((i) => i.id)).toEqual([prodA]);

    // Pincode + area filter
    const pinRes = await app.inject({
      method: 'GET',
      url: `/api/v1/public/shop/products?search=${runId}&area=380058`,
    });
    expect(pinRes.statusCode).toBe(200);
    expect(pinRes.json<PublicMarketplaceProductsResponse>().items.map((i) => i.id)).toEqual([prodB]);

    // Salons directory excludes hidden location
    const salonsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/public/shop/salons?search=${runId}&lat=23.0372&lng=72.5612`,
    });
    expect(salonsRes.statusCode).toBe(200);
    const salonsBody = salonsRes.json<PublicMarketplaceSalonsResponse>();
    expect(salonsBody.items.map((s) => s.slug)).toEqual([slugA, slugB]);
    expect(salonsBody.items[0]!.activeProductsCount).toBe(1);
  });
});
