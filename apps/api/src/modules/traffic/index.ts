import { randomUUID } from 'node:crypto';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  type AdminTrafficViewDto,
  CreateTrafficResourceSchema,
  PatchTrafficResourceSchema,
  PatchTrafficStateSchema,
  type PublicTrafficDto,
} from '@salonlive/shared';
import { z } from 'zod';
import type { AppEnv } from '../../config/env.js';
import { writeAuditEvent } from '../../db/audit.js';
import type { DbClient } from '../../db/client.js';
import {
  businesses,
  locations,
  trafficEvents,
  trafficResources,
  trafficSettings,
  trafficState,
} from '../../db/schema.js';
import { assertCsrf, assertRole, resolveAuthContext } from '../../plugins/auth.js';
import { AppError } from '../../plugins/error-handler.js';
import {
  buildPublicTrafficDto,
  computeResourceCounts,
  loadPublicBrandingBySlug,
  loadPublicTrafficBySlug,
  type TrafficBroadcaster,
} from './snapshot.js';

/**
 * Traffic module (Phase 3): strictly decoupled from salon-management and earnings.
 * Only interacts with businesses, locations, traffic_* tables, and audit_events.
 */
export async function registerTrafficModule(
  app: FastifyInstance,
  deps: { dbClient: DbClient; env: AppEnv; broadcaster: TrafficBroadcaster },
): Promise<void> {
  const { dbClient, env, broadcaster } = deps;

  async function publishEventOutbox(
    eventId: string,
    locationId: string,
    snapshot: PublicTrafficDto,
    publicEnabled: boolean,
    slug: string,
  ): Promise<void> {
    try {
      if (publicEnabled) {
        broadcaster.publishSnapshot(locationId, snapshot);
      } else {
        broadcaster.notifyLocationUnavailable(locationId, slug);
      }
      await dbClient.db
        .update(trafficEvents)
        .set({ publishedAt: new Date() })
        .where(and(eq(trafficEvents.id, eventId), isNull(trafficEvents.publishedAt)));
    } catch {
      // Background outbox worker retries any unpublished traffic_events row
    }
  }

  async function getAdminTrafficView(businessId: string, locationId: string): Promise<AdminTrafficViewDto> {
    const [loc] = await dbClient.db
      .select({
        id: locations.id,
        slug: locations.slug,
        name: locations.name,
        businessName: businesses.name,
      })
      .from(locations)
      .innerJoin(businesses, eq(locations.businessId, businesses.id))
      .where(and(eq(locations.id, locationId), eq(locations.businessId, businessId)))
      .limit(1);

    if (!loc) {
      throw new AppError(404, 'Location Not Found');
    }

    const [state] = await dbClient.db
      .select()
      .from(trafficState)
      .where(and(eq(trafficState.businessId, businessId), eq(trafficState.locationId, locationId)))
      .limit(1);

    if (!state) {
      throw new AppError(404, 'Traffic State Not Initialized');
    }

    const [settings] = await dbClient.db
      .select()
      .from(trafficSettings)
      .where(
        and(eq(trafficSettings.businessId, businessId), eq(trafficSettings.locationId, locationId)),
      )
      .limit(1);

    const resources = await dbClient.db
      .select()
      .from(trafficResources)
      .where(
        and(
          eq(trafficResources.businessId, businessId),
          eq(trafficResources.locationId, locationId),
        ),
      )
      .orderBy(asc(trafficResources.internalLabel));

    const counts = computeResourceCounts(resources);
    const resourceSingular = settings?.resourceSingular ?? 'Stylist';
    const resourcePlural = settings?.resourcePlural ?? 'Stylists';
    const staleAfterMinutes = settings?.staleAfterMinutes ?? 30;

    const publicPreview = buildPublicTrafficDto({
      slug: loc.slug,
      businessName: loc.businessName,
      locationName: loc.name,
      isOpen: state.isOpen,
      crowdLevel: state.crowdLevel,
      waitingCount: state.waitingCount,
      waitMin: state.waitMin,
      waitMax: state.waitMax,
      updatedAt: state.updatedAt,
      version: state.version,
      resourceSingular,
      staleAfterMinutes,
      counts,
    });

    return {
      state: {
        isOpen: state.isOpen,
        crowdLevel: state.crowdLevel,
        waitingCount: state.waitingCount,
        waitMin: state.waitMin,
        waitMax: state.waitMax,
        updatedAtUtc: state.updatedAt.toISOString(),
        version: state.version,
      },
      settings: {
        resourceSingular,
        resourcePlural,
        staleAfterMinutes,
      },
      resources: resources.map((r) => ({
        id: r.id,
        resourceType: r.resourceType,
        internalLabel: r.internalLabel,
        active: r.active,
        status: r.status,
        updatedAtUtc: r.updatedAt.toISOString(),
      })),
      staffUtilization: counts.staffUtilization,
      publicPreview,
    };
  }

  // --- Admin Traffic Get ---
  app.get('/locations/:id/traffic', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const { id: locationId } = z.object({ id: z.string().uuid() }).parse(request.params);
    if (locationId !== auth.locationId) {
      throw new AppError(404, 'Location Not Found');
    }

    const view = await getAdminTrafficView(auth.businessId, locationId);
    return reply.code(200).send(view);
  });

  // --- Admin Traffic Update (Optimistic Version + Transactional Outbox) ---
  app.patch('/locations/:id/traffic', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const { id: locationId } = z.object({ id: z.string().uuid() }).parse(request.params);
    if (locationId !== auth.locationId) {
      throw new AppError(404, 'Location Not Found');
    }

    const body = PatchTrafficStateSchema.parse(request.body);
    const now = new Date();

    const committed = await dbClient.db.transaction(async (tx) => {
      const [loc] = await tx
        .select({
          id: locations.id,
          slug: locations.slug,
          name: locations.name,
          publicEnabled: locations.publicEnabled,
          businessName: businesses.name,
        })
        .from(locations)
        .innerJoin(businesses, eq(locations.businessId, businesses.id))
        .where(and(eq(locations.id, locationId), eq(locations.businessId, auth.businessId)))
        .limit(1);

      if (!loc) {
        throw new AppError(404, 'Location Not Found');
      }

      const [existing] = await tx
        .select()
        .from(trafficState)
        .where(and(eq(trafficState.businessId, auth.businessId), eq(trafficState.locationId, locationId)))
        .for('update')
        .limit(1);

      if (!existing) {
        throw new AppError(404, 'Traffic State Not Found');
      }

      if (existing.version !== body.version) {
        throw new AppError(
          409,
          'Version Conflict',
          'Live status was updated elsewhere. Reloading latest status.',
        );
      }

      const [settingsRow] = await tx
        .select()
        .from(trafficSettings)
        .where(
          and(eq(trafficSettings.businessId, auth.businessId), eq(trafficSettings.locationId, locationId)),
        )
        .for('update')
        .limit(1);

      const nextIsOpen = body.isOpen ?? existing.isOpen;
      const reopening = !existing.isOpen && nextIsOpen;

      let nextCrowdLevel = body.crowdLevel ?? existing.crowdLevel;
      if (!nextIsOpen) {
        nextCrowdLevel = 'CLOSED';
      } else if (reopening) {
        if (!body.crowdLevel || body.crowdLevel === 'CLOSED' || body.crowdLevel === 'UNKNOWN') {
          throw new AppError(
            400,
            'Select Current Crowd Level',
            'When reopening, select Quiet, Moderate, Busy, or Full.',
          );
        }
        nextCrowdLevel = body.crowdLevel;
      } else if (nextCrowdLevel === 'CLOSED') {
        throw new AppError(
          400,
          'Invalid Crowd Level',
          'Choose Quiet, Moderate, Busy, or Full while open.',
        );
      }

      // Do not restore stale wait counts/estimates when reopening unless supplied explicitly
      const nextWaitingCount = !nextIsOpen
        ? null
        : body.waitingCount !== undefined
          ? body.waitingCount
          : reopening
            ? null
            : existing.waitingCount;

      const nextWaitMin = !nextIsOpen
        ? null
        : body.waitMin !== undefined
          ? body.waitMin
          : reopening
            ? null
            : existing.waitMin;

      const nextWaitMax = !nextIsOpen
        ? null
        : body.waitMax !== undefined
          ? body.waitMax
          : reopening
            ? null
            : existing.waitMax;

      if (nextWaitMin !== null && nextWaitMax !== null && nextWaitMin > nextWaitMax) {
        throw new AppError(400, 'Invalid Wait Range', 'Minimum wait cannot exceed maximum wait.');
      }

      const nextSingular = body.resourceSingular ?? settingsRow?.resourceSingular ?? 'Stylist';
      const nextPlural = body.resourcePlural ?? settingsRow?.resourcePlural ?? 'Stylists';
      const nextStaleMinutes = body.staleAfterMinutes ?? settingsRow?.staleAfterMinutes ?? 30;

      if (
        settingsRow &&
        (body.resourceSingular !== undefined ||
          body.resourcePlural !== undefined ||
          body.staleAfterMinutes !== undefined)
      ) {
        await tx
          .update(trafficSettings)
          .set({
            resourceSingular: nextSingular,
            resourcePlural: nextPlural,
            staleAfterMinutes: nextStaleMinutes,
          })
          .where(eq(trafficSettings.id, settingsRow.id));
      }

      const nextVersion = existing.version + 1;

      await tx
        .update(trafficState)
        .set({
          isOpen: nextIsOpen,
          crowdLevel: nextCrowdLevel,
          waitingCount: nextWaitingCount,
          waitMin: nextWaitMin,
          waitMax: nextWaitMax,
          updatedAt: now,
          updatedBy: auth.userId,
          version: nextVersion,
        })
        .where(eq(trafficState.id, existing.id));

      const resources = await tx
        .select({ active: trafficResources.active, status: trafficResources.status })
        .from(trafficResources)
        .where(
          and(
            eq(trafficResources.businessId, auth.businessId),
            eq(trafficResources.locationId, locationId),
          ),
        );

      const counts = computeResourceCounts(resources);
      const snapshot = buildPublicTrafficDto({
        slug: loc.slug,
        businessName: loc.businessName,
        locationName: loc.name,
        isOpen: nextIsOpen,
        crowdLevel: nextCrowdLevel,
        waitingCount: nextWaitingCount,
        waitMin: nextWaitMin,
        waitMax: nextWaitMax,
        updatedAt: now,
        version: nextVersion,
        resourceSingular: nextSingular,
        staleAfterMinutes: nextStaleMinutes,
        counts,
      });

      const eventId = randomUUID();
      await tx.insert(trafficEvents).values({
        id: eventId,
        businessId: auth.businessId,
        locationId,
        version: nextVersion,
        safeSnapshotJson: snapshot as unknown as Record<string, unknown>,
        changedAt: now,
        publishedAt: null,
      });

      await writeAuditEvent(tx, {
        businessId: auth.businessId,
        actorId: auth.userId,
        entityType: 'traffic_state',
        entityId: existing.id,
        action: 'TRAFFIC_UPDATED',
        before: {
          isOpen: existing.isOpen,
          crowdLevel: existing.crowdLevel,
          waitingCount: existing.waitingCount,
          version: existing.version,
        },
        after: {
          isOpen: nextIsOpen,
          crowdLevel: nextCrowdLevel,
          waitingCount: nextWaitingCount,
          version: nextVersion,
        },
        occurredAt: now,
      });

      return { eventId, snapshot, publicEnabled: loc.publicEnabled, slug: loc.slug };
    });

    await publishEventOutbox(
      committed.eventId,
      locationId,
      committed.snapshot,
      committed.publicEnabled,
      committed.slug,
    );

    const view = await getAdminTrafficView(auth.businessId, locationId);
    return reply.code(200).send(view);
  });

  // --- Create Generic Traffic Resource (e.g. Chair, Stylist, Wash Bay) ---
  app.post('/locations/:id/resources', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const { id: locationId } = z.object({ id: z.string().uuid() }).parse(request.params);
    if (locationId !== auth.locationId) {
      throw new AppError(404, 'Location Not Found');
    }

    const body = CreateTrafficResourceSchema.parse(request.body);
    const now = new Date();
    const resourceId = randomUUID();

    const committed = await dbClient.db.transaction(async (tx) => {
      const [loc] = await tx
        .select({
          id: locations.id,
          slug: locations.slug,
          name: locations.name,
          publicEnabled: locations.publicEnabled,
          businessName: businesses.name,
        })
        .from(locations)
        .innerJoin(businesses, eq(locations.businessId, businesses.id))
        .where(and(eq(locations.id, locationId), eq(locations.businessId, auth.businessId)))
        .limit(1);

      if (!loc) throw new AppError(404, 'Location Not Found');

      const [state] = await tx
        .select()
        .from(trafficState)
        .where(and(eq(trafficState.businessId, auth.businessId), eq(trafficState.locationId, locationId)))
        .for('update')
        .limit(1);
      if (!state) throw new AppError(404, 'Traffic State Not Found');

      const [settings] = await tx
        .select()
        .from(trafficSettings)
        .where(
          and(eq(trafficSettings.businessId, auth.businessId), eq(trafficSettings.locationId, locationId)),
        )
        .limit(1);

      await tx.insert(trafficResources).values({
        id: resourceId,
        businessId: auth.businessId,
        locationId,
        resourceType: body.resourceType,
        internalLabel: body.internalLabel,
        employeeId: null,
        active: true,
        status: body.status,
        updatedAt: now,
      });

      const nextVersion = state.version + 1;
      await tx
        .update(trafficState)
        .set({ version: nextVersion, updatedAt: now, updatedBy: auth.userId })
        .where(eq(trafficState.id, state.id));

      const allResources = await tx
        .select({ active: trafficResources.active, status: trafficResources.status })
        .from(trafficResources)
        .where(
          and(
            eq(trafficResources.businessId, auth.businessId),
            eq(trafficResources.locationId, locationId),
          ),
        );

      const snapshot = buildPublicTrafficDto({
        slug: loc.slug,
        businessName: loc.businessName,
        locationName: loc.name,
        isOpen: state.isOpen,
        crowdLevel: state.crowdLevel,
        waitingCount: state.waitingCount,
        waitMin: state.waitMin,
        waitMax: state.waitMax,
        updatedAt: now,
        version: nextVersion,
        resourceSingular: settings?.resourceSingular ?? 'Stylist',
        staleAfterMinutes: settings?.staleAfterMinutes ?? 30,
        counts: computeResourceCounts(allResources),
      });

      const eventId = randomUUID();
      await tx.insert(trafficEvents).values({
        id: eventId,
        businessId: auth.businessId,
        locationId,
        version: nextVersion,
        safeSnapshotJson: snapshot as unknown as Record<string, unknown>,
        changedAt: now,
        publishedAt: null,
      });

      await writeAuditEvent(tx, {
        businessId: auth.businessId,
        actorId: auth.userId,
        entityType: 'traffic_resource',
        entityId: resourceId,
        action: 'TRAFFIC_RESOURCE_CREATED',
        after: { internalLabel: body.internalLabel, resourceType: body.resourceType, status: body.status },
        occurredAt: now,
      });

      return { eventId, snapshot, publicEnabled: loc.publicEnabled, slug: loc.slug };
    });

    await publishEventOutbox(
      committed.eventId,
      locationId,
      committed.snapshot,
      committed.publicEnabled,
      committed.slug,
    );

    const view = await getAdminTrafficView(auth.businessId, locationId);
    return reply.code(201).send(view);
  });

  // --- Update Generic Traffic Resource Status / Label / Active ---
  app.patch('/locations/:id/resources/:resourceId', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const { id: locationId, resourceId } = z
      .object({ id: z.string().uuid(), resourceId: z.string().uuid() })
      .parse(request.params);

    if (locationId !== auth.locationId) {
      throw new AppError(404, 'Location Not Found');
    }

    const body = PatchTrafficResourceSchema.parse(request.body);
    if (
      body.internalLabel === undefined &&
      body.status === undefined &&
      body.active === undefined
    ) {
      throw new AppError(400, 'No Updates Provided');
    }

    const now = new Date();

    const committed = await dbClient.db.transaction(async (tx) => {
      const [loc] = await tx
        .select({
          id: locations.id,
          slug: locations.slug,
          name: locations.name,
          publicEnabled: locations.publicEnabled,
          businessName: businesses.name,
        })
        .from(locations)
        .innerJoin(businesses, eq(locations.businessId, businesses.id))
        .where(and(eq(locations.id, locationId), eq(locations.businessId, auth.businessId)))
        .limit(1);

      if (!loc) throw new AppError(404, 'Location Not Found');

      const [state] = await tx
        .select()
        .from(trafficState)
        .where(and(eq(trafficState.businessId, auth.businessId), eq(trafficState.locationId, locationId)))
        .for('update')
        .limit(1);
      if (!state) throw new AppError(404, 'Traffic State Not Found');

      const [existing] = await tx
        .select()
        .from(trafficResources)
        .where(
          and(
            eq(trafficResources.id, resourceId),
            eq(trafficResources.businessId, auth.businessId),
            eq(trafficResources.locationId, locationId),
          ),
        )
        .for('update')
        .limit(1);

      if (!existing) {
        throw new AppError(404, 'Traffic Resource Not Found');
      }

      const [settings] = await tx
        .select()
        .from(trafficSettings)
        .where(
          and(eq(trafficSettings.businessId, auth.businessId), eq(trafficSettings.locationId, locationId)),
        )
        .limit(1);

      const nextLabel = body.internalLabel ?? existing.internalLabel;
      const nextStatus = body.status ?? existing.status;
      const nextActive = body.active ?? existing.active;

      await tx
        .update(trafficResources)
        .set({
          internalLabel: nextLabel,
          status: nextStatus,
          active: nextActive,
          updatedAt: now,
        })
        .where(eq(trafficResources.id, existing.id));

      const nextVersion = state.version + 1;
      await tx
        .update(trafficState)
        .set({ version: nextVersion, updatedAt: now, updatedBy: auth.userId })
        .where(eq(trafficState.id, state.id));

      const allResources = await tx
        .select({ active: trafficResources.active, status: trafficResources.status })
        .from(trafficResources)
        .where(
          and(
            eq(trafficResources.businessId, auth.businessId),
            eq(trafficResources.locationId, locationId),
          ),
        );

      const snapshot = buildPublicTrafficDto({
        slug: loc.slug,
        businessName: loc.businessName,
        locationName: loc.name,
        isOpen: state.isOpen,
        crowdLevel: state.crowdLevel,
        waitingCount: state.waitingCount,
        waitMin: state.waitMin,
        waitMax: state.waitMax,
        updatedAt: now,
        version: nextVersion,
        resourceSingular: settings?.resourceSingular ?? 'Stylist',
        staleAfterMinutes: settings?.staleAfterMinutes ?? 30,
        counts: computeResourceCounts(allResources),
      });

      const eventId = randomUUID();
      await tx.insert(trafficEvents).values({
        id: eventId,
        businessId: auth.businessId,
        locationId,
        version: nextVersion,
        safeSnapshotJson: snapshot as unknown as Record<string, unknown>,
        changedAt: now,
        publishedAt: null,
      });

      await writeAuditEvent(tx, {
        businessId: auth.businessId,
        actorId: auth.userId,
        entityType: 'traffic_resource',
        entityId: existing.id,
        action: 'TRAFFIC_RESOURCE_UPDATED',
        before: { internalLabel: existing.internalLabel, status: existing.status, active: existing.active },
        after: { internalLabel: nextLabel, status: nextStatus, active: nextActive },
        occurredAt: now,
      });

      return { eventId, snapshot, publicEnabled: loc.publicEnabled, slug: loc.slug };
    });

    await publishEventOutbox(
      committed.eventId,
      locationId,
      committed.snapshot,
      committed.publicEnabled,
      committed.slug,
    );

    const view = await getAdminTrafficView(auth.businessId, locationId);
    return reply.code(200).send(view);
  });

  // --- Anonymous Public Traffic Snapshot ---
  app.get(
    '/public/locations/:slug/traffic',
    {
      config: {
        rateLimit: {
          max: 120,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const { slug } = z.object({ slug: z.string().trim().toLowerCase().min(1).max(120) }).parse(request.params);
      const found = await loadPublicTrafficBySlug(dbClient, slug);
      if (!found) {
        throw new AppError(404, 'Location Not Found');
      }

      return reply
        .header('Cache-Control', 'no-store')
        .code(200)
        .send(found.dto);
    },
  );

  // --- Anonymous Public Branding ---
  app.get(
    '/public/locations/:slug/branding',
    {
      config: {
        rateLimit: {
          max: 120,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const { slug } = z.object({ slug: z.string().trim().toLowerCase().min(1).max(120) }).parse(request.params);
      const branding = await loadPublicBrandingBySlug(dbClient, slug);
      if (!branding) {
        throw new AppError(404, 'Location Not Found');
      }

      return reply
        .header('Cache-Control', 'public, max-age=60')
        .code(200)
        .send(branding);
    },
  );
}
