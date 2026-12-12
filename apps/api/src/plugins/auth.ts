import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { UserRole } from '@salonlive/shared';
import type { AppEnv } from '../config/env.js';
import type { DbClient } from '../db/client.js';
import { businesses, employees, locations, memberships, sessions, users } from '../db/schema.js';
import { AppError } from './error-handler.js';

export interface AuthContext {
  sessionIdHash: string;
  userId: string;
  identifier: string;
  displayName: string;
  businessId: string;
  businessName: string;
  role: UserRole;
  locationId: string;
  locationName: string;
  locationSlug: string;
  employeeId: string | null;
  csrfToken: string;
}

export function hashOpaqueToken(rawToken: string): string {
  return createHmac('sha256', 'salonlive-token-v1').update(rawToken).digest('hex');
}

export function generateOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString('hex');
}

export function computeCsrfToken(sessionSecret: string, sessionIdHash: string): string {
  return createHmac('sha256', sessionSecret).update(`csrf:${sessionIdHash}`).digest('hex');
}

export function verifyCsrfToken(
  sessionSecret: string,
  sessionIdHash: string,
  headerValue: unknown,
): boolean {
  if (typeof headerValue !== 'string' || headerValue.length === 0) return false;
  const expected = computeCsrfToken(sessionSecret, sessionIdHash);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(headerValue, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

// Precomputed dummy Argon2id hash to equalize login timing when account does not exist
let cachedDummyHash: string | null = null;
export async function verifyPasswordConstantTime(
  passwordHash: string | null,
  candidatePassword: string,
): Promise<boolean> {
  if (!cachedDummyHash) {
    cachedDummyHash = await hash('dummy-password-for-timing-equalization');
  }
  const targetHash = passwordHash ?? cachedDummyHash;
  try {
    const ok = await verify(targetHash, candidatePassword);
    return passwordHash !== null && ok;
  } catch {
    return false;
  }
}

export function setSessionCookie(
  reply: FastifyReply,
  env: AppEnv,
  rawSessionToken: string,
  expiresAt: Date,
): void {
  reply.setCookie(env.SESSION_COOKIE_NAME, rawSessionToken, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply, env: AppEnv): void {
  reply.clearCookie(env.SESSION_COOKIE_NAME, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
  });
}

export async function resolveAuthContext(
  request: FastifyRequest,
  dbClient: DbClient,
  env: AppEnv,
): Promise<AuthContext> {
  const rawToken = request.cookies[env.SESSION_COOKIE_NAME];
  if (!rawToken) {
    throw new AppError(401, 'Authentication Required', 'Please sign in to continue.');
  }

  const idHash = hashOpaqueToken(rawToken);
  const now = new Date();

  const rows = await dbClient.db
    .select({
      sessionIdHash: sessions.idHash,
      userId: users.id,
      identifier: users.identifier,
      displayName: users.displayName,
      userActive: users.active,
      businessId: businesses.id,
      businessName: businesses.name,
      businessActive: businesses.active,
      role: memberships.role,
      membershipId: memberships.id,
      membershipActive: memberships.active,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .innerJoin(businesses, eq(sessions.activeBusinessId, businesses.id))
    .innerJoin(
      memberships,
      and(
        eq(memberships.userId, users.id),
        eq(memberships.businessId, businesses.id),
      ),
    )
    .where(
      and(
        eq(sessions.idHash, idHash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row || !row.userActive || !row.businessActive || !row.membershipActive) {
    throw new AppError(401, 'Session Invalid', 'Your session has expired or is no longer active.');
  }

  const locRows = await dbClient.db
    .select({
      id: locations.id,
      name: locations.name,
      slug: locations.slug,
    })
    .from(locations)
    .where(and(eq(locations.businessId, row.businessId), eq(locations.active, true)))
    .limit(1);

  const loc = locRows[0];
  if (!loc) {
    throw new AppError(403, 'No Active Location', 'No active location found for this business.');
  }

  let employeeId: string | null = null;
  if (row.role === 'EMPLOYEE') {
    const empRows = await dbClient.db
      .select({ id: employees.id, active: employees.active })
      .from(employees)
      .where(
        and(
          eq(employees.businessId, row.businessId),
          eq(employees.membershipId, row.membershipId),
        ),
      )
      .limit(1);

    const emp = empRows[0];
    if (!emp || !emp.active) {
      throw new AppError(401, 'Account Inactive', 'Your staff profile is inactive.');
    }
    employeeId = emp.id;
  }

  return {
    sessionIdHash: row.sessionIdHash,
    userId: row.userId,
    identifier: row.identifier,
    displayName: row.displayName,
    businessId: row.businessId,
    businessName: row.businessName,
    role: row.role,
    locationId: loc.id,
    locationName: loc.name,
    locationSlug: loc.slug,
    employeeId,
    csrfToken: computeCsrfToken(env.SESSION_SECRET, row.sessionIdHash),
  };
}

export function assertCsrf(request: FastifyRequest, auth: AuthContext, env: AppEnv): void {
  const header = request.headers['x-csrf-token'];
  if (!verifyCsrfToken(env.SESSION_SECRET, auth.sessionIdHash, header)) {
    throw new AppError(403, 'CSRF Validation Failed', 'Missing or invalid CSRF token.');
  }
}

export function assertRole(auth: AuthContext, allowed: UserRole[]): void {
  if (!allowed.includes(auth.role)) {
    throw new AppError(403, 'Forbidden', 'You do not have permission to perform this action.');
  }
}
