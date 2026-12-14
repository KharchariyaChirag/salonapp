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
        city: loc.city ?? null,
        areaName: loc.areaName ?? null,
        pincode: loc.pincode ?? null,
        addressLine: loc.addressLine ?? null,
        latitude: loc.latitude !== null ? Number(loc.latitude) : null,
        longitude: loc.longitude !== null ? Number(loc.longitude) : null,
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
    const hasLocationUpdate =
      body.locationName !== undefined ||
      body.publicEnabled !== undefined ||
      body.city !== undefined ||
      body.areaName !== undefined ||
      body.pincode !== undefined ||
      body.addressLine !== undefined ||
      body.latitude !== undefined ||
      body.longitude !== undefined;

    if (body.name === undefined && !hasLocationUpdate) {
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

      if (hasLocationUpdate) {
        const [prevLoc] = await tx
          .select({
            name: locations.name,
            slug: locations.slug,
            publicEnabled: locations.publicEnabled,
            city: locations.city,
            areaName: locations.areaName,
            pincode: locations.pincode,
            addressLine: locations.addressLine,
            latitude: locations.latitude,
            longitude: locations.longitude,
          })
          .from(locations)
          .where(and(eq(locations.businessId, auth.businessId), eq(locations.id, auth.locationId)))
          .limit(1);

        const locationPatch: Partial<typeof locations.$inferInsert> = {
          ...(body.locationName !== undefined ? { name: body.locationName } : {}),
          ...(body.publicEnabled !== undefined ? { publicEnabled: body.publicEnabled } : {}),
          ...(body.city !== undefined ? { city: body.city } : {}),
          ...(body.areaName !== undefined ? { areaName: body.areaName } : {}),
          ...(body.pincode !== undefined ? { pincode: body.pincode } : {}),
          ...(body.addressLine !== undefined ? { addressLine: body.addressLine } : {}),
          ...(body.latitude !== undefined
            ? { latitude: body.latitude !== null ? body.latitude.toFixed(6) : null }
            : {}),
          ...(body.longitude !== undefined
            ? { longitude: body.longitude !== null ? body.longitude.toFixed(6) : null }
            : {}),
        };

        await tx
          .update(locations)
          .set(locationPatch)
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
          before: prevLoc
            ? {
                name: prevLoc.name,
                publicEnabled: prevLoc.publicEnabled,
                city: prevLoc.city,
                areaName: prevLoc.areaName,
                pincode: prevLoc.pincode,
                addressLine: prevLoc.addressLine,
                latitude: prevLoc.latitude !== null ? Number(prevLoc.latitude) : null,
                longitude: prevLoc.longitude !== null ? Number(prevLoc.longitude) : null,
              }
            : null,
          after: {
            ...(body.locationName !== undefined ? { name: body.locationName } : {}),
            ...(body.publicEnabled !== undefined ? { publicEnabled: body.publicEnabled } : {}),
            ...(body.city !== undefined ? { city: body.city } : {}),
            ...(body.areaName !== undefined ? { areaName: body.areaName } : {}),
            ...(body.pincode !== undefined ? { pincode: body.pincode } : {}),
            ...(body.addressLine !== undefined ? { addressLine: body.addressLine } : {}),
            ...(body.latitude !== undefined ? { latitude: body.latitude } : {}),
            ...(body.longitude !== undefined ? { longitude: body.longitude } : {}),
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
