import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, like, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  CreateProductSchema,
  type ProductDto,
  ProductsQuerySchema,
  type PublicLocationProductsResponse,
  type PublicProductDto,
  PublicProductsQuerySchema,
  UpdateProductSchema,
} from '@salonlive/shared';
import { z } from 'zod';
import type { AppEnv } from '../../config/env.js';
import { writeAuditEvent } from '../../db/audit.js';
import type { DbClient } from '../../db/client.js';
import { businesses, locations, products } from '../../db/schema.js';
import { assertCsrf, assertRole, resolveAuthContext } from '../../plugins/auth.js';
import { AppError } from '../../plugins/error-handler.js';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_PRODUCT_IMAGE_BYTES,
  saveValidatedProductImage,
} from './uploads.js';
import { registerCommerceOrdersRoutes } from './orders.js';
import { registerCommerceMarketplaceRoutes } from './marketplace.js';

function toProductSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
  return base.length > 0 ? base : 'product';
}

function toProductDto(row: typeof products.$inferSelect): ProductDto {
  return {
    id: row.id,
    locationId: row.locationId,
    name: row.name,
    slug: row.slug,
    category: row.category,
    brand: row.brand ?? null,
    description: row.description ?? null,
    imageUrl: row.imageUrl ?? null,
    pricePaise: row.pricePaise,
    availableQty: row.availableQty,
    reservedQty: row.reservedQty,
    active: row.active,
    version: row.version,
    createdAtUtc: row.createdAt.toISOString(),
    updatedAtUtc: row.updatedAt.toISOString(),
  };
}

/**
 * Commerce module (Phase S1+): manages location product catalogs, image uploads,
 * public shop views, and (in Phase S2) pickup order stock reservations.
 */
