import { and, asc, eq, isNull } from 'drizzle-orm';
import type { CrowdLevel, PublicBrandingDto, PublicTrafficDto } from '@salonlive/shared';
import type { DbClient } from '../../db/client.js';
import {
  businesses,
  locations,
  trafficEvents,
  trafficResources,
  trafficSettings,
  trafficState,
} from '../../db/schema.js';

export interface ResourceCounts {
  available: number;
  busy: number;
  onBreak: number;
  offDuty: number;
  totalOnDuty: number;
  staffUtilization: number | null;
}

export function computeResourceCounts(
  resources: { active: boolean; status: 'AVAILABLE' | 'BUSY' | 'ON_BREAK' | 'OFF_DUTY' }[],
): ResourceCounts {
  let available = 0;
  let busy = 0;
  let onBreak = 0;
  let offDuty = 0;

  for (const r of resources) {
    if (!r.active) continue;
    if (r.status === 'AVAILABLE') available += 1;
    else if (r.status === 'BUSY') busy += 1;
    else if (r.status === 'ON_BREAK') onBreak += 1;
    else if (r.status === 'OFF_DUTY') offDuty += 1;
  }

  const totalOnDuty = available + busy + onBreak;
  const activeDenominator = available + busy;
  const staffUtilization = activeDenominator > 0 ? busy / activeDenominator : null;

  return {
    available,
    busy,
    onBreak,
    offDuty,
    totalOnDuty,
    staffUtilization,
  };
}

export function buildPublicTrafficDto(params: {
  slug: string;
  businessName: string;
  locationName: string;
  isOpen: boolean;
  crowdLevel: CrowdLevel;
  waitingCount: number | null;
  waitMin: number | null;
  waitMax: number | null;
  updatedAt: Date;
  version: number;
  resourceSingular: string;
  staleAfterMinutes: number;
  counts: ResourceCounts;
}): PublicTrafficDto {
  const displayName =
    params.locationName === params.businessName
      ? params.businessName
      : `${params.businessName} • ${params.locationName}`;

  if (!params.isOpen) {
    return {
      slug: params.slug,
      displayName,
      isOpen: false,
      crowdLevel: 'CLOSED',
      availableCount: 0,
      busyCount: 0,
      onBreakCount: 0,
      waitingCount: null,
      estimatedWaitMin: null,
      estimatedWaitMax: null,
      resourceLabel: params.resourceSingular,
      updatedAtUtc: params.updatedAt.toISOString(),
      staleAfterMinutes: params.staleAfterMinutes,
      version: params.version,
    };
  }

  return {
    slug: params.slug,
    displayName,
    isOpen: true,
    crowdLevel: params.crowdLevel,
    availableCount: params.counts.available,
    busyCount: params.counts.busy,
    onBreakCount: params.counts.onBreak,
    waitingCount: params.waitingCount,
    estimatedWaitMin: params.waitMin,
    estimatedWaitMax: params.waitMax,
    resourceLabel: params.resourceSingular,
    updatedAtUtc: params.updatedAt.toISOString(),
    staleAfterMinutes: params.staleAfterMinutes,
    version: params.version,
  };
}

export async function loadPublicTrafficBySlug(
  dbClient: DbClient,
  slug: string,
): Promise<{ locationId: string; dto: PublicTrafficDto } | null> {
  const rows = await dbClient.db
    .select({
      locationId: locations.id,
      slug: locations.slug,
      locationName: locations.name,
      businessId: businesses.id,
      businessName: businesses.name,
    })
    .from(locations)
    .innerJoin(businesses, eq(locations.businessId, businesses.id))
    .where(
      and(
        eq(locations.slug, slug),
        eq(locations.active, true),
        eq(locations.publicEnabled, true),
        eq(businesses.active, true),
      ),
    )
    .limit(1);

  const loc = rows[0];
  if (!loc) return null;

  const [state] = await dbClient.db
    .select()
    .from(trafficState)
    .where(eq(trafficState.locationId, loc.locationId))
    .limit(1);

  if (!state) return null;

  const [settings] = await dbClient.db
    .select()
    .from(trafficSettings)
    .where(eq(trafficSettings.locationId, loc.locationId))
    .limit(1);

  const resources = await dbClient.db
    .select({
      active: trafficResources.active,
      status: trafficResources.status,
    })
    .from(trafficResources)
    .where(
      and(
        eq(trafficResources.businessId, loc.businessId),
        eq(trafficResources.locationId, loc.locationId),
      ),
    );

  const counts = computeResourceCounts(resources);
  const dto = buildPublicTrafficDto({
    slug: loc.slug,
    businessName: loc.businessName,
    locationName: loc.locationName,
    isOpen: state.isOpen,
    crowdLevel: state.crowdLevel,
    waitingCount: state.waitingCount,
    waitMin: state.waitMin,
    waitMax: state.waitMax,
    updatedAt: state.updatedAt,
    version: state.version,
    resourceSingular: settings?.resourceSingular ?? 'Stylist',
    staleAfterMinutes: settings?.staleAfterMinutes ?? 30,
    counts,
  });

  return { locationId: loc.locationId, dto };
}

