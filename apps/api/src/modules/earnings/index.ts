import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, gte, isNull, lte, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  type AdminDailyReportDto,
  CalendarDateSchema,
  calculateEntryTotalsPaise,
  calculateUnitEarningPaise,
  CreateServiceEntrySchema,
  DailyReportQuerySchema,
  type EmployeeDailyReportDto,
  EntriesQuerySchema,
  getBusinessLocalDate,
  listCalendarDateRange,
  PatchServiceEntrySchema,
  type ServiceEntryDto,
  shiftCalendarDate,
  type StaffServiceItemDto,
  VoidServiceEntrySchema,
} from '@salonlive/shared';
import { z } from 'zod';
import type { AppEnv } from '../../config/env.js';
import { writeAuditEvent } from '../../db/audit.js';
import type { DbClient } from '../../db/client.js';
import {
  businessDayClosures,
  businesses,
  employees,
  employeeServiceRates,
  locations,
  serviceEntries,
  services,
} from '../../db/schema.js';
import { assertCsrf, assertRole, resolveAuthContext } from '../../plugins/auth.js';
import { AppError } from '../../plugins/error-handler.js';

function isMysqlDuplicateError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const rec = err as { errno?: number; code?: string; cause?: { errno?: number; code?: string } };
  return (
    rec.errno === 1062 ||
    rec.code === 'ER_DUP_ENTRY' ||
    rec.cause?.errno === 1062 ||
    rec.cause?.code === 'ER_DUP_ENTRY'
  );
}

function toEntryDto(row: {
  id: string;
  locationId: string;
  employeeId: string;
  employeeName: string;
  serviceId: string;
  serviceName: string;
  completedAt: Date;
  businessDate: string;
  quantity: number;
  unitPriceSnapshotPaise: number;
  rateModeSnapshot: 'FIXED' | 'PERCENT';
  rateValueSnapshot: number;
  unitEarningSnapshotPaise: number;
  totalRevenuePaise: number;
  totalEarningPaise: number;
  status: 'ACTIVE' | 'VOIDED';
  note: string | null;
  version: number;
  createdAt: Date;
}): ServiceEntryDto {
  return {
    id: row.id,
    locationId: row.locationId,
    employeeId: row.employeeId,
    employeeName: row.employeeName,
    serviceId: row.serviceId,
    serviceName: row.serviceName,
    completedAtUtc: row.completedAt.toISOString(),
    businessDate: row.businessDate,
    quantity: row.quantity,
    unitPriceSnapshotPaise: row.unitPriceSnapshotPaise,
    rateModeSnapshot: row.rateModeSnapshot,
    rateValueSnapshot: row.rateValueSnapshot,
    unitEarningSnapshotPaise: row.unitEarningSnapshotPaise,
    totalRevenuePaise: row.totalRevenuePaise,
    totalEarningPaise: row.totalEarningPaise,
    status: row.status,
    note: row.note,
    version: row.version,
    createdAtUtc: row.createdAt.toISOString(),
  };
}

