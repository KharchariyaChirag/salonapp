import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, isNull, like, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  CreateEmployeeSchema,
  CreateServiceSchema,
  type EmployeeDto,
  type EmployeeRateItemDto,
  PaginationQuerySchema,
  PutEmployeeRatesSchema,
  type ServiceDto,
  UpdateEmployeeSchema,
  UpdateServiceSchema,
} from '@salonlive/shared';
import { z } from 'zod';
import type { AppEnv } from '../../config/env.js';
import { writeAuditEvent } from '../../db/audit.js';
import type { DbClient } from '../../db/client.js';
import {
  employees,
  employeeServiceRates,
  invitations,
  memberships,
  services,
  sessions,
  users,
} from '../../db/schema.js';
import {
  assertCsrf,
  assertRole,
  generateOpaqueToken,
  hashOpaqueToken,
  resolveAuthContext,
} from '../../plugins/auth.js';
import { AppError } from '../../plugins/error-handler.js';

const ServicesQuerySchema = PaginationQuerySchema.extend({
  category: z.string().trim().max(64).optional(),
});

export async function registerSalonManagementModule(
  app: FastifyInstance,
  deps: { dbClient: DbClient; env: AppEnv },
): Promise<void> {
  const { dbClient, env } = deps;

  // --- Employees ---
  app.get('/employees', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const query = PaginationQuerySchema.parse(request.query);
    const offset = (query.page - 1) * query.limit;

    const conditions = [eq(employees.businessId, auth.businessId)];
    if (query.active !== undefined) {
      conditions.push(eq(employees.active, query.active));
    }
    if (query.search) {
      const pattern = `%${query.search}%`;
      conditions.push(or(like(employees.displayName, pattern), like(users.identifier, pattern))!);
    }

    const whereClause = and(...conditions);

    const [totalRow] = await dbClient.db
      .select({ total: count() })
      .from(employees)
      .innerJoin(memberships, eq(employees.membershipId, memberships.id))
      .innerJoin(users, eq(memberships.userId, users.id))
      .where(whereClause);

    const rows = await dbClient.db
      .select({
        id: employees.id,
        displayName: employees.displayName,
        identifier: users.identifier,
        locationId: employees.locationId,
        active: employees.active,
        passwordHash: users.passwordHash,
        createdAt: employees.createdAt,
      })
      .from(employees)
      .innerJoin(memberships, eq(employees.membershipId, memberships.id))
      .innerJoin(users, eq(memberships.userId, users.id))
      .where(whereClause)
      .orderBy(asc(employees.displayName))
      .limit(query.limit)
      .offset(offset);

    const items: EmployeeDto[] = rows.map((r) => ({
      id: r.id,
      displayName: r.displayName,
      identifier: r.identifier,
      locationId: r.locationId,
      active: r.active,
      hasPasswordSet: r.passwordHash !== '!INVITE_PENDING!',
      createdAtUtc: r.createdAt.toISOString(),
    }));

    return reply.code(200).send({
      items,
      page: query.page,
      limit: query.limit,
      total: totalRow?.total ?? 0,
    });
  });

  app.post('/employees', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const body = CreateEmployeeSchema.parse(request.body);
    const now = new Date();
    const userId = randomUUID();
    const membershipId = randomUUID();
    const employeeId = randomUUID();
    const rawInviteToken = generateOpaqueToken(32);

    const existingUser = await dbClient.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.identifier, body.identifier))
      .limit(1);

    if (existingUser.length > 0) {
      throw new AppError(
        409,
        'Identifier Already Exists',
        'A user with this login ID already exists.',
      );
    }

    await dbClient.db.transaction(async (tx) => {
      await tx.insert(users).values({
        id: userId,
        identifier: body.identifier,
        displayName: body.displayName,
        passwordHash: '!INVITE_PENDING!',
        active: true,
        createdAt: now,
      });

      await tx.insert(memberships).values({
        id: membershipId,
        businessId: auth.businessId,
        userId,
        role: 'EMPLOYEE',
        active: true,
        createdAt: now,
      });

      await tx.insert(employees).values({
        id: employeeId,
        businessId: auth.businessId,
        locationId: auth.locationId,
        membershipId,
        displayName: body.displayName,
        active: true,
        createdAt: now,
      });

      await tx.insert(invitations).values({
        id: randomUUID(),
        userId,
        businessId: auth.businessId,
        tokenHash: hashOpaqueToken(rawInviteToken),
        purpose: 'INVITE',
        expiresAt: new Date(now.getTime() + 48 * 60 * 60 * 1000),
        usedAt: null,
        createdAt: now,
      });

      await writeAuditEvent(tx, {
        businessId: auth.businessId,
        actorId: auth.userId,
        entityType: 'employee',
        entityId: employeeId,
        action: 'EMPLOYEE_CREATED',
        after: { displayName: body.displayName, identifier: body.identifier },
        occurredAt: now,
      });
    });

    const employee: EmployeeDto = {
      id: employeeId,
      displayName: body.displayName,
      identifier: body.identifier,
      locationId: auth.locationId,
      active: true,
      hasPasswordSet: false,
      createdAtUtc: now.toISOString(),
    };

    return reply.code(201).send({
      employee,
      inviteUrl: `${env.APP_ORIGIN}/accept-invite?token=${rawInviteToken}`,
    });
  });

  app.patch('/employees/:id', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = UpdateEmployeeSchema.parse(request.body);

    if (body.displayName === undefined && body.active === undefined) {
      throw new AppError(400, 'No Updates Provided', 'Provide displayName or active.');
    }

    const now = new Date();

    const updated = await dbClient.db.transaction(async (tx) => {
      const rows = await tx
        .select({
          id: employees.id,
          displayName: employees.displayName,
          active: employees.active,
          membershipId: employees.membershipId,
          userId: memberships.userId,
          identifier: users.identifier,
          locationId: employees.locationId,
          passwordHash: users.passwordHash,
          createdAt: employees.createdAt,
        })
        .from(employees)
        .innerJoin(memberships, eq(employees.membershipId, memberships.id))
        .innerJoin(users, eq(memberships.userId, users.id))
        .where(and(eq(employees.id, id), eq(employees.businessId, auth.businessId)))
        .for('update')
        .limit(1);

      const existing = rows[0];
      if (!existing) {
        throw new AppError(404, 'Employee Not Found');
      }

      const nextDisplayName = body.displayName ?? existing.displayName;
      const nextActive = body.active ?? existing.active;

      await tx
        .update(employees)
        .set({ displayName: nextDisplayName, active: nextActive })
        .where(and(eq(employees.id, id), eq(employees.businessId, auth.businessId)));

      if (body.active !== undefined) {
        await tx
          .update(memberships)
          .set({ active: nextActive })
          .where(
            and(
              eq(memberships.id, existing.membershipId),
              eq(memberships.businessId, auth.businessId),
            ),
          );

        if (!nextActive) {
          // Immediately revoke all active DB sessions for this deactivated employee
          await tx
            .update(sessions)
            .set({ revokedAt: now })
            .where(
              and(
                eq(sessions.userId, existing.userId),
                eq(sessions.activeBusinessId, auth.businessId),
                isNull(sessions.revokedAt),
              ),
            );
        }
      }

      if (body.displayName !== undefined) {
        await tx
          .update(users)
          .set({ displayName: nextDisplayName })
          .where(eq(users.id, existing.userId));
      }

      await writeAuditEvent(tx, {
        businessId: auth.businessId,
        actorId: auth.userId,
        entityType: 'employee',
        entityId: id,
        action:
          body.active === false
            ? 'EMPLOYEE_DEACTIVATED'
            : body.active === true
              ? 'EMPLOYEE_REACTIVATED'
              : 'EMPLOYEE_UPDATED',
        before: { displayName: existing.displayName, active: existing.active },
        after: { displayName: nextDisplayName, active: nextActive },
        occurredAt: now,
      });

      return {
        id: existing.id,
        displayName: nextDisplayName,
        identifier: existing.identifier,
        locationId: existing.locationId,
        active: nextActive,
        hasPasswordSet: existing.passwordHash !== '!INVITE_PENDING!',
        createdAtUtc: existing.createdAt.toISOString(),
      } satisfies EmployeeDto;
    });

    return reply.code(200).send(updated);
  });

  app.post('/employees/:id/reset-link', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const rawToken = generateOpaqueToken(32);

    await dbClient.db.transaction(async (tx) => {
      const rows = await tx
        .select({
          id: employees.id,
          active: employees.active,
          userId: memberships.userId,
        })
        .from(employees)
        .innerJoin(memberships, eq(employees.membershipId, memberships.id))
        .where(and(eq(employees.id, id), eq(employees.businessId, auth.businessId)))
        .limit(1);

      const emp = rows[0];
      if (!emp) {
        throw new AppError(404, 'Employee Not Found');
      }
      if (!emp.active) {
        throw new AppError(
          400,
          'Employee Inactive',
          'Reactivate this employee before creating a password reset link.',
        );
      }

      // Invalidate any previous unused links for this user in this business
      await tx
        .update(invitations)
        .set({ usedAt: now })
        .where(
          and(
            eq(invitations.businessId, auth.businessId),
            eq(invitations.userId, emp.userId),
            isNull(invitations.usedAt),
          ),
        );

      await tx.insert(invitations).values({
        id: randomUUID(),
        userId: emp.userId,
        businessId: auth.businessId,
        tokenHash: hashOpaqueToken(rawToken),
        purpose: 'PASSWORD_RESET',
        expiresAt,
        usedAt: null,
        createdAt: now,
      });

      await writeAuditEvent(tx, {
        businessId: auth.businessId,
        actorId: auth.userId,
        entityType: 'employee',
        entityId: id,
        action: 'PASSWORD_RESET_LINK_CREATED',
        occurredAt: now,
      });
    });

    return reply.code(201).send({
      resetUrl: `${env.APP_ORIGIN}/accept-invite?token=${rawToken}`,
      expiresAtUtc: expiresAt.toISOString(),
    });
  });

  // --- Services ---
  app.get('/services', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const query = ServicesQuerySchema.parse(request.query);
    const offset = (query.page - 1) * query.limit;

    const conditions = [eq(services.businessId, auth.businessId)];
    if (query.active !== undefined) {
      conditions.push(eq(services.active, query.active));
    }
    if (query.category) {
      conditions.push(eq(services.category, query.category));
    }
    if (query.search) {
      conditions.push(like(services.name, `%${query.search}%`));
    }

    const whereClause = and(...conditions);

    const [totalRow] = await dbClient.db
      .select({ total: count() })
      .from(services)
      .where(whereClause);

    const rows = await dbClient.db
      .select()
      .from(services)
      .where(whereClause)
      .orderBy(asc(services.category), asc(services.name))
      .limit(query.limit)
      .offset(offset);

    const items: ServiceDto[] = rows.map((r) => ({
      id: r.id,
      name: r.name,
      category: r.category,
      defaultPricePaise: r.defaultPricePaise,
      active: r.active,
      version: r.version,
      createdAtUtc: r.createdAt.toISOString(),
    }));

    return reply.code(200).send({
      items,
      page: query.page,
      limit: query.limit,
      total: totalRow?.total ?? 0,
    });
  });

  app.post('/services', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const body = CreateServiceSchema.parse(request.body);
    const id = randomUUID();
    const now = new Date();

    await dbClient.db.transaction(async (tx) => {
      await tx.insert(services).values({
        id,
        businessId: auth.businessId,
        name: body.name,
        category: body.category,
        defaultPricePaise: body.defaultPricePaise,
        active: true,
        version: 1,
        createdAt: now,
      });

      await writeAuditEvent(tx, {
        businessId: auth.businessId,
        actorId: auth.userId,
        entityType: 'service',
        entityId: id,
        action: 'SERVICE_CREATED',
        after: body,
        occurredAt: now,
      });
    });

    const dto: ServiceDto = {
      id,
      name: body.name,
      category: body.category,
      defaultPricePaise: body.defaultPricePaise,
      active: true,
      version: 1,
      createdAtUtc: now.toISOString(),
    };

    return reply.code(201).send(dto);
  });

  app.patch('/services/:id', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = UpdateServiceSchema.parse(request.body);
    const now = new Date();

    const updated = await dbClient.db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(services)
        .where(and(eq(services.id, id), eq(services.businessId, auth.businessId)))
        .for('update')
        .limit(1);

      const existing = rows[0];
      if (!existing) {
        throw new AppError(404, 'Service Not Found');
      }

      if (existing.version !== body.version) {
        throw new AppError(
          409,
          'Version Conflict',
          'This service was updated elsewhere. Refresh and try again.',
        );
      }

      const nextName = body.name ?? existing.name;
      const nextCategory = body.category ?? existing.category;
      const nextPrice = body.defaultPricePaise ?? existing.defaultPricePaise;
      const nextActive = body.active ?? existing.active;
      const nextVersion = existing.version + 1;

      await tx
        .update(services)
        .set({
          name: nextName,
          category: nextCategory,
          defaultPricePaise: nextPrice,
          active: nextActive,
          version: nextVersion,
        })
        .where(and(eq(services.id, id), eq(services.businessId, auth.businessId)));

      await writeAuditEvent(tx, {
        businessId: auth.businessId,
        actorId: auth.userId,
        entityType: 'service',
        entityId: id,
        action: 'SERVICE_UPDATED',
        before: {
          name: existing.name,
          category: existing.category,
          defaultPricePaise: existing.defaultPricePaise,
          active: existing.active,
          version: existing.version,
        },
        after: {
          name: nextName,
          category: nextCategory,
          defaultPricePaise: nextPrice,
          active: nextActive,
          version: nextVersion,
        },
        occurredAt: now,
      });

      return {
        id: existing.id,
        name: nextName,
        category: nextCategory,
        defaultPricePaise: nextPrice,
        active: nextActive,
        version: nextVersion,
        createdAtUtc: existing.createdAt.toISOString(),
      } satisfies ServiceDto;
    });

    return reply.code(200).send(updated);
  });

  // --- Employee Service Rates ---
  app.get('/employees/:id/rates', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const { id: employeeId } = z.object({ id: z.string().uuid() }).parse(request.params);

    const [emp] = await dbClient.db
      .select({ id: employees.id, displayName: employees.displayName })
      .from(employees)
      .where(and(eq(employees.id, employeeId), eq(employees.businessId, auth.businessId)))
      .limit(1);

    if (!emp) {
      throw new AppError(404, 'Employee Not Found');
    }

    const svcRows = await dbClient.db
      .select()
      .from(services)
      .where(eq(services.businessId, auth.businessId))
      .orderBy(asc(services.category), asc(services.name));

    const activeRates = await dbClient.db
      .select()
      .from(employeeServiceRates)
      .where(
        and(
          eq(employeeServiceRates.businessId, auth.businessId),
          eq(employeeServiceRates.employeeId, employeeId),
          isNull(employeeServiceRates.effectiveTo),
        ),
      );

    const rateByService = new Map(activeRates.map((r) => [r.serviceId, r]));

    const items: EmployeeRateItemDto[] = svcRows.map((svc) => {
      const r = rateByService.get(svc.id);
      return {
        serviceId: svc.id,
        serviceName: svc.name,
        serviceCategory: svc.category,
        defaultPricePaise: svc.defaultPricePaise,
        serviceActive: svc.active,
        rate: r
          ? {
              id: r.id,
              mode: r.mode,
              value: r.value,
              effectiveFromUtc: r.effectiveFrom.toISOString(),
            }
          : null,
      };
    });

    return reply.code(200).send({
      employee: emp,
      items,
    });
  });

  app.put('/employees/:id/rates', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const { id: employeeId } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = PutEmployeeRatesSchema.parse(request.body);

    const serviceIds = body.items.map((i) => i.serviceId);
    if (new Set(serviceIds).size !== serviceIds.length) {
      throw new AppError(400, 'Duplicate Service', 'Provide at most one rate entry per service.');
    }

    const now = new Date();

    await dbClient.db.transaction(async (tx) => {
      const [emp] = await tx
        .select({ id: employees.id })
        .from(employees)
        .where(and(eq(employees.id, employeeId), eq(employees.businessId, auth.businessId)))
        .limit(1);

      if (!emp) {
        throw new AppError(404, 'Employee Not Found');
      }

      const svcRows = await tx
        .select({
          id: services.id,
          name: services.name,
          defaultPricePaise: services.defaultPricePaise,
        })
        .from(services)
        .where(and(eq(services.businessId, auth.businessId), inArray(services.id, serviceIds)));

      const svcMap = new Map(svcRows.map((s) => [s.id, s]));
      if (svcMap.size !== serviceIds.length) {
        throw new AppError(404, 'Service Not Found', 'One or more selected services were not found.');
      }

      for (const item of body.items) {
        const svc = svcMap.get(item.serviceId)!;
        if (item.mode === 'PERCENT' && item.value > 10_000) {
          throw new AppError(
            400,
            'Invalid Commission Percent',
            `Percentage for "${svc.name}" must be between 0% and 100%.`,
          );
        }
        if (item.mode === 'FIXED' && item.value > svc.defaultPricePaise && !item.confirmAbovePrice) {
          throw new AppError(
            400,
            'Pay Exceeds Service Price',
            `Fixed pay for "${svc.name}" is higher than its customer price. Confirm explicitly to save.`,
          );
        }

        // Lock existing rates for (business, employee, service) to prevent overlapping windows
        const existingRates = await tx
          .select()
          .from(employeeServiceRates)
          .where(
            and(
              eq(employeeServiceRates.businessId, auth.businessId),
              eq(employeeServiceRates.employeeId, employeeId),
              eq(employeeServiceRates.serviceId, item.serviceId),
              isNull(employeeServiceRates.effectiveTo),
            ),
          )
          .orderBy(desc(employeeServiceRates.effectiveFrom))
          .for('update');

        const currentActive = existingRates[0];
        if (
          currentActive &&
          currentActive.mode === item.mode &&
          currentActive.value === item.value
        ) {
          continue;
        }

        const effectiveAt =
          currentActive && currentActive.effectiveFrom >= now
            ? new Date(currentActive.effectiveFrom.getTime() + 1)
            : now;

        if (currentActive) {
          await tx
            .update(employeeServiceRates)
            .set({ effectiveTo: effectiveAt })
            .where(eq(employeeServiceRates.id, currentActive.id));
        }

        const newRateId = randomUUID();
        await tx.insert(employeeServiceRates).values({
          id: newRateId,
          businessId: auth.businessId,
          employeeId,
          serviceId: item.serviceId,
          mode: item.mode,
          value: item.value,
          effectiveFrom: effectiveAt,
          effectiveTo: null,
          createdAt: now,
        });

        await writeAuditEvent(tx, {
          businessId: auth.businessId,
          actorId: auth.userId,
          entityType: 'employee_service_rate',
          entityId: newRateId,
          action: 'RATE_SET',
          before: currentActive
            ? { mode: currentActive.mode, value: currentActive.value }
            : null,
          after: {
            employeeId,
            serviceId: item.serviceId,
            mode: item.mode,
            value: item.value,
            effectiveFromUtc: effectiveAt.toISOString(),
          },
          occurredAt: now,
        });
      }
    });

    return reply.code(200).send({ updated: true });
  });
}