export async function loadPublicBrandingBySlug(
  dbClient: DbClient,
  slug: string,
): Promise<PublicBrandingDto | null> {
  const rows = await dbClient.db
    .select({
      locationId: locations.id,
      slug: locations.slug,
      locationName: locations.name,
      city: locations.city,
      areaName: locations.areaName,
      pincode: locations.pincode,
      addressLine: locations.addressLine,
      businessName: businesses.name,
    })
    .from(locations)
    .innerJoin(businesses, eq(locations.businessId, businesses.id))
    .where(
      and(
        eq(locations.slug, slug),
        eq(locations.active, true),
        eq(locations.publicEnabled, true),
        eq(businesses.active, true),
      ),
    )
    .limit(1);

  const loc = rows[0];
  if (!loc) return null;

  const [settings] = await dbClient.db
    .select({
      resourceSingular: trafficSettings.resourceSingular,
      resourcePlural: trafficSettings.resourcePlural,
    })
    .from(trafficSettings)
    .where(eq(trafficSettings.locationId, loc.locationId))
    .limit(1);

  const displayName =
    loc.locationName === loc.businessName
      ? loc.businessName
      : `${loc.businessName} • ${loc.locationName}`;

  return {
    slug: loc.slug,
    displayName,
    resourceSingular: settings?.resourceSingular ?? 'Stylist',
    resourcePlural: settings?.resourcePlural ?? 'Stylists',
    city: loc.city ?? null,
    areaName: loc.areaName ?? null,
    pincode: loc.pincode ?? null,
    addressLine: loc.addressLine ?? null,
  };
}

export interface TrafficBroadcaster {
  publishSnapshot(locationId: string, dto: PublicTrafficDto): void;
  notifyLocationUnavailable(locationId: string, slug: string): void;
}

/**
 * Retries unpublished traffic_events outbox rows and marks them published.
 */
export async function flushTrafficOutbox(
  dbClient: DbClient,
  broadcaster: TrafficBroadcaster,
): Promise<number> {
  const pending = await dbClient.db
    .select({
      id: trafficEvents.id,
      locationId: trafficEvents.locationId,
      safeSnapshotJson: trafficEvents.safeSnapshotJson,
      publicEnabled: locations.publicEnabled,
      locationActive: locations.active,
      businessActive: businesses.active,
      slug: locations.slug,
    })
    .from(trafficEvents)
    .innerJoin(locations, eq(trafficEvents.locationId, locations.id))
    .innerJoin(businesses, eq(locations.businessId, businesses.id))
    .where(isNull(trafficEvents.publishedAt))
    .orderBy(asc(trafficEvents.changedAt), asc(trafficEvents.version))
    .limit(50);

  let flushed = 0;
  const now = new Date();

  for (const row of pending) {
    if (row.publicEnabled && row.locationActive && row.businessActive) {
      broadcaster.publishSnapshot(row.locationId, row.safeSnapshotJson as unknown as PublicTrafficDto);
    } else {
      broadcaster.notifyLocationUnavailable(row.locationId, row.slug);
    }

    await dbClient.db
      .update(trafficEvents)
      .set({ publishedAt: now })
      .where(and(eq(trafficEvents.id, row.id), isNull(trafficEvents.publishedAt)));

    flushed += 1;
  }

  return flushed;
}
