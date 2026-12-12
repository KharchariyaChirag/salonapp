import { hash } from '@node-rs/argon2';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  AcceptInviteRequestSchema,
  type AuthSessionDto,
  LoginRequestSchema,
} from '@salonlive/shared';
import type { AppEnv } from '../../config/env.js';
import { writeAuditEvent } from '../../db/audit.js';
import type { DbClient } from '../../db/client.js';
import {
  businesses,
  employees,
  invitations,
  locations,
  memberships,
  sessions,
  users,
} from '../../db/schema.js';
import {
  assertCsrf,
  clearSessionCookie,
  computeCsrfToken,
  generateOpaqueToken,
  hashOpaqueToken,
  resolveAuthContext,
  setSessionCookie,
  verifyPasswordConstantTime,
} from '../../plugins/auth.js';
import { AppError } from '../../plugins/error-handler.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

export async function registerIdentityModule(
  app: FastifyInstance,
  deps: { dbClient: DbClient; env: AppEnv },
): Promise<void> {
  const { dbClient, env } = deps;

  app.post(
    '/auth/login',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = LoginRequestSchema.parse(request.body);
      const identifier = body.identifier.trim().toLowerCase();
      const now = new Date();

      const userRows = await dbClient.db
        .select()
        .from(users)
        .where(eq(users.identifier, identifier))
        .limit(1);

      const user = userRows[0];
      const isLocked = Boolean(user?.lockedUntil && user.lockedUntil > now);

      if (!user || !user.active || isLocked) {
        await verifyPasswordConstantTime(null, body.password);
        throw new AppError(401, 'Invalid Credentials', 'Incorrect login ID or password.');
      }

      const validPassword = await verifyPasswordConstantTime(user.passwordHash, body.password);
      if (!validPassword) {
        const nextCount = user.failedLoginCount + 1;
        await dbClient.db
          .update(users)
          .set({
            failedLoginCount: nextCount,
            lockedUntil: nextCount >= MAX_FAILED_ATTEMPTS ? new Date(now.getTime() + LOCKOUT_MS) : null,
          })
          .where(eq(users.id, user.id));
        throw new AppError(401, 'Invalid Credentials', 'Incorrect login ID or password.');
      }

      const membershipRows = await dbClient.db
        .select({
          membershipId: memberships.id,
          role: memberships.role,
          membershipActive: memberships.active,
          businessId: businesses.id,
          businessName: businesses.name,
          businessActive: businesses.active,
        })
        .from(memberships)
        .innerJoin(businesses, eq(memberships.businessId, businesses.id))
        .where(
          and(
            eq(memberships.userId, user.id),
            eq(memberships.active, true),
            eq(businesses.active, true),
          ),
        )
        .limit(1);

      const membership = membershipRows[0];
      if (!membership) {
        throw new AppError(401, 'Account Inactive', 'No active salon membership found.');
      }

      const locRows = await dbClient.db
        .select({ id: locations.id, name: locations.name, slug: locations.slug })
        .from(locations)
        .where(and(eq(locations.businessId, membership.businessId), eq(locations.active, true)))
        .limit(1);

      const location = locRows[0];
      if (!location) {
        throw new AppError(403, 'No Active Location', 'Business location is inactive.');
      }

      let employeeId: string | null = null;
      if (membership.role === 'EMPLOYEE') {
        const empRows = await dbClient.db
          .select({ id: employees.id, active: employees.active })
          .from(employees)
          .where(
            and(
              eq(employees.businessId, membership.businessId),
              eq(employees.membershipId, membership.membershipId),
            ),
          )
          .limit(1);
        const emp = empRows[0];
        if (!emp || !emp.active) {
          throw new AppError(401, 'Account Inactive', 'Your staff profile is inactive.');
        }
        employeeId = emp.id;
      }

      const rawSessionToken = generateOpaqueToken(32);
      const idHash = hashOpaqueToken(rawSessionToken);
      const expiresAt = new Date(now.getTime() + env.SESSION_TTL_HOURS * 60 * 60 * 1000);

      await dbClient.db.transaction(async (tx) => {
        if (user.failedLoginCount > 0 || user.lockedUntil !== null) {
          await tx
            .update(users)
            .set({ failedLoginCount: 0, lockedUntil: null })
            .where(eq(users.id, user.id));
        }
        await tx.insert(sessions).values({
          idHash,
          userId: user.id,
          activeBusinessId: membership.businessId,
          expiresAt,
          revokedAt: null,
          createdAt: now,
        });
      });

      setSessionCookie(reply, env, rawSessionToken, expiresAt);

      const response: AuthSessionDto = {
        user: {
          id: user.id,
          identifier: user.identifier,
          displayName: user.displayName,
        },
        membership: {
          businessId: membership.businessId,
          businessName: membership.businessName,
          role: membership.role,
          locationId: location.id,
          locationName: location.name,
          locationSlug: location.slug,
        },
        employeeId,
        csrfToken: computeCsrfToken(env.SESSION_SECRET, idHash),
      };

      return reply.code(200).send(response);
    },
  );

  app.post('/auth/logout', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);

    await dbClient.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.idHash, auth.sessionIdHash));

    clearSessionCookie(reply, env);
    return reply.code(204).send();
  });

  app.get('/auth/me', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    const response: AuthSessionDto = {
      user: {
        id: auth.userId,
        identifier: auth.identifier,
        displayName: auth.displayName,
      },
      membership: {
        businessId: auth.businessId,
        businessName: auth.businessName,
        role: auth.role,
        locationId: auth.locationId,
        locationName: auth.locationName,
        locationSlug: auth.locationSlug,
      },
      employeeId: auth.employeeId,
      csrfToken: auth.csrfToken,
    };
    return reply.code(200).send(response);
  });

  app.post(
    '/auth/invitations/accept',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = AcceptInviteRequestSchema.parse(request.body);
      const tokenHash = hashOpaqueToken(body.token);
      const now = new Date();
      const newPasswordHash = await hash(body.newPassword);

      const acceptedUser = await dbClient.db.transaction(async (tx) => {
        // Lock invitation row so concurrent replays cannot redeem twice
        const invRows = await tx
          .select()
          .from(invitations)
          .where(
            and(
              eq(invitations.tokenHash, tokenHash),
              isNull(invitations.usedAt),
              gt(invitations.expiresAt, now),
            ),
          )
          .for('update')
          .limit(1);

        const inv = invRows[0];
        if (!inv) {
          throw new AppError(
            400,
            'Invalid or Expired Link',
            'This invitation or reset link has expired or was already used.',
          );
        }

        const userRows = await tx
          .select({ id: users.id, identifier: users.identifier, active: users.active })
          .from(users)
          .where(eq(users.id, inv.userId))
          .limit(1);

        const user = userRows[0];
        if (!user || !user.active) {
          throw new AppError(400, 'Account Inactive', 'This user account is no longer active.');
        }

        await tx
          .update(invitations)
          .set({ usedAt: now })
          .where(eq(invitations.id, inv.id));

        await tx
          .update(users)
          .set({
            passwordHash: newPasswordHash,
            failedLoginCount: 0,
            lockedUntil: null,
          })
          .where(eq(users.id, user.id));

        // Revoke any older sessions when password is reset/activated
        await tx
          .update(sessions)
          .set({ revokedAt: now })
          .where(and(eq(sessions.userId, user.id), isNull(sessions.revokedAt)));

        await writeAuditEvent(tx, {
          businessId: inv.businessId,
          actorId: user.id,
          entityType: 'invitation',
          entityId: inv.id,
          action: inv.purpose === 'INVITE' ? 'INVITE_ACCEPTED' : 'PASSWORD_RESET_COMPLETED',
          after: { identifier: user.identifier },
          occurredAt: now,
        });

        return user;
      });

      // Avoid unused sql import warning if any
      void sql;
      return reply.code(200).send({
        accepted: true,
        identifier: acceptedUser.identifier,
      });
    },
  );
}
