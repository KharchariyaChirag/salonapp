import { and, asc, desc, eq, like, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  calculateDistanceKm,
  PublicMarketplaceQuerySchema,
  type PublicMarketplaceProductDto,
  type PublicMarketplaceProductsResponse,
  type PublicMarketplaceSalonsResponse,
  type PublicShopAreasResponse,
  type PublicShopSalonSummary,
} from '@salonlive/shared';
import type { DbClient } from '../../db/client.js';
import { businesses, locations, products, trafficSettings, trafficState } from '../../db/schema.js';

function formatDisplayName(businessName: string, locationName: string): string {
  return locationName === businessName ? businessName : `${businessName} • ${locationName}`;
}

export async function registerCommerceMarketplaceRoutes(
  app: FastifyInstance,
  deps: { dbClient: DbClient },
): Promise<void> {
  const { dbClient } = deps;

  // --- Anonymous Public Areas & Pincodes Directory ---
  app.get(
    '/public/shop/areas',
    {
      config: {
        rateLimit: {
          max: 120,
          timeWindow: '1 minute',
        },
      },
    },
    async (_request, reply) => {
      const rows = await dbClient.db
        .select({
          city: locations.city,
          areaName: locations.areaName,
          pincode: locations.pincode,
        })
        .from(locations)
        .innerJoin(businesses, eq(locations.businessId, businesses.id))
        .where(
          and(
            eq(locations.active, true),
            eq(locations.publicEnabled, true),
            eq(businesses.active, true),
          ),
        );

      const citySet = new Set<string>();
      const areaMap = new Map<
        string,
        { city: string | null; areaName: string; pincode: string | null; salonCount: number }
      >();

      for (const r of rows) {
        if (r.city) citySet.add(r.city);
        const label = r.areaName ?? r.city ?? r.pincode;
        if (!label) continue;
        const key = `${(r.city ?? '').toLowerCase()}|${label.toLowerCase()}|${r.pincode ?? ''}`;
        const prev = areaMap.get(key);
        if (prev) {
          prev.salonCount += 1;
        } else {
          areaMap.set(key, {
            city: r.city ?? null,
            areaName: label,
            pincode: r.pincode ?? null,
            salonCount: 1,
          });
        }
      }

      const payload: PublicShopAreasResponse = {
        cities: Array.from(citySet).sort((a, b) => a.localeCompare(b)),
        areas: Array.from(areaMap.values()).sort(
          (a, b) => b.salonCount - a.salonCount || a.areaName.localeCompare(b.areaName),
        ),
      };

      return reply.header('Cache-Control', 'public, max-age=60').code(200).send(payload);
    },
  );

  // --- Anonymous Public Nearby Salons with Product Counts & Live Traffic Badges ---
  app.get(
    '/public/shop/salons',
    {
      config: {
        rateLimit: {
          max: 120,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const query = PublicMarketplaceQuerySchema.parse(request.query);
      const hasCoords = query.lat !== undefined && query.lng !== undefined;

      const conditions = [
        eq(locations.active, true),
        eq(locations.publicEnabled, true),
        eq(businesses.active, true),
      ];
      if (query.city) {
        conditions.push(eq(locations.city, query.city));
      }
      if (query.pincode) {
        conditions.push(eq(locations.pincode, query.pincode));
      }
      if (query.area) {
        const areaPattern = `%${query.area}%`;
        conditions.push(or(like(locations.areaName, areaPattern), eq(locations.pincode, query.area))!);
      }
      if (query.openNowOnly) {
        conditions.push(eq(trafficState.isOpen, true));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            like(businesses.name, pattern),
            like(locations.name, pattern),
            like(locations.areaName, pattern),
            like(locations.city, pattern),
            like(locations.pincode, pattern),
          )!,
        );
      }

      const rows = await dbClient.db
        .select({
          locationId: locations.id,
          slug: locations.slug,
          locationName: locations.name,
          businessName: businesses.name,
          city: locations.city,
          areaName: locations.areaName,
          pincode: locations.pincode,
          addressLine: locations.addressLine,
          latitude: locations.latitude,
          longitude: locations.longitude,
          isOpen: trafficState.isOpen,
          crowdLevel: trafficState.crowdLevel,
          waitMin: trafficState.waitMin,
          waitMax: trafficState.waitMax,
          trafficUpdatedAt: trafficState.updatedAt,
          staleAfterMinutes: trafficSettings.staleAfterMinutes,
          activeProductsCount: sql<number>`COALESCE((SELECT COUNT(*) FROM products p WHERE p.location_id = ${locations.id} AND p.active = true), 0)`,
        })
        .from(locations)
        .innerJoin(businesses, eq(locations.businessId, businesses.id))
        .leftJoin(trafficState, eq(trafficState.locationId, locations.id))
        .leftJoin(trafficSettings, eq(trafficSettings.locationId, locations.id))
        .where(and(...conditions))
        .orderBy(desc(trafficState.isOpen), asc(businesses.name))
        .limit(100);

      const items: (PublicShopSalonSummary & { _dist?: number | null })[] = rows
        .filter((r) => Number(r.activeProductsCount) > 0)
        .map((r) => {
          const lat = r.latitude !== null ? Number(r.latitude) : null;
          const lng = r.longitude !== null ? Number(r.longitude) : null;
          const dist =
            hasCoords && lat !== null && lng !== null
              ? calculateDistanceKm(query.lat!, query.lng!, lat, lng)
              : null;
          const isOpen = Boolean(r.isOpen);
          return {
            slug: r.slug,
            displayName: formatDisplayName(r.businessName, r.locationName),
            city: r.city ?? null,
            areaName: r.areaName ?? null,
            pincode: r.pincode ?? null,
            addressLine: r.addressLine ?? null,
            latitude: lat,
            longitude: lng,
            isOpen,
            crowdLevel: isOpen ? (r.crowdLevel ?? 'UNKNOWN') : 'CLOSED',
            estimatedWaitMin: isOpen ? (r.waitMin ?? null) : null,
            estimatedWaitMax: isOpen ? (r.waitMax ?? null) : null,
            trafficUpdatedAtUtc: r.trafficUpdatedAt ? r.trafficUpdatedAt.toISOString() : null,
            staleAfterMinutes: r.staleAfterMinutes ?? 30,
            activeProductsCount: Number(r.activeProductsCount),
            _dist: dist,
          };
        });

      if (hasCoords) {
        items.sort((a, b) => {
          if (a._dist != null && b._dist != null) return a._dist - b._dist;
          if (a._dist != null) return -1;
          if (b._dist != null) return 1;
          return a.displayName.localeCompare(b.displayName);
        });
      }

      const offset = (query.page - 1) * query.limit;
      const sliced = items.slice(offset, offset + query.limit).map(({ _dist: _, ...rest }) => rest);

      const payload: PublicMarketplaceSalonsResponse = {
        items: sliced,
        total: items.length,
      };

      return reply.header('Cache-Control', 'no-store').code(200).send(payload);
    },
  );

  // --- Anonymous Marketplace Products Catalog (Area/Pincode Filters, Live Crowd, Optional Near-Me Sort) ---
  app.get(
    '/public/shop/products',
    {
      config: {
        rateLimit: {
          max: 120,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const query = PublicMarketplaceQuerySchema.parse(request.query);
      const hasCoords = query.lat !== undefined && query.lng !== undefined;
      const offset = (query.page - 1) * query.limit;

      const conditions = [
        eq(products.active, true),
        eq(locations.active, true),
        eq(locations.publicEnabled, true),
        eq(businesses.active, true),
      ];

      if (query.city) {
        conditions.push(eq(locations.city, query.city));
      }
      if (query.pincode) {
        conditions.push(eq(locations.pincode, query.pincode));
      }
      if (query.area) {
        const areaPattern = `%${query.area}%`;
        conditions.push(or(like(locations.areaName, areaPattern), eq(locations.pincode, query.area))!);
      }
      if (query.category) {
        conditions.push(eq(products.category, query.category));
      }
      if (query.inStockOnly) {
        conditions.push(sql`${products.availableQty} > 0`);
      }
      if (query.openNowOnly) {
        conditions.push(eq(trafficState.isOpen, true));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            like(products.name, pattern),
            like(products.brand, pattern),
            like(products.category, pattern),
            like(businesses.name, pattern),
            like(locations.name, pattern),
            like(locations.areaName, pattern),
            like(locations.pincode, pattern),
          )!,
        );
      }

      const categoryRows = await dbClient.db
        .selectDistinct({ category: products.category })
        .from(products)
        .innerJoin(locations, eq(products.locationId, locations.id))
        .innerJoin(businesses, eq(locations.businessId, businesses.id))
        .where(
          and(
            eq(products.active, true),
            eq(locations.active, true),
            eq(locations.publicEnabled, true),
            eq(businesses.active, true),
          ),
        )
        .orderBy(asc(products.category));

      const rows = await dbClient.db
        .select({
          product: products,
          slug: locations.slug,
          locationName: locations.name,
          businessName: businesses.name,
          city: locations.city,
          areaName: locations.areaName,
          pincode: locations.pincode,
          addressLine: locations.addressLine,
          latitude: locations.latitude,
          longitude: locations.longitude,
          isOpen: trafficState.isOpen,
          crowdLevel: trafficState.crowdLevel,
          waitMin: trafficState.waitMin,
          waitMax: trafficState.waitMax,
          trafficUpdatedAt: trafficState.updatedAt,
          staleAfterMinutes: trafficSettings.staleAfterMinutes,
        })
        .from(products)
        .innerJoin(locations, eq(products.locationId, locations.id))
        .innerJoin(businesses, eq(locations.businessId, businesses.id))
        .leftJoin(trafficState, eq(trafficState.locationId, locations.id))
        .leftJoin(trafficSettings, eq(trafficSettings.locationId, locations.id))
        .where(and(...conditions))
        .orderBy(
          desc(sql`${products.availableQty} > 0`),
          desc(trafficState.isOpen),
          desc(products.updatedAt),
        )
        .limit(250);

      const mapped: PublicMarketplaceProductDto[] = rows.map((r) => {
        const lat = r.latitude !== null ? Number(r.latitude) : null;
        const lng = r.longitude !== null ? Number(r.longitude) : null;
        const distanceKm =
          hasCoords && lat !== null && lng !== null
            ? Number(calculateDistanceKm(query.lat!, query.lng!, lat, lng).toFixed(2))
            : null;
        const isOpen = Boolean(r.isOpen);

        return {
          id: r.product.id,
          name: r.product.name,
          slug: r.product.slug,
          category: r.product.category,
          brand: r.product.brand ?? null,
          description: r.product.description ?? null,
          imageUrl: r.product.imageUrl ?? null,
          pricePaise: r.product.pricePaise,
          availableQty: r.product.availableQty,
          inStock: r.product.availableQty > 0,
          distanceKm,
          salon: {
            slug: r.slug,
            displayName: formatDisplayName(r.businessName, r.locationName),
            city: r.city ?? null,
            areaName: r.areaName ?? null,
            pincode: r.pincode ?? null,
            addressLine: r.addressLine ?? null,
            latitude: lat,
            longitude: lng,
            isOpen,
            crowdLevel: isOpen ? (r.crowdLevel ?? 'UNKNOWN') : 'CLOSED',
            estimatedWaitMin: isOpen ? (r.waitMin ?? null) : null,
            estimatedWaitMax: isOpen ? (r.waitMax ?? null) : null,
            trafficUpdatedAtUtc: r.trafficUpdatedAt ? r.trafficUpdatedAt.toISOString() : null,
            staleAfterMinutes: r.staleAfterMinutes ?? 30,
          },
        };
      });

      if (hasCoords) {
        mapped.sort((a, b) => {
          if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
          if (a.distanceKm !== null && b.distanceKm !== null) {
            return a.distanceKm - b.distanceKm;
          }
          if (a.distanceKm !== null) return -1;
          if (b.distanceKm !== null) return 1;
          return a.name.localeCompare(b.name);
        });
      }

      const total = mapped.length;
      const items = mapped.slice(offset, offset + query.limit);

      const payload: PublicMarketplaceProductsResponse = {
        items,
        categories: categoryRows.map((c) => c.category),
        page: query.page,
        limit: query.limit,
        total,
      };

      return reply.header('Cache-Control', 'no-store').code(200).send(payload);
    },
  );
}
