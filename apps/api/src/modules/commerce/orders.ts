import { createHash, randomInt, randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, like, lt, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  type AdminOrdersListResponse,
  AdminOrdersQuerySchema,
  type AdminPickupOrderDto,
  CreatePickupOrderSchema,
  PatchPickupOrderSchema,
  type PickupOrderItemDto,
  PickupOrderLookupQuerySchema,
  type PublicPickupOrderDto,
} from '@salonlive/shared';
import { z } from 'zod';
import type { AppEnv } from '../../config/env.js';
import { writeAuditEvent } from '../../db/audit.js';
import type { DbClient } from '../../db/client.js';
import {
  businesses,
  locations,
  pickupOrderItems,
  pickupOrders,
  products,
} from '../../db/schema.js';
import { assertCsrf, assertRole, resolveAuthContext } from '../../plugins/auth.js';
import { AppError } from '../../plugins/error-handler.js';

const ORDER_HOLD_HOURS = 24;
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function isMysqlDuplicateError(err: unknown): { dup: boolean; message: string } {
  if (typeof err !== 'object' || err === null) return { dup: false, message: '' };
  const rec = err as {
    errno?: number;
    code?: string;
    message?: string;
    cause?: { errno?: number; code?: string; message?: string };
  };
  const dup =
    rec.errno === 1062 ||
    rec.code === 'ER_DUP_ENTRY' ||
    rec.cause?.errno === 1062 ||
    rec.cause?.code === 'ER_DUP_ENTRY';
  const message = `${rec.message ?? ''} ${rec.cause?.message ?? ''}`;
  return { dup, message };
}

function isRetryableTxConflict(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const rec = err as { errno?: number; code?: string; cause?: { errno?: number; code?: string } };
  const code = rec.code ?? rec.cause?.code;
  const errno = rec.errno ?? rec.cause?.errno;
  return (
    code === 'ER_CHECKREAD' ||
    code === 'ER_LOCK_DEADLOCK' ||
    errno === 1020 ||
    errno === 1213
  );
}

async function runWithTxRetry<T>(fn: () => Promise<T>, maxAttempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      if (attempt < maxAttempts && isRetryableTxConflict(err)) {
        continue;
      }
      throw err;
    }
  }
}

function generateOrderCode(): string {
  let suffix = '';
  for (let i = 0; i < 5; i += 1) {
    suffix += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return `RM-${suffix}`;
}

function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  return hasPlus ? `+${digits}` : digits;
}

function phoneLast4(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.slice(-4);
}

function normalizeOrderItems(
  items: { productId: string; quantity: number }[],
): { productId: string; quantity: number }[] {
  const grouped = new Map<string, number>();
  for (const item of items) {
    const nextQty = (grouped.get(item.productId) ?? 0) + item.quantity;
    if (nextQty > 20) {
      throw new AppError(400, 'Quantity Limit Exceeded', 'Maximum 20 units per product in one pickup order.');
    }
    grouped.set(item.productId, nextQty);
  }
  return Array.from(grouped.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([productId, quantity]) => ({ productId, quantity }));
}

