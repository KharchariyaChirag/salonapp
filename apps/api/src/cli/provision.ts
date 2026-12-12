import { randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getEnv } from '../config/env.js';
import { writeAuditEvent } from '../db/audit.js';
import { createDbClient } from '../db/client.js';
import {
  businesses,
  invitations,
  locations,
  memberships,
  trafficSettings,
  trafficState,
  users,
} from '../db/schema.js';
import { generateOpaqueToken, hashOpaqueToken } from '../plugins/auth.js';

const ProvisionSchema = z.object({
  businessName: z.string().trim().min(2).max(160),
  locationName: z.string().trim().min(2).max(160),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase letters, numbers, and hyphens'),
  ownerIdentifier: z.string().trim().toLowerCase().min(3).max(190),
  ownerName: z.string().trim().min(2).max(120),
  ownerPassword: z.string().min(10).max(128).optional(),
  timezone: z.string().default('Asia/Kolkata'),
});

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg?.startsWith('--')) {
      const key = arg.slice(2);
      const val = argv[i + 1];
      if (val && !val.startsWith('--')) {
        out[key] = val;
        i += 1;
      }
    }
  }
  return out;
}

/**
 * Operator-only CLI to provision a new tenant business, initial location, and owner admin.
 * Example:
 *   pnpm --filter @salonlive/api provision --business "Glow Studio" --location "CG Road" --slug "glow-cg" --owner-email "owner@glow.in" --owner-name "Riya"
 */
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const input = ProvisionSchema.parse({
    businessName: args['business'],
    locationName: args['location'] ?? args['business'],
    slug: args['slug'],
    ownerIdentifier: args['owner-email'],
    ownerName: args['owner-name'],
    ownerPassword: args['password'],
    timezone: args['timezone'] ?? 'Asia/Kolkata',
  });

  const env = getEnv();
  const { pool, db } = createDbClient(env.DATABASE_URL);
  const now = new Date();

  const businessId = randomUUID();
  const locationId = randomUUID();
  const userId = randomUUID();
  const membershipId = randomUUID();

  const passwordHash = input.ownerPassword ? await hash(input.ownerPassword) : '!INVITE_PENDING!';
  const rawInviteToken = input.ownerPassword ? null : generateOpaqueToken(32);

  try {
    const existingSlug = await db
      .select({ id: locations.id })
      .from(locations)
      .where(eq(locations.slug, input.slug))
      .limit(1);
    if (existingSlug.length > 0) {
      throw new Error(`Slug "${input.slug}" is already taken.`);
    }

    const existingUser = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.identifier, input.ownerIdentifier))
      .limit(1);
    if (existingUser.length > 0) {
      throw new Error(`User "${input.ownerIdentifier}" already exists.`);
    }

    await db.transaction(async (tx) => {
      await tx.insert(businesses).values({
        id: businessId,
        name: input.businessName,
        type: 'salon',
        timezone: input.timezone,
        currency: 'INR',
        active: true,
        createdAt: now,
      });

      await tx.insert(locations).values({
        id: locationId,
        businessId,
        name: input.locationName,
        slug: input.slug,
        publicEnabled: true,
        active: true,
        createdAt: now,
      });

      await tx.insert(users).values({
        id: userId,
        identifier: input.ownerIdentifier,
        displayName: input.ownerName,
        passwordHash,
        active: true,
        createdAt: now,
      });

      await tx.insert(memberships).values({
        id: membershipId,
        businessId,
        userId,
        role: 'OWNER_ADMIN',
        active: true,
        createdAt: now,
      });

      await tx.insert(trafficSettings).values({
        id: randomUUID(),
        businessId,
        locationId,
        resourceSingular: 'Stylist',
        resourcePlural: 'Stylists',
        staleAfterMinutes: 30,
        thresholdSettings: {},
      });

      await tx.insert(trafficState).values({
        id: randomUUID(),
        businessId,
        locationId,
        isOpen: false,
        crowdLevel: 'CLOSED',
        waitingCount: null,
        waitMin: null,
        waitMax: null,
        updatedAt: now,
        updatedBy: userId,
        version: 1,
      });

      if (rawInviteToken) {
        await tx.insert(invitations).values({
          id: randomUUID(),
          userId,
          businessId,
          tokenHash: hashOpaqueToken(rawInviteToken),
          purpose: 'INVITE',
          expiresAt: new Date(now.getTime() + 48 * 60 * 60 * 1000),
          usedAt: null,
          createdAt: now,
        });
      }

      await writeAuditEvent(tx, {
        businessId,
        actorId: null,
        entityType: 'business',
        entityId: businessId,
        action: 'TENANT_PROVISIONED',
        after: {
          businessName: input.businessName,
          slug: input.slug,
          ownerIdentifier: input.ownerIdentifier,
        },
        occurredAt: now,
      });
    });

    console.log('Tenant provisioned successfully:');
    console.log(
      JSON.stringify(
        {
          businessId,
          locationId,
          slug: input.slug,
          ownerIdentifier: input.ownerIdentifier,
          ...(rawInviteToken
            ? { inviteUrl: `${env.APP_ORIGIN}/accept-invite?token=${rawInviteToken}` }
            : {}),
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Provisioning failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
