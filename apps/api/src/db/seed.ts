import { hash } from '@node-rs/argon2';
import { sql } from 'drizzle-orm';
import { getEnv } from '../config/env.js';
import { createDbClient } from './client.js';
import {
  businesses,
  employees,
  employeeServiceRates,
  locations,
  memberships,
  products,
  services,
  trafficResources,
  trafficSettings,
  trafficState,
  users,
} from './schema.js';

/**
 * Development-only seed script. Uses fictional demo data and refuses to run in production.
 */
async function main() {
  const env = getEnv();
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing to run development seed in production.');
  }
  const seedPassword = env.DEV_SEED_PASSWORD;
  if (!seedPassword || seedPassword.length < 10) {
    throw new Error('Set DEV_SEED_PASSWORD (>= 10 chars) in .env before running db:seed.');
  }

  const { pool, db } = createDbClient(env.DATABASE_URL);
  const now = new Date();
  const passwordHash = await hash(seedPassword);

  const ids = {
    business: '11111111-1111-4111-8111-111111111111',
    location: '22222222-2222-4222-8222-222222222222',
    adminUser: '33333333-3333-4333-8333-333333333331',
    staffUserA: '33333333-3333-4333-8333-333333333332',
    staffUserB: '33333333-3333-4333-8333-333333333333',
    adminMembership: '44444444-4444-4444-8444-444444444441',
    staffMembershipA: '44444444-4444-4444-8444-444444444442',
    staffMembershipB: '44444444-4444-4444-8444-444444444443',
    employeeA: '55555555-5555-4555-8555-555555555551',
    employeeB: '55555555-5555-4555-8555-555555555552',
    serviceHaircut: '66666666-6666-4666-8666-666666666661',
    serviceBeard: '66666666-6666-4666-8666-666666666662',
    rateAHaircut: '77777777-7777-4777-8777-777777777771',
    rateABeard: '77777777-7777-4777-8777-777777777772',
    rateBHaircut: '77777777-7777-4777-8777-777777777773',
    resourceA: '88888888-8888-4888-8888-888888888881',
    resourceB: '88888888-8888-4888-8888-888888888882',
    trafficSettings: '99999999-9999-4999-8999-999999999991',
    trafficState: '99999999-9999-4999-8999-999999999992',
  };

  try {
    await db.transaction(async (tx) => {
      await tx
        .insert(businesses)
        .values({
          id: ids.business,
          name: 'Emerald Studio (Dev Demo)',
          type: 'salon',
          timezone: 'Asia/Kolkata',
          currency: 'INR',
          active: true,
          createdAt: now,
        })
        .onDuplicateKeyUpdate({ set: { name: 'Emerald Studio (Dev Demo)' } });

      await tx
        .insert(locations)
        .values({
          id: ids.location,
          businessId: ids.business,
          name: 'Navrangpura Main',
          slug: 'emerald-demo',
          city: 'Ahmedabad',
          areaName: 'Navrangpura',
          pincode: '380009',
          addressLine: 'Shop 4, Emerald Arcade, Near Commerce Six Road',
          latitude: '23.037200',
          longitude: '72.561200',
          publicEnabled: true,
          active: true,
          createdAt: now,
        })
        .onDuplicateKeyUpdate({
          set: {
            name: 'Navrangpura Main',
            city: 'Ahmedabad',
            areaName: 'Navrangpura',
            pincode: '380009',
          },
        });

      await tx
        .insert(users)
        .values([
          {
            id: ids.adminUser,
            identifier: 'owner@emerald-demo.local',
            displayName: 'Meera (Demo Owner)',
            passwordHash,
            active: true,
            createdAt: now,
          },
          {
            id: ids.staffUserA,
            identifier: 'aarav@emerald-demo.local',
            displayName: 'Aarav (Demo Stylist)',
            passwordHash,
            active: true,
            createdAt: now,
          },
          {
            id: ids.staffUserB,
            identifier: 'kiran@emerald-demo.local',
            displayName: 'Kiran (Demo Stylist)',
            passwordHash,
            active: true,
            createdAt: now,
          },
        ])
        .onDuplicateKeyUpdate({ set: { active: true } });

      await tx
        .insert(memberships)
        .values([
          {
            id: ids.adminMembership,
            businessId: ids.business,
            userId: ids.adminUser,
            role: 'OWNER_ADMIN',
            active: true,
            createdAt: now,
          },
          {
            id: ids.staffMembershipA,
            businessId: ids.business,
            userId: ids.staffUserA,
            role: 'EMPLOYEE',
            active: true,
            createdAt: now,
          },
          {
            id: ids.staffMembershipB,
            businessId: ids.business,
            userId: ids.staffUserB,
            role: 'EMPLOYEE',
            active: true,
            createdAt: now,
          },
        ])
        .onDuplicateKeyUpdate({ set: { active: true } });

      await tx
        .insert(employees)
        .values([
          {
            id: ids.employeeA,
            businessId: ids.business,
            locationId: ids.location,
            membershipId: ids.staffMembershipA,
            displayName: 'Aarav',
            active: true,
            createdAt: now,
          },
          {
            id: ids.employeeB,
            businessId: ids.business,
            locationId: ids.location,
            membershipId: ids.staffMembershipB,
            displayName: 'Kiran',
            active: true,
            createdAt: now,
          },
        ])
        .onDuplicateKeyUpdate({ set: { active: true } });

      await tx
        .insert(services)
        .values([
          {
            id: ids.serviceHaircut,
            businessId: ids.business,
            name: 'Haircut & Styling',
            category: 'Hair',
            defaultPricePaise: 20_000,
            active: true,
            version: 1,
            createdAt: now,
          },
          {
            id: ids.serviceBeard,
            businessId: ids.business,
            name: 'Beard Trim',
            category: 'Beard',
            defaultPricePaise: 10_000,
            active: true,
            version: 1,
            createdAt: now,
          },
        ])
        .onDuplicateKeyUpdate({ set: { active: true } });

      await tx
        .insert(employeeServiceRates)
        .values([
          {
            id: ids.rateAHaircut,
            businessId: ids.business,
            employeeId: ids.employeeA,
            serviceId: ids.serviceHaircut,
            mode: 'FIXED',
            value: 8_000,
            effectiveFrom: now,
            effectiveTo: null,
            createdAt: now,
          },
          {
            id: ids.rateABeard,
            businessId: ids.business,
            employeeId: ids.employeeA,
            serviceId: ids.serviceBeard,
            mode: 'FIXED',
            value: 4_000,
            effectiveFrom: now,
            effectiveTo: null,
            createdAt: now,
          },
          {
            id: ids.rateBHaircut,
            businessId: ids.business,
            employeeId: ids.employeeB,
            serviceId: ids.serviceHaircut,
            mode: 'FIXED',
            value: 6_000,
            effectiveFrom: now,
            effectiveTo: null,
            createdAt: now,
          },
        ])
        .onDuplicateKeyUpdate({ set: { id: sql`id` } });

      await tx
        .insert(trafficSettings)
        .values({
          id: ids.trafficSettings,
          businessId: ids.business,
          locationId: ids.location,
          resourceSingular: 'Stylist',
          resourcePlural: 'Stylists',
          staleAfterMinutes: 30,
          thresholdSettings: {},
        })
        .onDuplicateKeyUpdate({ set: { staleAfterMinutes: 30 } });

      await tx
        .insert(trafficResources)
        .values([
          {
            id: ids.resourceA,
            businessId: ids.business,
            locationId: ids.location,
            resourceType: 'staff',
            internalLabel: 'Chair 1 (Aarav)',
            employeeId: ids.employeeA,
            active: true,
            status: 'AVAILABLE',
            updatedAt: now,
          },
          {
            id: ids.resourceB,
            businessId: ids.business,
            locationId: ids.location,
            resourceType: 'staff',
            internalLabel: 'Chair 2 (Kiran)',
            employeeId: ids.employeeB,
            active: true,
            status: 'BUSY',
            updatedAt: now,
          },
        ])
        .onDuplicateKeyUpdate({ set: { active: true } });

      await tx
        .insert(trafficState)
        .values({
          id: ids.trafficState,
          businessId: ids.business,
          locationId: ids.location,
          isOpen: true,
          crowdLevel: 'QUIET',
          waitingCount: 0,
          waitMin: 0,
          waitMax: 5,
          updatedAt: now,
          updatedBy: ids.adminUser,
          version: 1,
        })
        .onDuplicateKeyUpdate({ set: { isOpen: true } });

      await tx
        .insert(products)
        .values([
          {
            id: 'aaaa1111-1111-4111-8111-111111111111',
            businessId: ids.business,
            locationId: ids.location,
            name: 'Argan Smooth Hair Serum 100ml',
            slug: 'argan-smooth-hair-serum-100ml',
            category: 'Hair Care',
            brand: 'Botanica Salon',
            description: 'Lightweight anti-frizz daily serum recommended by our stylists.',
            imageUrl: null,
            pricePaise: 49_900,
            availableQty: 8,
            reservedQty: 0,
            active: true,
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 'aaaa2222-2222-4222-8222-222222222222',
            businessId: ids.business,
            locationId: ids.location,
            name: 'Cedarwood Matte Hair Wax 75g',
            slug: 'cedarwood-matte-hair-wax-75g',
            category: 'Styling',
            brand: 'CraftGroom',
            description: 'Strong natural hold without shine or stickiness.',
            imageUrl: null,
            pricePaise: 34_900,
            availableQty: 5,
            reservedQty: 0,
            active: true,
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
        ])
        .onDuplicateKeyUpdate({ set: { active: true } });
    });

    console.log('Development demo tenant seeded (emerald-demo).');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