export async function registerCommerceModule(
  app: FastifyInstance,
  deps: { dbClient: DbClient; env: AppEnv },
): Promise<void> {
  const { dbClient, env } = deps;

  // --- Admin List Products ---
  app.get('/products', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const query = ProductsQuerySchema.parse(request.query);
    const offset = (query.page - 1) * query.limit;

    const conditions = [
      eq(products.businessId, auth.businessId),
      eq(products.locationId, auth.locationId),
    ];
    if (query.active !== undefined) {
      conditions.push(eq(products.active, query.active));
    }
    if (query.category) {
      conditions.push(eq(products.category, query.category));
    }
    if (query.search) {
      const pattern = `%${query.search}%`;
      conditions.push(or(like(products.name, pattern), like(products.brand, pattern))!);
    }

    const whereClause = and(...conditions);

    const [totalRow] = await dbClient.db
      .select({ total: count() })
      .from(products)
      .where(whereClause);

    const rows = await dbClient.db
      .select()
      .from(products)
      .where(whereClause)
      .orderBy(desc(products.createdAt), asc(products.name))
      .limit(query.limit)
      .offset(offset);

    return reply.code(200).send({
      items: rows.map(toProductDto),
      page: query.page,
      limit: query.limit,
      total: totalRow?.total ?? 0,
    });
  });

  // --- Admin Create Product ---
  app.post('/products', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const body = CreateProductSchema.parse(request.body);
    const now = new Date();
    const productId = randomUUID();
    const baseSlug = toProductSlug(body.name);

    const created = await dbClient.db.transaction(async (tx) => {
      const existingSlug = await tx
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.locationId, auth.locationId), eq(products.slug, baseSlug)))
        .limit(1);

      const finalSlug =
        existingSlug.length === 0 ? baseSlug : `${baseSlug.slice(0, 110)}-${productId.slice(0, 6)}`;

      const record: typeof products.$inferInsert = {
        id: productId,
        businessId: auth.businessId,
        locationId: auth.locationId,
        name: body.name,
        slug: finalSlug,
        category: body.category,
        brand: body.brand ?? null,
        description: body.description ?? null,
        imageUrl: body.imageUrl ?? null,
        pricePaise: body.pricePaise,
        availableQty: body.availableQty,
        reservedQty: 0,
        active: body.active,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };

      await tx.insert(products).values(record);

      await writeAuditEvent(tx, {
        businessId: auth.businessId,
        actorId: auth.userId,
        entityType: 'product',
        entityId: productId,
        action: 'PRODUCT_CREATED',
        after: {
          name: record.name,
          category: record.category,
          pricePaise: record.pricePaise,
          availableQty: record.availableQty,
          active: record.active,
        },
        occurredAt: now,
      });

      const [inserted] = await tx
        .select()
        .from(products)
        .where(eq(products.id, productId))
        .limit(1);
      return inserted!;
    });

    return reply.code(201).send(toProductDto(created));
  });

  // --- Admin Update Product (Optimistic Version + Row Lock) ---
  app.patch('/products/:id', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const { id: productId } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = UpdateProductSchema.parse(request.body);
    const now = new Date();

    const updated = await dbClient.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(products)
        .where(
          and(
            eq(products.id, productId),
            eq(products.businessId, auth.businessId),
            eq(products.locationId, auth.locationId),
          ),
        )
        .for('update')
        .limit(1);

      if (!existing) {
        throw new AppError(404, 'Product Not Found');
      }

      if (existing.version !== body.version) {
        throw new AppError(
          409,
          'Version Conflict',
          'This product was updated elsewhere. Refresh to load the latest stock and price.',
        );
      }

      let nextAvailableQty = existing.availableQty;
      if (body.availableQty !== undefined) {
        nextAvailableQty = body.availableQty;
      } else if (body.adjustAvailableQty !== undefined) {
        nextAvailableQty = existing.availableQty + body.adjustAvailableQty;
        if (nextAvailableQty < 0 || nextAvailableQty > 100_000) {
          throw new AppError(
            400,
            'Invalid Stock Quantity',
            'Available stock must stay between 0 and 100,000.',
          );
        }
      }

      const nextName = body.name ?? existing.name;
      const nextCategory = body.category ?? existing.category;
      const nextBrand = body.brand !== undefined ? body.brand : existing.brand;
      const nextDescription =
        body.description !== undefined ? body.description : existing.description;
      const nextImageUrl = body.imageUrl !== undefined ? body.imageUrl : existing.imageUrl;
      const nextPricePaise = body.pricePaise ?? existing.pricePaise;
      const nextActive = body.active ?? existing.active;
      const nextVersion = existing.version + 1;

      await tx
        .update(products)
        .set({
          name: nextName,
          category: nextCategory,
          brand: nextBrand,
          description: nextDescription,
          imageUrl: nextImageUrl,
          pricePaise: nextPricePaise,
          availableQty: nextAvailableQty,
          active: nextActive,
          version: nextVersion,
          updatedAt: now,
        })
        .where(eq(products.id, existing.id));

      await writeAuditEvent(tx, {
        businessId: auth.businessId,
        actorId: auth.userId,
        entityType: 'product',
        entityId: existing.id,
        action: 'PRODUCT_UPDATED',
        before: {
          name: existing.name,
          category: existing.category,
          pricePaise: existing.pricePaise,
          availableQty: existing.availableQty,
          active: existing.active,
          version: existing.version,
        },
        after: {
          name: nextName,
          category: nextCategory,
          pricePaise: nextPricePaise,
          availableQty: nextAvailableQty,
          active: nextActive,
          version: nextVersion,
        },
        occurredAt: now,
      });

      const [fresh] = await tx
        .select()
        .from(products)
        .where(eq(products.id, existing.id))
        .limit(1);
      return fresh!;
    });

    return reply.code(200).send(toProductDto(updated));
  });

  // --- Admin Product Image Upload (Encapsulated Raw Binary Parser + Magic Byte Check) ---
  await app.register(async (uploadScope) => {
    uploadScope.addContentTypeParser(
      [...ALLOWED_IMAGE_MIME_TYPES],
      { parseAs: 'buffer', bodyLimit: MAX_PRODUCT_IMAGE_BYTES },
      (_req, body, done) => {
        done(null, body);
      },
    );

    uploadScope.post('/products/upload-image', async (request, reply) => {
      const auth = await resolveAuthContext(request, dbClient, env);
      assertCsrf(request, auth, env);
      assertRole(auth, ['OWNER_ADMIN']);

      const declaredMime = String(request.headers['content-type'] ?? '');
      if (!Buffer.isBuffer(request.body)) {
        throw new AppError(
          400,
          'Unsupported Media Type',
          'Send a raw JPEG, PNG, or WebP image file with the matching Content-Type header.',
        );
      }

      const saved = await saveValidatedProductImage({
        buffer: request.body,
        declaredMime,
        uploadDir: env.UPLOAD_DIR,
      });

      return reply.code(201).send({
        imageUrl: saved.imageUrl,
        mime: saved.mime,
      });
    });
  });

  // --- Anonymous Public Salon Products List ---
  app.get(
    '/public/locations/:slug/products',
    {
      config: {
        rateLimit: {
          max: 120,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const { slug } = z
        .object({ slug: z.string().trim().toLowerCase().min(1).max(120) })
        .parse(request.params);
      const query = PublicProductsQuerySchema.parse(request.query);
      const offset = (query.page - 1) * query.limit;

      const [loc] = await dbClient.db
        .select({
          id: locations.id,
          businessId: locations.businessId,
          slug: locations.slug,
          locationName: locations.name,
          businessName: businesses.name,
          city: locations.city,
          areaName: locations.areaName,
          pincode: locations.pincode,
          addressLine: locations.addressLine,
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

      if (!loc) {
        throw new AppError(404, 'Location Not Found');
      }

      const conditions = [
        eq(products.businessId, loc.businessId),
        eq(products.locationId, loc.id),
        eq(products.active, true),
      ];
      if (query.category) {
        conditions.push(eq(products.category, query.category));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(or(like(products.name, pattern), like(products.brand, pattern))!);
      }

      const whereClause = and(...conditions);

      const [totalRow] = await dbClient.db
        .select({ total: count() })
        .from(products)
        .where(whereClause);

      const rows = await dbClient.db
        .select()
        .from(products)
        .where(whereClause)
        .orderBy(desc(sql`${products.availableQty} > 0`), asc(products.name))
        .limit(query.limit)
        .offset(offset);

      const displayName =
        loc.locationName === loc.businessName
          ? loc.businessName
          : `${loc.businessName} • ${loc.locationName}`;

      const items: PublicProductDto[] = rows.map((row) => ({
        id: row.id,
        name: row.name,
        slug: row.slug,
        category: row.category,
        brand: row.brand ?? null,
        description: row.description ?? null,
        imageUrl: row.imageUrl ?? null,
        pricePaise: row.pricePaise,
        availableQty: row.availableQty,
        inStock: row.availableQty > 0,
      }));

      const payload: PublicLocationProductsResponse = {
        location: {
          slug: loc.slug,
          displayName,
          city: loc.city ?? null,
          areaName: loc.areaName ?? null,
          pincode: loc.pincode ?? null,
          addressLine: loc.addressLine ?? null,
        },
        items,
        page: query.page,
        limit: query.limit,
        total: totalRow?.total ?? 0,
      };

      return reply.header('Cache-Control', 'public, max-age=30').code(200).send(payload);
    },
  );

  await registerCommerceOrdersRoutes(app, { dbClient, env });
  await registerCommerceMarketplaceRoutes(app, { dbClient });
}