export async function registerEarningsModule(
  app: FastifyInstance,
  deps: { dbClient: DbClient; env: AppEnv },
): Promise<void> {
  const { dbClient, env } = deps;

  async function getEntryDtoById(businessId: string, entryId: string): Promise<ServiceEntryDto | null> {
    const rows = await dbClient.db
      .select({
        id: serviceEntries.id,
        locationId: serviceEntries.locationId,
        employeeId: serviceEntries.employeeId,
        employeeName: employees.displayName,
        serviceId: serviceEntries.serviceId,
        serviceName: services.name,
        completedAt: serviceEntries.completedAt,
        businessDate: serviceEntries.businessDate,
        quantity: serviceEntries.quantity,
        unitPriceSnapshotPaise: serviceEntries.unitPriceSnapshotPaise,
        rateModeSnapshot: serviceEntries.rateModeSnapshot,
        rateValueSnapshot: serviceEntries.rateValueSnapshot,
        unitEarningSnapshotPaise: serviceEntries.unitEarningSnapshotPaise,
        totalRevenuePaise: serviceEntries.totalRevenuePaise,
        totalEarningPaise: serviceEntries.totalEarningPaise,
        status: serviceEntries.status,
        note: serviceEntries.note,
        version: serviceEntries.version,
        createdAt: serviceEntries.createdAt,
      })
      .from(serviceEntries)
      .innerJoin(employees, eq(serviceEntries.employeeId, employees.id))
      .innerJoin(services, eq(serviceEntries.serviceId, services.id))
      .where(and(eq(serviceEntries.id, entryId), eq(serviceEntries.businessId, businessId)))
      .limit(1);

    return rows[0] ? toEntryDto(rows[0]) : null;
  }

  // --- Staff Eligible Services & Payout Preview ---
  app.get('/staff/my-services', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    const query = z.object({ employeeId: z.string().uuid().optional() }).parse(request.query);

    const targetEmployeeId =
      auth.role === 'EMPLOYEE' ? auth.employeeId : (query.employeeId ?? null);

    if (!targetEmployeeId) {
      throw new AppError(400, 'Employee Required', 'Select a staff member to view eligible services.');
    }

    const [emp] = await dbClient.db
      .select({ id: employees.id, active: employees.active })
      .from(employees)
      .where(and(eq(employees.id, targetEmployeeId), eq(employees.businessId, auth.businessId)))
      .limit(1);

    if (!emp || !emp.active) {
      throw new AppError(404, 'Employee Not Found');
    }

    const now = new Date();
    const svcRows = await dbClient.db
      .select()
      .from(services)
      .where(and(eq(services.businessId, auth.businessId), eq(services.active, true)))
      .orderBy(services.category, services.name);

    const rateRows = await dbClient.db
      .select()
      .from(employeeServiceRates)
      .where(
        and(
          eq(employeeServiceRates.businessId, auth.businessId),
          eq(employeeServiceRates.employeeId, targetEmployeeId),
          lte(employeeServiceRates.effectiveFrom, now),
          or(
            isNull(employeeServiceRates.effectiveTo),
            sql`${employeeServiceRates.effectiveTo} > ${now}`,
          ),
        ),
      )
      .orderBy(desc(employeeServiceRates.effectiveFrom));

    const rateMap = new Map<string, (typeof rateRows)[number]>();
    for (const r of rateRows) {
      if (!rateMap.has(r.serviceId)) {
        rateMap.set(r.serviceId, r);
      }
    }

    const items: StaffServiceItemDto[] = svcRows.map((svc) => {
      const rate = rateMap.get(svc.id);
      if (!rate) {
        return {
          serviceId: svc.id,
          name: svc.name,
          category: svc.category,
          defaultPricePaise: svc.defaultPricePaise,
          eligible: false,
          rateMode: null,
          rateValue: null,
          unitEarningPaise: null,
        };
      }
      return {
        serviceId: svc.id,
        name: svc.name,
        category: svc.category,
        defaultPricePaise: svc.defaultPricePaise,
        eligible: true,
        rateMode: rate.mode,
        rateValue: rate.value,
        unitEarningPaise: calculateUnitEarningPaise(svc.defaultPricePaise, rate.mode, rate.value),
      };
    });

    return reply.code(200).send({ items });
  });

  // --- List Entries ---
  app.get('/entries', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    const query = EntriesQuerySchema.parse(request.query);

    const [biz] = await dbClient.db
      .select({ timezone: businesses.timezone })
      .from(businesses)
      .where(eq(businesses.id, auth.businessId))
      .limit(1);
    const timeZone = biz?.timezone ?? 'Asia/Kolkata';
    const todayLocal = getBusinessLocalDate(new Date(), timeZone);

    const fromDate = query.date ?? query.fromDate ?? todayLocal;
    const toDate = query.date ?? query.toDate ?? todayLocal;
    if (fromDate > toDate) {
      throw new AppError(400, 'Invalid Date Range', 'Start date must be before or equal to end date.');
    }
    const minAllowedStart = shiftCalendarDate(toDate, -90);
    if (fromDate < minAllowedStart) {
      throw new AppError(400, 'Date Range Too Large', 'Please query at most 90 days at a time.');
    }

    const conditions = [
      eq(serviceEntries.businessId, auth.businessId),
      eq(serviceEntries.locationId, auth.locationId),
      gte(serviceEntries.businessDate, fromDate),
      lte(serviceEntries.businessDate, toDate),
    ];

    if (auth.role === 'EMPLOYEE') {
      if (!auth.employeeId) {
        throw new AppError(403, 'Employee Profile Missing');
      }
      conditions.push(eq(serviceEntries.employeeId, auth.employeeId));
    } else if (query.employeeId) {
      conditions.push(eq(serviceEntries.employeeId, query.employeeId));
    }

    if (query.status !== 'ALL') {
      conditions.push(eq(serviceEntries.status, query.status));
    }

    const whereClause = and(...conditions);
    const offset = (query.page - 1) * query.limit;

    const [totalRow] = await dbClient.db
      .select({ total: count() })
      .from(serviceEntries)
      .where(whereClause);

    const rows = await dbClient.db
      .select({
        id: serviceEntries.id,
        locationId: serviceEntries.locationId,
        employeeId: serviceEntries.employeeId,
        employeeName: employees.displayName,
        serviceId: serviceEntries.serviceId,
        serviceName: services.name,
        completedAt: serviceEntries.completedAt,
        businessDate: serviceEntries.businessDate,
        quantity: serviceEntries.quantity,
        unitPriceSnapshotPaise: serviceEntries.unitPriceSnapshotPaise,
        rateModeSnapshot: serviceEntries.rateModeSnapshot,
        rateValueSnapshot: serviceEntries.rateValueSnapshot,
        unitEarningSnapshotPaise: serviceEntries.unitEarningSnapshotPaise,
        totalRevenuePaise: serviceEntries.totalRevenuePaise,
        totalEarningPaise: serviceEntries.totalEarningPaise,
        status: serviceEntries.status,
        note: serviceEntries.note,
        version: serviceEntries.version,
        createdAt: serviceEntries.createdAt,
      })
      .from(serviceEntries)
      .innerJoin(employees, eq(serviceEntries.employeeId, employees.id))
      .innerJoin(services, eq(serviceEntries.serviceId, services.id))
      .where(whereClause)
      .orderBy(desc(serviceEntries.completedAt), desc(serviceEntries.createdAt))
      .limit(query.limit)
      .offset(offset);

    let isDayClosed: boolean | null = null;
    if (fromDate === toDate) {
      const [closure] = await dbClient.db
        .select({ id: businessDayClosures.id })
        .from(businessDayClosures)
        .where(
          and(
            eq(businessDayClosures.locationId, auth.locationId),
            eq(businessDayClosures.businessDate, fromDate),
          ),
        )
        .limit(1);
      isDayClosed = Boolean(closure);
    }

    return reply.code(200).send({
      items: rows.map(toEntryDto),
      page: query.page,
      limit: query.limit,
      total: totalRow?.total ?? 0,
      isDayClosed,
    });
  });

  // --- Create Service Entry (Idempotent + Server-Side Rate Snapshot) ---
  app.post('/entries', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);

    const body = CreateServiceEntrySchema.parse(request.body);
    const now = new Date();
    const completedAt = body.completedAtUtc ? new Date(body.completedAtUtc) : now;

    if (completedAt.getTime() > now.getTime() + 60_000) {
      throw new AppError(400, 'Future Time Not Allowed', 'Completion time cannot be in the future.');
    }

    if (auth.role === 'EMPLOYEE') {
      if (body.unitPriceOverridePaise !== undefined) {
        throw new AppError(403, 'Forbidden', 'Only admins can override historical service prices.');
      }
      if (body.employeeId && body.employeeId !== auth.employeeId) {
        throw new AppError(403, 'Forbidden', 'Employees can only log services for themselves.');
      }
    }

    if (body.unitPriceOverridePaise !== undefined && !body.reason) {
      throw new AppError(
        400,
        'Reason Required',
        'Provide a reason when overriding historical service price.',
      );
    }

    const targetEmployeeId = auth.role === 'EMPLOYEE' ? auth.employeeId : body.employeeId;
    if (!targetEmployeeId) {
      throw new AppError(400, 'Staff Member Required', 'Select which staff member performed this service.');
    }

    const [biz] = await dbClient.db
      .select({ timezone: businesses.timezone })
      .from(businesses)
      .where(eq(businesses.id, auth.businessId))
      .limit(1);
    const timeZone = biz?.timezone ?? 'Asia/Kolkata';
    const todayLocal = getBusinessLocalDate(now, timeZone);
    const businessDate = getBusinessLocalDate(completedAt, timeZone);

    if (auth.role === 'EMPLOYEE') {
      const minEmployeeDate = shiftCalendarDate(todayLocal, -1);
      if (businessDate < minEmployeeDate) {
        throw new AppError(
          400,
          'Backdating Restricted',
          'Employees cannot log entries older than yesterday. Ask an admin to record older entries.',
        );
      }
    } else {
      const minAdminDate = shiftCalendarDate(todayLocal, -90);
      if (businessDate < minAdminDate) {
        throw new AppError(400, 'Backdating Limit Exceeded', 'Entries cannot be backdated more than 90 days.');
      }
    }

    const normalizedNote = body.note?.trim() ? body.note.trim() : null;

    async function matchExistingIdempotency(): Promise<ServiceEntryDto | null> {
      const existingRows = await dbClient.db
        .select()
        .from(serviceEntries)
        .where(
          and(
            eq(serviceEntries.businessId, auth.businessId),
            eq(serviceEntries.createdBy, auth.userId),
            eq(serviceEntries.idempotencyKey, body.idempotencyKey),
          ),
        )
        .limit(1);

      const existing = existingRows[0];
      if (!existing) return null;

      const samePayload =
        existing.employeeId === targetEmployeeId &&
        existing.serviceId === body.serviceId &&
        existing.quantity === body.quantity &&
        (existing.note ?? null) === normalizedNote &&
        (body.unitPriceOverridePaise === undefined ||
          existing.unitPriceSnapshotPaise === body.unitPriceOverridePaise) &&
        (!body.completedAtUtc ||
          Math.abs(existing.completedAt.getTime() - completedAt.getTime()) < 1000);

      if (!samePayload) {
        throw new AppError(
          409,
          'Idempotency Conflict',
          'This request key was already used with different entry details.',
        );
      }

      const dto = await getEntryDtoById(auth.businessId, existing.id);
      return dto;
    }

    // Fast path idempotency check
    const preExisting = await matchExistingIdempotency();
    if (preExisting) {
      return reply.code(200).send(preExisting);
    }

    const newEntryId = randomUUID();

    try {
      await dbClient.db.transaction(async (tx) => {
        // Common transactional lock with day closure
        const [loc] = await tx
          .select({ id: locations.id })
          .from(locations)
          .where(and(eq(locations.id, auth.locationId), eq(locations.businessId, auth.businessId)))
          .for('update')
          .limit(1);
        if (!loc) {
          throw new AppError(404, 'Location Not Found');
        }

        const [closure] = await tx
          .select({ id: businessDayClosures.id })
          .from(businessDayClosures)
          .where(
            and(
              eq(businessDayClosures.locationId, auth.locationId),
              eq(businessDayClosures.businessDate, businessDate),
            ),
          )
          .limit(1);

        if (closure) {
          if (auth.role === 'EMPLOYEE') {
            throw new AppError(
              409,
              'Day Closed',
              `Entries for ${businessDate} are closed. Ask an admin to add or adjust entries.`,
            );
          }
          if (!body.reason) {
            throw new AppError(
              400,
              'Closed-Day Reason Required',
              `${businessDate} is closed. Provide a reason to record an audited entry.`,
            );
          }
        }

        const [emp] = await tx
          .select({ id: employees.id, active: employees.active })
          .from(employees)
          .where(and(eq(employees.id, targetEmployeeId), eq(employees.businessId, auth.businessId)))
          .limit(1);
        if (!emp || !emp.active) {
          throw new AppError(404, 'Employee Not Found', 'Active staff profile not found.');
        }

        const [svc] = await tx
          .select()
          .from(services)
          .where(and(eq(services.id, body.serviceId), eq(services.businessId, auth.businessId)))
          .limit(1);
        if (!svc || !svc.active) {
          throw new AppError(400, 'Service Unavailable', 'Selected service is missing or paused.');
        }

        const rateRows = await tx
          .select()
          .from(employeeServiceRates)
          .where(
            and(
              eq(employeeServiceRates.businessId, auth.businessId),
              eq(employeeServiceRates.employeeId, targetEmployeeId),
              eq(employeeServiceRates.serviceId, body.serviceId),
              lte(employeeServiceRates.effectiveFrom, completedAt),
              or(
                isNull(employeeServiceRates.effectiveTo),
                sql`${employeeServiceRates.effectiveTo} > ${completedAt}`,
              ),
            ),
          )
          .orderBy(desc(employeeServiceRates.effectiveFrom))
          .limit(1);

        const rate = rateRows[0];
        if (!rate) {
          throw new AppError(
            400,
            'Pay Rate Missing',
            'No pay rate is set for this service yet. Contact your salon admin.',
          );
        }

        const unitPricePaise = body.unitPriceOverridePaise ?? svc.defaultPricePaise;
        const unitEarningPaise = calculateUnitEarningPaise(unitPricePaise, rate.mode, rate.value);
        const { totalRevenuePaise, totalEarningPaise } = calculateEntryTotalsPaise({
          unitPricePaise,
          unitEarningPaise,
          quantity: body.quantity,
        });

        await tx.insert(serviceEntries).values({
          id: newEntryId,
          businessId: auth.businessId,
          locationId: auth.locationId,
          employeeId: targetEmployeeId,
          serviceId: body.serviceId,
          completedAt,
          businessDate,
          quantity: body.quantity,
          unitPriceSnapshotPaise: unitPricePaise,
          rateModeSnapshot: rate.mode,
          rateValueSnapshot: rate.value,
          unitEarningSnapshotPaise: unitEarningPaise,
          totalRevenuePaise,
          totalEarningPaise,
          status: 'ACTIVE',
          note: normalizedNote,
          idempotencyKey: body.idempotencyKey,
          version: 1,
          createdBy: auth.userId,
          createdAt: now,
        });

        await writeAuditEvent(tx, {
          businessId: auth.businessId,
          actorId: auth.userId,
          entityType: 'service_entry',
          entityId: newEntryId,
          action: closure ? 'ENTRY_CREATED_CLOSED_DAY' : 'ENTRY_CREATED',
          after: {
            employeeId: targetEmployeeId,
            serviceId: body.serviceId,
            businessDate,
            quantity: body.quantity,
            unitPriceSnapshotPaise: unitPricePaise,
            unitEarningSnapshotPaise: unitEarningPaise,
            totalRevenuePaise,
            totalEarningPaise,
          },
          reason: body.reason ?? null,
          occurredAt: now,
        });
      });
    } catch (err) {
      if (isMysqlDuplicateError(err)) {
        const raced = await matchExistingIdempotency();
        if (raced) {
          return reply.code(200).send(raced);
        }
      }
      throw err;
    }

    const createdDto = await getEntryDtoById(auth.businessId, newEntryId);
    return reply.code(201).send(createdDto);
  });

  // --- Correct Service Entry ---
  app.patch('/entries/:id', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);

    const { id: entryId } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = PatchServiceEntrySchema.parse(request.body);
    const now = new Date();

    if (auth.role === 'EMPLOYEE') {
      if (body.employeeId !== undefined || body.unitPriceOverridePaise !== undefined) {
        throw new AppError(403, 'Forbidden', 'Only admins can reassign staff or override price.');
      }
    }

    const [biz] = await dbClient.db
      .select({ timezone: businesses.timezone })
      .from(businesses)
      .where(eq(businesses.id, auth.businessId))
      .limit(1);
    const timeZone = biz?.timezone ?? 'Asia/Kolkata';

    await dbClient.db.transaction(async (tx) => {
      // Lock location to coordinate with day closures
      await tx
        .select({ id: locations.id })
        .from(locations)
        .where(and(eq(locations.id, auth.locationId), eq(locations.businessId, auth.businessId)))
        .for('update')
        .limit(1);

      const entryRows = await tx
        .select()
        .from(serviceEntries)
        .where(and(eq(serviceEntries.id, entryId), eq(serviceEntries.businessId, auth.businessId)))
        .for('update')
        .limit(1);

      const existing = entryRows[0];
      if (!existing) {
        throw new AppError(404, 'Entry Not Found');
      }

      if (auth.role === 'EMPLOYEE' && existing.employeeId !== auth.employeeId) {
        throw new AppError(403, 'Forbidden', 'You can only edit your own service entries.');
      }

      if (existing.status === 'VOIDED') {
        throw new AppError(400, 'Entry Cancelled', 'Voided entries cannot be edited.');
      }

      if (existing.version !== body.version) {
        throw new AppError(
          409,
          'Version Conflict',
          'This entry was updated elsewhere. Refresh and try again.',
        );
      }

      const nextCompletedAt = body.completedAtUtc ? new Date(body.completedAtUtc) : existing.completedAt;
      if (nextCompletedAt.getTime() > now.getTime() + 60_000) {
        throw new AppError(400, 'Future Time Not Allowed', 'Completion time cannot be in the future.');
      }

      const nextBusinessDate = getBusinessLocalDate(nextCompletedAt, timeZone);

      const closures = await tx
        .select({ businessDate: businessDayClosures.businessDate })
        .from(businessDayClosures)
        .where(
          and(
            eq(businessDayClosures.locationId, existing.locationId),
            or(
              eq(businessDayClosures.businessDate, existing.businessDate),
              eq(businessDayClosures.businessDate, nextBusinessDate),
            ),
          ),
        );

      const involvesClosedDay = closures.length > 0;
      if (involvesClosedDay) {
        if (auth.role === 'EMPLOYEE') {
          throw new AppError(
            409,
            'Day Closed',
            'This day is closed. Only a salon admin can make audited corrections.',
          );
        }
        if (!body.reason) {
          throw new AppError(
            400,
            'Reason Required',
            'Provide a reason for editing an entry on a closed day.',
          );
        }
      }

      const nextEmployeeId = body.employeeId ?? existing.employeeId;
      const nextServiceId = body.serviceId ?? existing.serviceId;
      const nextQuantity = body.quantity ?? existing.quantity;
      const nextNote = body.note === undefined ? existing.note : body.note;

      const rateInputChanged =
        nextEmployeeId !== existing.employeeId ||
        nextServiceId !== existing.serviceId ||
        nextCompletedAt.getTime() !== existing.completedAt.getTime() ||
        body.unitPriceOverridePaise !== undefined;

      let unitPricePaise = existing.unitPriceSnapshotPaise;
      let rateMode = existing.rateModeSnapshot;
      let rateValue = existing.rateValueSnapshot;
      let unitEarningPaise = existing.unitEarningSnapshotPaise;

      if (rateInputChanged) {
        const [emp] = await tx
          .select({ id: employees.id })
          .from(employees)
          .where(and(eq(employees.id, nextEmployeeId), eq(employees.businessId, auth.businessId)))
          .limit(1);
        if (!emp) {
          throw new AppError(404, 'Employee Not Found');
        }

        const [svc] = await tx
          .select()
          .from(services)
          .where(and(eq(services.id, nextServiceId), eq(services.businessId, auth.businessId)))
          .limit(1);
        if (!svc) {
          throw new AppError(404, 'Service Not Found');
        }

        const rateRows = await tx
          .select()
          .from(employeeServiceRates)
          .where(
            and(
              eq(employeeServiceRates.businessId, auth.businessId),
              eq(employeeServiceRates.employeeId, nextEmployeeId),
              eq(employeeServiceRates.serviceId, nextServiceId),
              lte(employeeServiceRates.effectiveFrom, nextCompletedAt),
              or(
                isNull(employeeServiceRates.effectiveTo),
                sql`${employeeServiceRates.effectiveTo} > ${nextCompletedAt}`,
              ),
            ),
          )
          .orderBy(desc(employeeServiceRates.effectiveFrom))
          .limit(1);

        const rate = rateRows[0];
        if (!rate) {
          throw new AppError(
            400,
            'Pay Rate Missing',
            'No valid pay rate found for the selected staff, service, and time.',
          );
        }

        unitPricePaise =
          body.unitPriceOverridePaise ??
          (nextServiceId !== existing.serviceId ? svc.defaultPricePaise : existing.unitPriceSnapshotPaise);
        rateMode = rate.mode;
        rateValue = rate.value;
        unitEarningPaise = calculateUnitEarningPaise(unitPricePaise, rateMode, rateValue);
      }

      const { totalRevenuePaise, totalEarningPaise } = calculateEntryTotalsPaise({
        unitPricePaise,
        unitEarningPaise,
        quantity: nextQuantity,
      });

      const nextVersion = existing.version + 1;

      await tx
        .update(serviceEntries)
        .set({
          employeeId: nextEmployeeId,
          serviceId: nextServiceId,
          completedAt: nextCompletedAt,
          businessDate: nextBusinessDate,
          quantity: nextQuantity,
          unitPriceSnapshotPaise: unitPricePaise,
          rateModeSnapshot: rateMode,
          rateValueSnapshot: rateValue,
          unitEarningSnapshotPaise: unitEarningPaise,
          totalRevenuePaise,
          totalEarningPaise,
          note: nextNote,
          version: nextVersion,
        })
        .where(and(eq(serviceEntries.id, entryId), eq(serviceEntries.businessId, auth.businessId)));

      await writeAuditEvent(tx, {
        businessId: auth.businessId,
        actorId: auth.userId,
        entityType: 'service_entry',
        entityId: entryId,
        action: involvesClosedDay ? 'ENTRY_CORRECTED_CLOSED_DAY' : 'ENTRY_CORRECTED',
        before: {
          employeeId: existing.employeeId,
          serviceId: existing.serviceId,
          businessDate: existing.businessDate,
          quantity: existing.quantity,
          unitPriceSnapshotPaise: existing.unitPriceSnapshotPaise,
          unitEarningSnapshotPaise: existing.unitEarningSnapshotPaise,
          totalRevenuePaise: existing.totalRevenuePaise,
          totalEarningPaise: existing.totalEarningPaise,
          note: existing.note,
          version: existing.version,
        },
        after: {
          employeeId: nextEmployeeId,
          serviceId: nextServiceId,
          businessDate: nextBusinessDate,
          quantity: nextQuantity,
          unitPriceSnapshotPaise: unitPricePaise,
          unitEarningSnapshotPaise: unitEarningPaise,
          totalRevenuePaise,
          totalEarningPaise,
          note: nextNote,
          version: nextVersion,
        },
        reason: body.reason ?? null,
        occurredAt: now,
      });
    });

    const updatedDto = await getEntryDtoById(auth.businessId, entryId);
    return reply.code(200).send(updatedDto);
  });

  // --- Void Service Entry (Admin Only, Never Hard Deleted) ---
  app.post('/entries/:id/void', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const { id: entryId } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = VoidServiceEntrySchema.parse(request.body);
    const now = new Date();

    await dbClient.db.transaction(async (tx) => {
      await tx
        .select({ id: locations.id })
        .from(locations)
        .where(and(eq(locations.id, auth.locationId), eq(locations.businessId, auth.businessId)))
        .for('update')
        .limit(1);

      const entryRows = await tx
        .select()
        .from(serviceEntries)
        .where(and(eq(serviceEntries.id, entryId), eq(serviceEntries.businessId, auth.businessId)))
        .for('update')
        .limit(1);

      const existing = entryRows[0];
      if (!existing) {
        throw new AppError(404, 'Entry Not Found');
      }
      if (existing.status === 'VOIDED') {
        throw new AppError(409, 'Already Voided', 'This entry has already been cancelled.');
      }
      if (existing.version !== body.version) {
        throw new AppError(
          409,
          'Version Conflict',
          'This entry was updated elsewhere. Refresh and try again.',
        );
      }

      const nextVersion = existing.version + 1;

      await tx
        .update(serviceEntries)
        .set({ status: 'VOIDED', version: nextVersion })
        .where(and(eq(serviceEntries.id, entryId), eq(serviceEntries.businessId, auth.businessId)));

      await writeAuditEvent(tx, {
        businessId: auth.businessId,
        actorId: auth.userId,
        entityType: 'service_entry',
        entityId: entryId,
        action: 'ENTRY_VOIDED',
        before: { status: existing.status, version: existing.version },
        after: { status: 'VOIDED', version: nextVersion },
        reason: body.reason,
        occurredAt: now,
      });
    });

    const dto = await getEntryDtoById(auth.businessId, entryId);
    return reply.code(200).send(dto);
  });

  // --- Close Business Day (Admin Only, Transactional Lock) ---
  app.post('/days/:date/close', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const { date: targetDate } = z.object({ date: CalendarDateSchema }).parse(request.params);
    const now = new Date();

    const [biz] = await dbClient.db
      .select({ timezone: businesses.timezone })
      .from(businesses)
      .where(eq(businesses.id, auth.businessId))
      .limit(1);
    const todayLocal = getBusinessLocalDate(now, biz?.timezone ?? 'Asia/Kolkata');

    if (targetDate > todayLocal) {
      throw new AppError(400, 'Future Date Not Allowed', 'You cannot close a future business day.');
    }

    const closureId = randomUUID();

    const summary = await dbClient.db.transaction(async (tx) => {
      // Lock location to serialize against concurrent entry writes
      const [loc] = await tx
        .select({ id: locations.id })
        .from(locations)
        .where(and(eq(locations.id, auth.locationId), eq(locations.businessId, auth.businessId)))
        .for('update')
        .limit(1);
      if (!loc) {
        throw new AppError(404, 'Location Not Found');
      }

      const [existingClosure] = await tx
        .select({ id: businessDayClosures.id })
        .from(businessDayClosures)
        .where(
          and(
            eq(businessDayClosures.locationId, auth.locationId),
            eq(businessDayClosures.businessDate, targetDate),
          ),
        )
        .limit(1);

      if (existingClosure) {
        throw new AppError(409, 'Day Already Closed', `${targetDate} is already closed.`);
      }

      const [totals] = await tx
        .select({
          totalRevenuePaise: sql<number>`COALESCE(SUM(${serviceEntries.totalRevenuePaise}), 0)`,
          totalEarningPaise: sql<number>`COALESCE(SUM(${serviceEntries.totalEarningPaise}), 0)`,
          servicesCount: sql<number>`COALESCE(SUM(${serviceEntries.quantity}), 0)`,
          entriesCount: count(),
        })
        .from(serviceEntries)
        .where(
          and(
            eq(serviceEntries.businessId, auth.businessId),
            eq(serviceEntries.locationId, auth.locationId),
            eq(serviceEntries.businessDate, targetDate),
            eq(serviceEntries.status, 'ACTIVE'),
          ),
        );

      await tx.insert(businessDayClosures).values({
        id: closureId,
        businessId: auth.businessId,
        locationId: auth.locationId,
        businessDate: targetDate,
        closedBy: auth.userId,
        closedAt: now,
      });

      const snapshot = {
        businessDate: targetDate,
        totalRevenuePaise: Number(totals?.totalRevenuePaise ?? 0),
        totalEarningPaise: Number(totals?.totalEarningPaise ?? 0),
        servicesCount: Number(totals?.servicesCount ?? 0),
        entriesCount: Number(totals?.entriesCount ?? 0),
      };

      await writeAuditEvent(tx, {
        businessId: auth.businessId,
        actorId: auth.userId,
        entityType: 'business_day_closure',
        entityId: closureId,
        action: 'DAY_CLOSED',
        after: snapshot,
        occurredAt: now,
      });

      return snapshot;
    });

    return reply.code(201).send({
      id: closureId,
      closedAtUtc: now.toISOString(),
      ...summary,
    });
  });

  // --- Daily Earnings Report (Scoped by Role) ---
  app.get('/reports/daily', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    const query = DailyReportQuerySchema.parse(request.query);

    const [biz] = await dbClient.db
      .select({ timezone: businesses.timezone })
      .from(businesses)
      .where(eq(businesses.id, auth.businessId))
      .limit(1);
    const timeZone = biz?.timezone ?? 'Asia/Kolkata';
    const targetDate = query.date ?? getBusinessLocalDate(new Date(), timeZone);
    const seriesDates = listCalendarDateRange(targetDate, query.days);
    const startDate = seriesDates[0]!;

    const [closure] = await dbClient.db
      .select({ closedAt: businessDayClosures.closedAt })
      .from(businessDayClosures)
      .where(
        and(
          eq(businessDayClosures.locationId, auth.locationId),
          eq(businessDayClosures.businessDate, targetDate),
        ),
      )
      .limit(1);

    if (auth.role === 'EMPLOYEE') {
      if (!auth.employeeId) {
        throw new AppError(403, 'Employee Profile Missing');
      }

      const rows = await dbClient.db
        .select({
          businessDate: serviceEntries.businessDate,
          totalEarningPaise: sql<number>`COALESCE(SUM(${serviceEntries.totalEarningPaise}), 0)`,
          servicesCount: sql<number>`COALESCE(SUM(${serviceEntries.quantity}), 0)`,
          entriesCount: count(),
        })
        .from(serviceEntries)
        .where(
          and(
            eq(serviceEntries.businessId, auth.businessId),
            eq(serviceEntries.locationId, auth.locationId),
            eq(serviceEntries.employeeId, auth.employeeId),
            eq(serviceEntries.status, 'ACTIVE'),
            gte(serviceEntries.businessDate, startDate),
            lte(serviceEntries.businessDate, targetDate),
          ),
        )
        .groupBy(serviceEntries.businessDate);

      const byDate = new Map(
        rows.map((r) => [
          r.businessDate,
          {
            totalEarningPaise: Number(r.totalEarningPaise),
            servicesCount: Number(r.servicesCount),
            entriesCount: Number(r.entriesCount),
          },
        ]),
      );

      const todayStats = byDate.get(targetDate) ?? {
        totalEarningPaise: 0,
        servicesCount: 0,
        entriesCount: 0,
      };

      const dto: EmployeeDailyReportDto = {
        role: 'EMPLOYEE',
        date: targetDate,
        isDayClosed: Boolean(closure),
        closedAtUtc: closure ? closure.closedAt.toISOString() : null,
        totalEarningPaise: todayStats.totalEarningPaise,
        servicesCount: todayStats.servicesCount,
        entriesCount: todayStats.entriesCount,
        dailySeries: seriesDates.map((d) => ({
          date: d,
          totalEarningPaise: byDate.get(d)?.totalEarningPaise ?? 0,
          servicesCount: byDate.get(d)?.servicesCount ?? 0,
        })),
      };

      return reply.code(200).send(dto);
    }

    // OWNER_ADMIN report
    const byEmployeeRows = await dbClient.db
      .select({
        employeeId: employees.id,
        employeeName: employees.displayName,
        totalRevenuePaise: sql<number>`COALESCE(SUM(${serviceEntries.totalRevenuePaise}), 0)`,
        totalEarningPaise: sql<number>`COALESCE(SUM(${serviceEntries.totalEarningPaise}), 0)`,
        servicesCount: sql<number>`COALESCE(SUM(${serviceEntries.quantity}), 0)`,
        entriesCount: count(),
      })
      .from(serviceEntries)
      .innerJoin(employees, eq(serviceEntries.employeeId, employees.id))
      .where(
        and(
          eq(serviceEntries.businessId, auth.businessId),
          eq(serviceEntries.locationId, auth.locationId),
          eq(serviceEntries.businessDate, targetDate),
          eq(serviceEntries.status, 'ACTIVE'),
        ),
      )
      .groupBy(employees.id, employees.displayName);

    const seriesRows = await dbClient.db
      .select({
        businessDate: serviceEntries.businessDate,
        totalRevenuePaise: sql<number>`COALESCE(SUM(${serviceEntries.totalRevenuePaise}), 0)`,
        totalEarningPaise: sql<number>`COALESCE(SUM(${serviceEntries.totalEarningPaise}), 0)`,
        servicesCount: sql<number>`COALESCE(SUM(${serviceEntries.quantity}), 0)`,
      })
      .from(serviceEntries)
      .where(
        and(
          eq(serviceEntries.businessId, auth.businessId),
          eq(serviceEntries.locationId, auth.locationId),
          eq(serviceEntries.status, 'ACTIVE'),
          gte(serviceEntries.businessDate, startDate),
          lte(serviceEntries.businessDate, targetDate),
        ),
      )
      .groupBy(serviceEntries.businessDate);

    const byEmployee = byEmployeeRows.map((r) => ({
      employeeId: r.employeeId,
      employeeName: r.employeeName,
      servicesCount: Number(r.servicesCount),
      entriesCount: Number(r.entriesCount),
      totalRevenuePaise: Number(r.totalRevenuePaise),
      totalEarningPaise: Number(r.totalEarningPaise),
    }));

    const totalRevenuePaise = byEmployee.reduce((s, r) => s + r.totalRevenuePaise, 0);
    const totalEarningPaise = byEmployee.reduce((s, r) => s + r.totalEarningPaise, 0);
    const servicesCount = byEmployee.reduce((s, r) => s + r.servicesCount, 0);
    const entriesCount = byEmployee.reduce((s, r) => s + r.entriesCount, 0);

    const seriesMap = new Map(
      seriesRows.map((r) => [
        r.businessDate,
        {
          totalRevenuePaise: Number(r.totalRevenuePaise),
          totalEarningPaise: Number(r.totalEarningPaise),
          servicesCount: Number(r.servicesCount),
        },
      ]),
    );

    const dto: AdminDailyReportDto = {
      role: 'OWNER_ADMIN',
      date: targetDate,
      isDayClosed: Boolean(closure),
      closedAtUtc: closure ? closure.closedAt.toISOString() : null,
      totalRevenuePaise,
      totalEarningPaise,
      remainingBeforeExpensesPaise: totalRevenuePaise - totalEarningPaise,
      servicesCount,
      entriesCount,
      byEmployee,
      dailySeries: seriesDates.map((d) => ({
        date: d,
        totalRevenuePaise: seriesMap.get(d)?.totalRevenuePaise ?? 0,
        totalEarningPaise: seriesMap.get(d)?.totalEarningPaise ?? 0,
        servicesCount: seriesMap.get(d)?.servicesCount ?? 0,
      })),
    };

    return reply.code(200).send(dto);
  });
}