function computeOrderFingerprint(params: {
  locationSlug: string;
  customerName: string;
  customerPhone: string;
  pickupSlotLabel: string;
  items: { productId: string; quantity: number }[];
}): string {
  const canonical = JSON.stringify({
    locationSlug: params.locationSlug,
    customerName: params.customerName.trim(),
    customerPhone: params.customerPhone,
    pickupSlotLabel: params.pickupSlotLabel.trim(),
    items: params.items,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

function toOrderItemDto(row: typeof pickupOrderItems.$inferSelect): PickupOrderItemDto {
  return {
    id: row.id,
    productId: row.productId,
    productNameSnapshot: row.productNameSnapshot,
    unitPriceSnapshotPaise: row.unitPriceSnapshotPaise,
    quantity: row.quantity,
    lineTotalPaise: row.lineTotalPaise,
  };
}

function toPublicOrderDto(
  order: typeof pickupOrders.$inferSelect,
  items: (typeof pickupOrderItems.$inferSelect)[],
  loc: {
    slug: string;
    locationName: string;
    businessName: string;
    city: string | null;
    areaName: string | null;
    pincode: string | null;
    addressLine: string | null;
  },
): PublicPickupOrderDto {
  const displayName =
    loc.locationName === loc.businessName
      ? loc.businessName
      : `${loc.businessName} • ${loc.locationName}`;

  return {
    id: order.id,
    orderCode: order.orderCode,
    status: order.status,
    paymentMethod: order.paymentMethod,
    fulfillmentType: order.fulfillmentType,
    customerName: order.customerName,
    phoneLast4: phoneLast4(order.customerPhone),
    pickupSlotLabel: order.pickupSlotLabel,
    totalPaise: order.totalPaise,
    expiresAtUtc: order.expiresAt.toISOString(),
    createdAtUtc: order.createdAt.toISOString(),
    updatedAtUtc: order.updatedAt.toISOString(),
    cancelReason: order.cancelReason ?? null,
    location: {
      slug: loc.slug,
      displayName,
      city: loc.city ?? null,
      areaName: loc.areaName ?? null,
      pincode: loc.pincode ?? null,
      addressLine: loc.addressLine ?? null,
    },
    items: items.map(toOrderItemDto),
  };
}

function toAdminOrderDto(
  order: typeof pickupOrders.$inferSelect,
  items: (typeof pickupOrderItems.$inferSelect)[],
  now: Date,
): AdminPickupOrderDto {
  const isActiveHold = order.status === 'CONFIRMED' || order.status === 'READY';
  return {
    id: order.id,
    locationId: order.locationId,
    orderCode: order.orderCode,
    status: order.status,
    paymentMethod: order.paymentMethod,
    fulfillmentType: order.fulfillmentType,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    pickupSlotLabel: order.pickupSlotLabel,
    totalPaise: order.totalPaise,
    expiresAtUtc: order.expiresAt.toISOString(),
    isExpiredPending: isActiveHold && order.expiresAt.getTime() < now.getTime(),
    cancelReason: order.cancelReason ?? null,
    version: order.version,
    createdAtUtc: order.createdAt.toISOString(),
    updatedAtUtc: order.updatedAt.toISOString(),
    items: items.map(toOrderItemDto),
  };
}

/**
 * Releases expired CONFIRMED/READY pickup orders back into available product stock atomically.
 */
export async function releaseExpiredPickupOrdersForScope(
  dbClient: DbClient,
  scope?: { businessId: string; locationId: string; actorId?: string | null },
): Promise<{ releasedCount: number; releasedOrderCodes: string[] }> {
  const now = new Date();

  return await runWithTxRetry(() =>
    dbClient.db.transaction(async (tx) => {
      const conditions = [
        inArray(pickupOrders.status, ['CONFIRMED', 'READY']),
        lt(pickupOrders.expiresAt, now),
      ];
      if (scope) {
        conditions.push(eq(pickupOrders.businessId, scope.businessId));
        conditions.push(eq(pickupOrders.locationId, scope.locationId));
      }

      const expiredOrders = await tx
        .select()
        .from(pickupOrders)
        .where(and(...conditions))
        .orderBy(asc(pickupOrders.id))
        .for('update')
        .limit(100);

      if (expiredOrders.length === 0) {
        return { releasedCount: 0, releasedOrderCodes: [] };
      }

      const orderIds = expiredOrders.map((o) => o.id);
      const items = await tx
        .select()
        .from(pickupOrderItems)
        .where(inArray(pickupOrderItems.orderId, orderIds));

      const restoreByProduct = new Map<string, { businessId: string; qty: number }>();
      for (const item of items) {
        const prev = restoreByProduct.get(item.productId);
        restoreByProduct.set(item.productId, {
          businessId: item.businessId,
          qty: (prev?.qty ?? 0) + item.quantity,
        });
      }

      const productIds = Array.from(restoreByProduct.keys()).sort();
      if (productIds.length > 0) {
        await tx
          .select({ id: products.id })
          .from(products)
          .where(inArray(products.id, productIds))
          .orderBy(asc(products.id))
          .for('update');

        for (const productId of productIds) {
          const entry = restoreByProduct.get(productId)!;
          await tx
            .update(products)
            .set({
              availableQty: sql`${products.availableQty} + ${entry.qty}`,
              reservedQty: sql`GREATEST(0, ${products.reservedQty} - ${entry.qty})`,
              version: sql`${products.version} + 1`,
              updatedAt: now,
            })
            .where(and(eq(products.id, productId), eq(products.businessId, entry.businessId)));
        }
      }

      for (const order of expiredOrders) {
        await tx
          .update(pickupOrders)
          .set({
            status: 'EXPIRED',
            version: order.version + 1,
            updatedAt: now,
          })
          .where(eq(pickupOrders.id, order.id));

        await writeAuditEvent(tx, {
          businessId: order.businessId,
          actorId: scope?.actorId ?? null,
          entityType: 'pickup_order',
          entityId: order.id,
          action: 'PICKUP_ORDER_EXPIRED',
          before: { status: order.status, version: order.version },
          after: { status: 'EXPIRED', version: order.version + 1 },
          reason: 'Hold expired before pickup',
          occurredAt: now,
        });
      }

      return {
        releasedCount: expiredOrders.length,
        releasedOrderCodes: expiredOrders.map((o) => o.orderCode),
      };
    }),
  );
}

export async function registerCommerceOrdersRoutes(
  app: FastifyInstance,
  deps: { dbClient: DbClient; env: AppEnv },
): Promise<void> {
  const { dbClient, env } = deps;

  async function loadPublicOrderById(orderId: string): Promise<PublicPickupOrderDto | null> {
    const [row] = await dbClient.db
      .select({
        order: pickupOrders,
        slug: locations.slug,
        locationName: locations.name,
        businessName: businesses.name,
        city: locations.city,
        areaName: locations.areaName,
        pincode: locations.pincode,
        addressLine: locations.addressLine,
      })
      .from(pickupOrders)
      .innerJoin(locations, eq(pickupOrders.locationId, locations.id))
      .innerJoin(businesses, eq(pickupOrders.businessId, businesses.id))
      .where(eq(pickupOrders.id, orderId))
      .limit(1);

    if (!row) return null;
    const items = await dbClient.db
      .select()
      .from(pickupOrderItems)
      .where(eq(pickupOrderItems.orderId, row.order.id));

    return toPublicOrderDto(row.order, items, {
      slug: row.slug,
      locationName: row.locationName,
      businessName: row.businessName,
      city: row.city,
      areaName: row.areaName,
      pincode: row.pincode,
      addressLine: row.addressLine,
    });
  }

  async function loadAdminOrderById(
    businessId: string,
    locationId: string,
    orderId: string,
  ): Promise<AdminPickupOrderDto | null> {
    const [order] = await dbClient.db
      .select()
      .from(pickupOrders)
      .where(
        and(
          eq(pickupOrders.id, orderId),
          eq(pickupOrders.businessId, businessId),
          eq(pickupOrders.locationId, locationId),
        ),
      )
      .limit(1);

    if (!order) return null;
    const items = await dbClient.db
      .select()
      .from(pickupOrderItems)
      .where(eq(pickupOrderItems.orderId, order.id));

    return toAdminOrderDto(order, items, new Date());
  }

  // --- Anonymous Public Pickup Order Confirmation (SELECT ... FOR UPDATE + Idempotency) ---
  app.post(
    '/public/shop/orders',
    {
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = CreatePickupOrderSchema.parse(request.body);
      const normalizedPhone = normalizePhone(body.customerPhone);
      const normalizedItems = normalizeOrderItems(body.items);
      const fingerprint = computeOrderFingerprint({
        locationSlug: body.locationSlug,
        customerName: body.customerName,
        customerPhone: normalizedPhone,
        pickupSlotLabel: body.pickupSlotLabel,
        items: normalizedItems,
      });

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
            eq(locations.slug, body.locationSlug),
            eq(locations.active, true),
            eq(locations.publicEnabled, true),
            eq(businesses.active, true),
          ),
        )
        .limit(1);

      if (!loc) {
        throw new AppError(404, 'Salon Not Found', 'This salon is currently unavailable for pickup orders.');
      }

      const checkIdempotency = async (): Promise<PublicPickupOrderDto | null> => {
        const [existing] = await dbClient.db
          .select()
          .from(pickupOrders)
          .where(
            and(
              eq(pickupOrders.locationId, loc.id),
              eq(pickupOrders.idempotencyKey, body.idempotencyKey),
            ),
          )
          .limit(1);

        if (!existing) return null;
        if (existing.requestFingerprint !== fingerprint) {
          throw new AppError(
            409,
            'Idempotency Conflict',
            'This reservation key was already used for a different order.',
          );
        }
        return loadPublicOrderById(existing.id);
      };

      const existingMatch = await checkIdempotency();
      if (existingMatch) {
        return reply.code(200).send(existingMatch);
      }

      const productIds = normalizedItems.map((i) => i.productId);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + ORDER_HOLD_HOURS * 60 * 60 * 1000);
      const orderId = randomUUID();

      try {
        await runWithTxRetry(() =>
          dbClient.db.transaction(async (tx) => {
            const [dupInsideTx] = await tx
              .select({ id: pickupOrders.id, requestFingerprint: pickupOrders.requestFingerprint })
              .from(pickupOrders)
              .where(
                and(
                  eq(pickupOrders.locationId, loc.id),
                  eq(pickupOrders.idempotencyKey, body.idempotencyKey),
                ),
              )
              .limit(1);

            if (dupInsideTx) {
              if (dupInsideTx.requestFingerprint !== fingerprint) {
                throw new AppError(
                  409,
                  'Idempotency Conflict',
                  'This reservation key was already used for a different order.',
                );
              }
              return;
            }

            // Lock products in deterministic productId order to prevent deadlocks and overselling
            const lockedProducts = await tx
              .select()
              .from(products)
              .where(
                and(
                  eq(products.businessId, loc.businessId),
                  eq(products.locationId, loc.id),
                  inArray(products.id, productIds),
                ),
              )
              .orderBy(asc(products.id))
              .for('update');

            const productMap = new Map(lockedProducts.map((p) => [p.id, p]));
            if (productMap.size !== productIds.length) {
              throw new AppError(
                400,
                'Product Unavailable',
                'One or more selected products do not belong to this salon.',
              );
            }

            let totalPaise = 0;
            const itemInserts: (typeof pickupOrderItems.$inferInsert)[] = [];

            for (const reqItem of normalizedItems) {
              const prod = productMap.get(reqItem.productId)!;
              if (!prod.active) {
                throw new AppError(
                  409,
                  'Product Unavailable',
                  `"${prod.name}" is currently unavailable for pickup.`,
                );
              }
              if (prod.availableQty < reqItem.quantity) {
                const detail =
                  prod.availableQty === 0
                    ? `"${prod.name}" is currently out of stock.`
                    : `Only ${prod.availableQty} unit(s) of "${prod.name}" left in stock.`;
                throw new AppError(409, 'Out of Stock', detail);
              }

              const lineTotalPaise = prod.pricePaise * reqItem.quantity;
              totalPaise += lineTotalPaise;

              itemInserts.push({
                id: randomUUID(),
                orderId,
                businessId: loc.businessId,
                productId: prod.id,
                productNameSnapshot: prod.name,
                unitPriceSnapshotPaise: prod.pricePaise,
                quantity: reqItem.quantity,
                lineTotalPaise,
              });
            }

            for (const reqItem of normalizedItems) {
              await tx
                .update(products)
                .set({
                  availableQty: sql`${products.availableQty} - ${reqItem.quantity}`,
                  reservedQty: sql`${products.reservedQty} + ${reqItem.quantity}`,
                  version: sql`${products.version} + 1`,
                  updatedAt: now,
                })
                .where(eq(products.id, reqItem.productId));
            }

            let orderCode = generateOrderCode();
            for (let attempt = 0; attempt < 5; attempt += 1) {
              const [collision] = await tx
                .select({ id: pickupOrders.id })
                .from(pickupOrders)
                .where(eq(pickupOrders.orderCode, orderCode))
                .limit(1);
              if (!collision) break;
              orderCode = generateOrderCode();
            }

            await tx.insert(pickupOrders).values({
              id: orderId,
              businessId: loc.businessId,
              locationId: loc.id,
              orderCode,
              customerName: body.customerName,
              customerPhone: normalizedPhone,
              pickupSlotLabel: body.pickupSlotLabel,
              paymentMethod: 'PAY_AT_SHOP',
              fulfillmentType: 'SHOP_PICKUP',
              status: 'CONFIRMED',
              totalPaise,
              requestFingerprint: fingerprint,
              expiresAt,
              idempotencyKey: body.idempotencyKey,
              cancelReason: null,
              version: 1,
              createdAt: now,
              updatedAt: now,
            });

            await tx.insert(pickupOrderItems).values(itemInserts);

            await writeAuditEvent(tx, {
              businessId: loc.businessId,
              actorId: null,
              entityType: 'pickup_order',
              entityId: orderId,
              action: 'PICKUP_ORDER_CREATED',
              after: {
                orderCode,
                totalPaise,
                itemCount: itemInserts.length,
                paymentMethod: 'PAY_AT_SHOP',
                fulfillmentType: 'SHOP_PICKUP',
              },
              occurredAt: now,
            });
          }),
        );
      } catch (err) {
        const { dup, message } = isMysqlDuplicateError(err);
        if (dup && message.includes('uq_pickup_orders_idempotency')) {
          const retryDto = await checkIdempotency();
          if (retryDto) {
            return reply.code(200).send(retryDto);
          }
        }
        throw err;
      }

      // Check whether idempotency hit inside tx or new order created
      const createdDto = await loadPublicOrderById(orderId);
      if (createdDto) {
        return reply.code(201).send(createdDto);
      }
      const idempotentDto = await checkIdempotency();
      if (!idempotentDto) {
        throw new AppError(500, 'Order Creation Error');
      }
      return reply.code(200).send(idempotentDto);
    },
  );

  // --- Anonymous Public Order Lookup (Order Code + Phone Last 4 Digits) ---
  app.get(
    '/public/shop/orders/lookup',
    {
      config: {
        rateLimit: {
          max: 30,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const query = PickupOrderLookupQuerySchema.parse(request.query);

      const [order] = await dbClient.db
        .select()
        .from(pickupOrders)
        .where(eq(pickupOrders.orderCode, query.orderCode))
        .limit(1);

      if (!order || phoneLast4(order.customerPhone) !== query.phoneLast4) {
        throw new AppError(
          404,
          'Order Not Found',
          'Check the pickup code and last 4 digits of your mobile number.',
        );
      }

      const dto = await loadPublicOrderById(order.id);
      if (!dto) {
        throw new AppError(404, 'Order Not Found');
      }

      return reply.header('Cache-Control', 'no-store').code(200).send(dto);
    },
  );

  // --- Admin Pickup Orders Queue + Hold Counts ---
  app.get('/orders', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const query = AdminOrdersQuerySchema.parse(request.query);
    const offset = (query.page - 1) * query.limit;
    const now = new Date();

    const baseScope = and(
      eq(pickupOrders.businessId, auth.businessId),
      eq(pickupOrders.locationId, auth.locationId),
    );

    const [confirmedRow] = await dbClient.db
      .select({ total: count() })
      .from(pickupOrders)
      .where(and(baseScope, eq(pickupOrders.status, 'CONFIRMED')));

    const [readyRow] = await dbClient.db
      .select({ total: count() })
      .from(pickupOrders)
      .where(and(baseScope, eq(pickupOrders.status, 'READY')));

    const [expiredRow] = await dbClient.db
      .select({ total: count() })
      .from(pickupOrders)
      .where(
        and(
          baseScope,
          inArray(pickupOrders.status, ['CONFIRMED', 'READY']),
          lt(pickupOrders.expiresAt, now),
        ),
      );

    const conditions = [
      eq(pickupOrders.businessId, auth.businessId),
      eq(pickupOrders.locationId, auth.locationId),
    ];

    if (query.status === 'ACTIVE') {
      conditions.push(inArray(pickupOrders.status, ['CONFIRMED', 'READY']));
    } else if (query.status !== 'ALL') {
      conditions.push(eq(pickupOrders.status, query.status));
    }

    if (query.search) {
      const pattern = `%${query.search}%`;
      conditions.push(
        or(
          like(pickupOrders.orderCode, pattern),
          like(pickupOrders.customerName, pattern),
          like(pickupOrders.customerPhone, pattern),
        )!,
      );
    }

    const whereClause = and(...conditions);

    const [totalRow] = await dbClient.db
      .select({ total: count() })
      .from(pickupOrders)
      .where(whereClause);

    const rows = await dbClient.db
      .select()
      .from(pickupOrders)
      .where(whereClause)
      .orderBy(desc(pickupOrders.createdAt))
      .limit(query.limit)
      .offset(offset);

    const orderIds = rows.map((r) => r.id);
    const allItems =
      orderIds.length > 0
        ? await dbClient.db
            .select()
            .from(pickupOrderItems)
            .where(inArray(pickupOrderItems.orderId, orderIds))
        : [];

    const itemsByOrder = new Map<string, (typeof pickupOrderItems.$inferSelect)[]>();
    for (const item of allItems) {
      const arr = itemsByOrder.get(item.orderId) ?? [];
      arr.push(item);
      itemsByOrder.set(item.orderId, arr);
    }

    const confirmedCount = confirmedRow?.total ?? 0;
    const readyCount = readyRow?.total ?? 0;

    const payload: AdminOrdersListResponse = {
      items: rows.map((order) => toAdminOrderDto(order, itemsByOrder.get(order.id) ?? [], now)),
      counts: {
        confirmedCount,
        readyCount,
        activeHoldCount: confirmedCount + readyCount,
        expiredPendingCount: expiredRow?.total ?? 0,
      },
      page: query.page,
      limit: query.limit,
      total: totalRow?.total ?? 0,
    };

    return reply.code(200).send(payload);
  });

  // --- Admin Update Pickup Order (Ready / Cash Paid & Picked Up / Cancel & Release Stock) ---
  app.patch('/orders/:id', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const { id: orderId } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = PatchPickupOrderSchema.parse(request.body);
    const now = new Date();

    await runWithTxRetry(() =>
      dbClient.db.transaction(async (tx) => {
        const [order] = await tx
          .select()
          .from(pickupOrders)
          .where(
            and(
              eq(pickupOrders.id, orderId),
              eq(pickupOrders.businessId, auth.businessId),
              eq(pickupOrders.locationId, auth.locationId),
            ),
          )
          .for('update')
          .limit(1);

        if (!order) {
          throw new AppError(404, 'Order Not Found');
        }

        if (order.version !== body.version) {
          throw new AppError(
            409,
            'Version Conflict',
            'This order was updated elsewhere. Refresh to load the latest status.',
          );
        }

        const items = await tx
          .select()
          .from(pickupOrderItems)
          .where(eq(pickupOrderItems.orderId, order.id))
          .orderBy(asc(pickupOrderItems.productId));

        let nextStatus = order.status;
        let nextCancelReason = order.cancelReason ?? null;

        if (body.action === 'MARK_READY') {
          if (order.status !== 'CONFIRMED') {
            throw new AppError(
              409,
              'Invalid Status Change',
              `Only confirmed orders can be marked ready (current status: ${order.status}).`,
            );
          }
          nextStatus = 'READY';
        } else if (body.action === 'COMPLETE_PICKUP') {
          if (order.status !== 'CONFIRMED' && order.status !== 'READY') {
            throw new AppError(
              409,
              'Invalid Status Change',
              `Order cannot be completed from status ${order.status}.`,
            );
          }
          nextStatus = 'PICKED_UP';

          const productIds = Array.from(new Set(items.map((i) => i.productId))).sort();
          if (productIds.length > 0) {
            await tx
              .select({ id: products.id })
              .from(products)
              .where(inArray(products.id, productIds))
              .orderBy(asc(products.id))
              .for('update');

            for (const item of items) {
              await tx
                .update(products)
                .set({
                  reservedQty: sql`GREATEST(0, ${products.reservedQty} - ${item.quantity})`,
                  updatedAt: now,
                })
                .where(
                  and(eq(products.id, item.productId), eq(products.businessId, auth.businessId)),
                );
            }
          }
        } else if (body.action === 'CANCEL') {
          if (order.status !== 'CONFIRMED' && order.status !== 'READY') {
            throw new AppError(
              409,
              'Invalid Status Change',
              `Order cannot be cancelled from status ${order.status}.`,
            );
          }
          nextStatus = 'CANCELLED';
          nextCancelReason = body.reason!.trim();

          const productIds = Array.from(new Set(items.map((i) => i.productId))).sort();
          if (productIds.length > 0) {
            await tx
              .select({ id: products.id })
              .from(products)
              .where(inArray(products.id, productIds))
              .orderBy(asc(products.id))
              .for('update');

            for (const item of items) {
              await tx
                .update(products)
                .set({
                  availableQty: sql`${products.availableQty} + ${item.quantity}`,
                  reservedQty: sql`GREATEST(0, ${products.reservedQty} - ${item.quantity})`,
                  version: sql`${products.version} + 1`,
                  updatedAt: now,
                })
                .where(
                  and(eq(products.id, item.productId), eq(products.businessId, auth.businessId)),
                );
            }
          }
        }

        await tx
          .update(pickupOrders)
          .set({
            status: nextStatus,
            cancelReason: nextCancelReason,
            version: order.version + 1,
            updatedAt: now,
          })
          .where(eq(pickupOrders.id, order.id));

        await writeAuditEvent(tx, {
          businessId: auth.businessId,
          actorId: auth.userId,
          entityType: 'pickup_order',
          entityId: order.id,
          action: `PICKUP_ORDER_${body.action}`,
          before: { status: order.status, version: order.version },
          after: { status: nextStatus, version: order.version + 1 },
          reason: nextCancelReason,
          occurredAt: now,
        });
      }),
    );

    const updatedDto = await loadAdminOrderById(auth.businessId, auth.locationId, orderId);
    if (!updatedDto) {
      throw new AppError(404, 'Order Not Found');
    }
    return reply.code(200).send(updatedDto);
  });

  // --- Admin Release Expired Holds ---
  app.post('/orders/release-expired', async (request, reply) => {
    const auth = await resolveAuthContext(request, dbClient, env);
    assertCsrf(request, auth, env);
    assertRole(auth, ['OWNER_ADMIN']);

    const result = await releaseExpiredPickupOrdersForScope(dbClient, {
      businessId: auth.businessId,
      locationId: auth.locationId,
      actorId: auth.userId,
    });

    return reply.code(200).send(result);
  });
}
