import { and, count, eq, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { type BusinessSummaryDto, UpdateBusinessSchema } from '@salonlive/shared';
import type { AppEnv } from '../../config/env.js';
import { writeAuditEvent } from '../../db/audit.js';
import type { DbClient } from '../../db/client.js';
import {
  businesses,
  employees,
  employeeServiceRates,
  locations,
  services,
} from '../../db/schema.js';
import { assertCsrf, assertRole, resolveAuthContext } from '../../plugins/auth.js';
import { AppError } from '../../plugins/error-handler.js';

export async function registerBusinessesModule(
  app: FastifyInstance,
  deps: {
    dbClient: DbClient;
    env: AppEnv;
    onLocationPublicDisabled?: (locationId: string, slug: string) => void;
  },
): Promise<void> {
  const { dbClient, env, onLocationPublicDisabled } = deps;

  app.get('/business', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);

    const bizRows = await dbClient.db
      .select()
      .from(businesses)
      .where(eq(businesses.id, auth.businessId))
      .limit(1);
    const biz = bizRows[0];
    if (!biz) {
      throw new AppError(404, 'Business Not Found');
    }

    const locRows = await dbClient.db
      .select()
      .from(locations)
      .where(and(eq(locations.businessId, auth.businessId), eq(locations.id, auth.locationId)))
      .limit(1);
    const loc = locRows[0];
    if (!loc) {
      throw new AppError(404, 'Location Not Found');
    }

    let onboarding: BusinessSummaryDto['onboarding'];
    if (auth.role === 'OWNER_ADMIN') {
      const [svcCountRow] = await dbClient.db
        .select({ total: count() })
        .from(services)
        .where(and(eq(services.businessId, auth.businessId), eq(services.active, true)));

      const [empCountRow] = await dbClient.db
        .select({ total: count() })
        .from(employees)
        .where(and(eq(employees.businessId, auth.businessId), eq(employees.active, true)));

      const [activeRatesRow] = await dbClient.db
        .select({ total: count() })
        .from(employeeServiceRates)
        .innerJoin(employees, eq(employeeServiceRates.employeeId, employees.id))
        .innerJoin(services, eq(employeeServiceRates.serviceId, services.id))
        .where(
          and(
            eq(employeeServiceRates.businessId, auth.businessId),
            eq(employees.active, true),
            eq(services.active, true),
            isNull(employeeServiceRates.effectiveTo),
          ),
        );

      const servicesCount = svcCountRow?.total ?? 0;
      const employeesCount = empCountRow?.total ?? 0;
      const ratesCount = activeRatesRow?.total ?? 0;
      const expectedPairs = servicesCount * employeesCount;
      const missingRatePairsCount = Math.max(0, expectedPairs - ratesCount);

      onboarding = {
        servicesCount,
        employeesCount,
        ratesCount,
        missingRatePairsCount,
      };
    }

    const dto: BusinessSummaryDto = {
      business: {
        id: biz.id,
        name: biz.name,
        type: biz.type,
        timezone: biz.timezone,
        currency: biz.currency,
      },
      location: {
        id: loc.id,
        name: loc.name,
        slug: loc.slug,
        publicEnabled: loc.publicEnabled,
      },
      ...(onboarding ? { onboarding } : {}),
    };

    return reply.code(200).send(dto);
  });

  app.patch('/business', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const body = UpdateBusinessSchema.parse(request.body);
    if (
      body.name === undefined &&
      body.locationName === undefined &&
      body.publicEnabled === undefined
    ) {
      throw new AppError(400, 'No Updates Provided', 'Provide at least one field to update.');
    }

    let disabledSlug: string | null = null;

    await dbClient.db.transaction(async (tx) => {
      if (body.name !== undefined) {
        const [prevBiz] = await tx
          .select({ name: businesses.name })
          .from(businesses)
          .where(eq(businesses.id, auth.businessId))
          .limit(1);

        await tx
          .update(businesses)
          .set({ name: body.name })
          .where(eq(businesses.id, auth.businessId));

        await writeAuditEvent(tx, {
          businessId: auth.businessId,
          actorId: auth.userId,
          entityType: 'business',
          entityId: auth.businessId,
          action: 'BUSINESS_UPDATED',
          before: prevBiz ?? null,
          after: { name: body.name },
        });
      }

      if (body.locationName !== undefined || body.publicEnabled !== undefined) {
        const [prevLoc] = await tx
          .select({
            name: locations.name,
            slug: locations.slug,
            publicEnabled: locations.publicEnabled,
          })
          .from(locations)
          .where(and(eq(locations.businessId, auth.businessId), eq(locations.id, auth.locationId)))
          .limit(1);

        await tx
          .update(locations)
          .set({
            ...(body.locationName !== undefined ? { name: body.locationName } : {}),
            ...(body.publicEnabled !== undefined ? { publicEnabled: body.publicEnabled } : {}),
          })
          .where(and(eq(locations.businessId, auth.businessId), eq(locations.id, auth.locationId)));

        if (prevLoc && prevLoc.publicEnabled && body.publicEnabled === false) {
          disabledSlug = prevLoc.slug;
        }

        await writeAuditEvent(tx, {
          businessId: auth.businessId,
          actorId: auth.userId,
          entityType: 'location',
          entityId: auth.locationId,
          action: 'LOCATION_UPDATED',
          before: prevLoc ? { name: prevLoc.name, publicEnabled: prevLoc.publicEnabled } : null,
          after: {
            ...(body.locationName !== undefined ? { name: body.locationName } : {}),
            ...(body.publicEnabled !== undefined ? { publicEnabled: body.publicEnabled } : {}),
          },
        });
      }
    });

    if (disabledSlug) {
      onLocationPublicDisabled?.(auth.locationId, disabledSlug);
    }

    return reply.code(200).send({ updated: true });
  });
}
