import {
  bigint,
  boolean,
  char,
  date,
  datetime,
  decimal,
  foreignKey,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';

export const businesses = mysqlTable('businesses', {
  id: char('id', { length: 36 }).primaryKey(),
  name: varchar('name', { length: 160 }).notNull(),
  type: varchar('type', { length: 64 }).notNull().default('salon'),
  timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Kolkata'),
  currency: char('currency', { length: 3 }).notNull().default('INR'),
  active: boolean('active').notNull().default(true),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
});

export const locations = mysqlTable(
  'locations',
  {
    id: char('id', { length: 36 }).primaryKey(),
    businessId: char('business_id', { length: 36 })
      .notNull()
      .references(() => businesses.id),
    name: varchar('name', { length: 160 }).notNull(),
    slug: varchar('slug', { length: 120 }).notNull(),
    city: varchar('city', { length: 80 }),
    areaName: varchar('area_name', { length: 120 }),
    pincode: varchar('pincode', { length: 12 }),
    addressLine: varchar('address_line', { length: 240 }),
    latitude: decimal('latitude', { precision: 9, scale: 6 }),
    longitude: decimal('longitude', { precision: 9, scale: 6 }),
    publicEnabled: boolean('public_enabled').notNull().default(true),
    active: boolean('active').notNull().default(true),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex('uq_locations_slug').on(t.slug),
    uniqueIndex('uq_locations_business_id_id').on(t.businessId, t.id),
    index('idx_locations_business').on(t.businessId),
    index('idx_locations_pincode').on(t.pincode),
    index('idx_locations_city_area').on(t.city, t.areaName),
  ],
);

export const users = mysqlTable(
  'users',
  {
    id: char('id', { length: 36 }).primaryKey(),
    identifier: varchar('identifier', { length: 190 }).notNull(),
    displayName: varchar('display_name', { length: 120 }).notNull(),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    failedLoginCount: int('failed_login_count').notNull().default(0),
    lockedUntil: datetime('locked_until', { mode: 'date', fsp: 3 }),
    active: boolean('active').notNull().default(true),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [uniqueIndex('uq_users_identifier').on(t.identifier)],
);

export const sessions = mysqlTable(
  'sessions',
  {
    idHash: char('id_hash', { length: 64 }).primaryKey(),
    userId: char('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    activeBusinessId: char('active_business_id', { length: 36 })
      .notNull()
      .references(() => businesses.id),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
    revokedAt: datetime('revoked_at', { mode: 'date', fsp: 3 }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    index('idx_sessions_user').on(t.userId),
    index('idx_sessions_expires').on(t.expiresAt),
  ],
);

export const invitations = mysqlTable(
  'invitations',
  {
    id: char('id', { length: 36 }).primaryKey(),
    userId: char('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    businessId: char('business_id', { length: 36 })
      .notNull()
      .references(() => businesses.id),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    purpose: mysqlEnum('purpose', ['INVITE', 'PASSWORD_RESET']).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
    usedAt: datetime('used_at', { mode: 'date', fsp: 3 }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex('uq_invitations_token_hash').on(t.tokenHash),
    index('idx_invitations_business_user').on(t.businessId, t.userId),
  ],
);

export const memberships = mysqlTable(
  'memberships',
  {
    id: char('id', { length: 36 }).primaryKey(),
    businessId: char('business_id', { length: 36 })
      .notNull()
      .references(() => businesses.id),
    userId: char('user_id', { length: 36 })
      .notNull()
      .references(() => users.id),
    role: mysqlEnum('role', ['OWNER_ADMIN', 'EMPLOYEE']).notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex('uq_memberships_business_user').on(t.businessId, t.userId),
    uniqueIndex('uq_memberships_business_id_id').on(t.businessId, t.id),
  ],
);

export const employees = mysqlTable(
  'employees',
  {
    id: char('id', { length: 36 }).primaryKey(),
    businessId: char('business_id', { length: 36 }).notNull(),
    locationId: char('location_id', { length: 36 }).notNull(),
    membershipId: char('membership_id', { length: 36 }).notNull(),
    displayName: varchar('display_name', { length: 120 }).notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex('uq_employees_business_id_id').on(t.businessId, t.id),
    foreignKey({
      columns: [t.businessId, t.locationId],
      foreignColumns: [locations.businessId, locations.id],
      name: 'fk_employees_location_tenant',
    }),
    foreignKey({
      columns: [t.businessId, t.membershipId],
      foreignColumns: [memberships.businessId, memberships.id],
      name: 'fk_employees_membership_tenant',
    }),
  ],
);

export const services = mysqlTable(
  'services',
  {
    id: char('id', { length: 36 }).primaryKey(),
    businessId: char('business_id', { length: 36 })
      .notNull()
      .references(() => businesses.id),
    name: varchar('name', { length: 140 }).notNull(),
    category: varchar('category', { length: 64 }).notNull().default('General'),
    defaultPricePaise: bigint('default_price_paise', { mode: 'number' }).notNull(),
    active: boolean('active').notNull().default(true),
    version: int('version').notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex('uq_services_business_id_id').on(t.businessId, t.id),
    index('idx_services_business_active').on(t.businessId, t.active),
  ],
);

export const employeeServiceRates = mysqlTable(
  'employee_service_rates',
  {
    id: char('id', { length: 36 }).primaryKey(),
    businessId: char('business_id', { length: 36 }).notNull(),
    employeeId: char('employee_id', { length: 36 }).notNull(),
    serviceId: char('service_id', { length: 36 }).notNull(),
    mode: mysqlEnum('mode', ['FIXED', 'PERCENT']).notNull().default('FIXED'),
    value: bigint('value', { mode: 'number' }).notNull(),
    effectiveFrom: datetime('effective_from', { mode: 'date', fsp: 3 }).notNull(),
    effectiveTo: datetime('effective_to', { mode: 'date', fsp: 3 }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    index('idx_rates_lookup').on(t.businessId, t.employeeId, t.serviceId, t.effectiveFrom),
    foreignKey({
      columns: [t.businessId, t.employeeId],
      foreignColumns: [employees.businessId, employees.id],
      name: 'fk_rates_employee_tenant',
    }),
    foreignKey({
      columns: [t.businessId, t.serviceId],
      foreignColumns: [services.businessId, services.id],
      name: 'fk_rates_service_tenant',
    }),
  ],
);

export const serviceEntries = mysqlTable(
  'service_entries',
  {
    id: char('id', { length: 36 }).primaryKey(),
    businessId: char('business_id', { length: 36 }).notNull(),
    locationId: char('location_id', { length: 36 }).notNull(),
    employeeId: char('employee_id', { length: 36 }).notNull(),
    serviceId: char('service_id', { length: 36 }).notNull(),
    completedAt: datetime('completed_at', { mode: 'date', fsp: 3 }).notNull(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    quantity: int('quantity').notNull().default(1),
    unitPriceSnapshotPaise: bigint('unit_price_snapshot_paise', { mode: 'number' }).notNull(),
    rateModeSnapshot: mysqlEnum('rate_mode_snapshot', ['FIXED', 'PERCENT']).notNull(),
    rateValueSnapshot: bigint('rate_value_snapshot', { mode: 'number' }).notNull(),
    unitEarningSnapshotPaise: bigint('unit_earning_snapshot_paise', { mode: 'number' }).notNull(),
    totalRevenuePaise: bigint('total_revenue_paise', { mode: 'number' }).notNull(),
    totalEarningPaise: bigint('total_earning_paise', { mode: 'number' }).notNull(),
    status: mysqlEnum('status', ['ACTIVE', 'VOIDED']).notNull().default('ACTIVE'),
    note: varchar('note', { length: 240 }),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),
    version: int('version').notNull().default(1),
    createdBy: char('created_by', { length: 36 })
      .notNull()
      .references(() => users.id),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex('uq_entries_idempotency').on(t.businessId, t.createdBy, t.idempotencyKey),
    index('idx_entries_daily_scope').on(
      t.businessId,
      t.locationId,
      t.businessDate,
      t.employeeId,
    ),
    foreignKey({
      columns: [t.businessId, t.locationId],
      foreignColumns: [locations.businessId, locations.id],
      name: 'fk_entries_location_tenant',
    }),
    foreignKey({
      columns: [t.businessId, t.employeeId],
      foreignColumns: [employees.businessId, employees.id],
      name: 'fk_entries_employee_tenant',
    }),
    foreignKey({
      columns: [t.businessId, t.serviceId],
      foreignColumns: [services.businessId, services.id],
      name: 'fk_entries_service_tenant',
    }),
  ],
);

export const businessDayClosures = mysqlTable(
  'business_day_closures',
  {
    id: char('id', { length: 36 }).primaryKey(),
    businessId: char('business_id', { length: 36 }).notNull(),
    locationId: char('location_id', { length: 36 }).notNull(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    closedBy: char('closed_by', { length: 36 })
      .notNull()
      .references(() => users.id),
    closedAt: datetime('closed_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex('uq_closures_location_date').on(t.locationId, t.businessDate),
    index('idx_closures_business').on(t.businessId, t.businessDate),
    foreignKey({
      columns: [t.businessId, t.locationId],
      foreignColumns: [locations.businessId, locations.id],
      name: 'fk_closures_location_tenant',
    }),
  ],
);

export const trafficResources = mysqlTable(
  'traffic_resources',
  {
    id: char('id', { length: 36 }).primaryKey(),
    businessId: char('business_id', { length: 36 }).notNull(),
    locationId: char('location_id', { length: 36 }).notNull(),
    resourceType: varchar('resource_type', { length: 48 }).notNull().default('staff'),
    internalLabel: varchar('internal_label', { length: 120 }).notNull(),
    employeeId: char('employee_id', { length: 36 }),
    active: boolean('active').notNull().default(true),
    status: mysqlEnum('status', ['AVAILABLE', 'BUSY', 'ON_BREAK', 'OFF_DUTY'])
      .notNull()
      .default('AVAILABLE'),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    index('idx_traffic_resources_location').on(t.businessId, t.locationId, t.active),
    foreignKey({
      columns: [t.businessId, t.locationId],
      foreignColumns: [locations.businessId, locations.id],
      name: 'fk_traffic_resources_location_tenant',
    }),
  ],
);

export const trafficSettings = mysqlTable(
  'traffic_settings',
  {
    id: char('id', { length: 36 }).primaryKey(),
    businessId: char('business_id', { length: 36 }).notNull(),
    locationId: char('location_id', { length: 36 }).notNull(),
    resourceSingular: varchar('resource_singular', { length: 48 }).notNull().default('Stylist'),
    resourcePlural: varchar('resource_plural', { length: 48 }).notNull().default('Stylists'),
    staleAfterMinutes: int('stale_after_minutes').notNull().default(30),
    thresholdSettings: json('threshold_settings').$type<Record<string, unknown>>(),
  },
  (t) => [
    uniqueIndex('uq_traffic_settings_location').on(t.locationId),
    foreignKey({
      columns: [t.businessId, t.locationId],
      foreignColumns: [locations.businessId, locations.id],
      name: 'fk_traffic_settings_location_tenant',
    }),
  ],
);

export const trafficState = mysqlTable(
  'traffic_state',
  {
    id: char('id', { length: 36 }).primaryKey(),
    businessId: char('business_id', { length: 36 }).notNull(),
    locationId: char('location_id', { length: 36 }).notNull(),
    isOpen: boolean('is_open').notNull().default(false),
    crowdLevel: mysqlEnum('crowd_level', [
      'CLOSED',
      'QUIET',
      'MODERATE',
      'BUSY',
      'FULL',
      'UNKNOWN',
    ])
      .notNull()
      .default('CLOSED'),
    waitingCount: int('waiting_count'),
    waitMin: int('wait_min'),
    waitMax: int('wait_max'),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedBy: char('updated_by', { length: 36 }).references(() => users.id),
    version: int('version').notNull().default(1),
  },
  (t) => [
    uniqueIndex('uq_traffic_state_location').on(t.locationId),
    foreignKey({
      columns: [t.businessId, t.locationId],
      foreignColumns: [locations.businessId, locations.id],
      name: 'fk_traffic_state_location_tenant',
    }),
  ],
);

export const trafficEvents = mysqlTable(
  'traffic_events',
  {
    id: char('id', { length: 36 }).primaryKey(),
    businessId: char('business_id', { length: 36 }).notNull(),
    locationId: char('location_id', { length: 36 }).notNull(),
    version: int('version').notNull(),
    safeSnapshotJson: json('safe_snapshot_json').$type<Record<string, unknown>>().notNull(),
    changedAt: datetime('changed_at', { mode: 'date', fsp: 3 }).notNull(),
    publishedAt: datetime('published_at', { mode: 'date', fsp: 3 }),
  },
  (t) => [
    uniqueIndex('uq_traffic_events_location_version').on(t.locationId, t.version),
    index('idx_traffic_events_outbox').on(t.publishedAt, t.locationId, t.version),
    foreignKey({
      columns: [t.businessId, t.locationId],
      foreignColumns: [locations.businessId, locations.id],
      name: 'fk_traffic_events_location_tenant',
    }),
  ],
);

export const auditEvents = mysqlTable(
  'audit_events',
  {
    id: char('id', { length: 36 }).primaryKey(),
    businessId: char('business_id', { length: 36 })
      .notNull()
      .references(() => businesses.id),
    actorId: char('actor_id', { length: 36 }).references(() => users.id),
    entityType: varchar('entity_type', { length: 64 }).notNull(),
    entityId: char('entity_id', { length: 36 }).notNull(),
    action: varchar('action', { length: 64 }).notNull(),
    beforeJson: json('before_json').$type<Record<string, unknown> | null>(),
    afterJson: json('after_json').$type<Record<string, unknown> | null>(),
    reason: text('reason'),
    occurredAt: datetime('occurred_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [index('idx_audit_business_entity').on(t.businessId, t.entityType, t.occurredAt)],
);

// --- Phase S1 Commerce Tables ---

export const products = mysqlTable(
  'products',
  {
    id: char('id', { length: 36 }).primaryKey(),
    businessId: char('business_id', { length: 36 }).notNull(),
    locationId: char('location_id', { length: 36 }).notNull(),
    name: varchar('name', { length: 140 }).notNull(),
    slug: varchar('slug', { length: 140 }).notNull(),
    category: varchar('category', { length: 64 }).notNull().default('Hair Care'),
    brand: varchar('brand', { length: 80 }),
    description: text('description'),
    imageUrl: varchar('image_url', { length: 255 }),
    pricePaise: bigint('price_paise', { mode: 'number' }).notNull(),
    availableQty: int('available_qty').notNull().default(0),
    reservedQty: int('reserved_qty').notNull().default(0),
    active: boolean('active').notNull().default(true),
    version: int('version').notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex('uq_products_business_id_id').on(t.businessId, t.id),
    uniqueIndex('uq_products_location_slug').on(t.locationId, t.slug),
    index('idx_products_business_loc_active').on(t.businessId, t.locationId, t.active),
    index('idx_products_active_category').on(t.active, t.category),
    foreignKey({
      columns: [t.businessId, t.locationId],
      foreignColumns: [locations.businessId, locations.id],
      name: 'fk_products_location_tenant',
    }),
  ],
);

// --- Phase S2 Commerce Order Tables ---

export const pickupOrders = mysqlTable(
  'pickup_orders',
  {
    id: char('id', { length: 36 }).primaryKey(),
    businessId: char('business_id', { length: 36 }).notNull(),
    locationId: char('location_id', { length: 36 }).notNull(),
    orderCode: varchar('order_code', { length: 16 }).notNull(),
    customerName: varchar('customer_name', { length: 120 }).notNull(),
    customerPhone: varchar('customer_phone', { length: 20 }).notNull(),
    pickupSlotLabel: varchar('pickup_slot_label', { length: 64 }).notNull().default('Today'),
    paymentMethod: mysqlEnum('payment_method', ['PAY_AT_SHOP']).notNull().default('PAY_AT_SHOP'),
    fulfillmentType: mysqlEnum('fulfillment_type', ['SHOP_PICKUP'])
      .notNull()
      .default('SHOP_PICKUP'),
    status: mysqlEnum('status', ['CONFIRMED', 'READY', 'PICKED_UP', 'CANCELLED', 'EXPIRED'])
      .notNull()
      .default('CONFIRMED'),
    totalPaise: bigint('total_paise', { mode: 'number' }).notNull(),
    requestFingerprint: char('request_fingerprint', { length: 64 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),
    cancelReason: varchar('cancel_reason', { length: 240 }),
    version: int('version').notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex('uq_pickup_orders_business_id_id').on(t.businessId, t.id),
    uniqueIndex('uq_pickup_orders_code').on(t.orderCode),
    uniqueIndex('uq_pickup_orders_idempotency').on(t.locationId, t.idempotencyKey),
    index('idx_pickup_orders_admin_queue').on(t.businessId, t.locationId, t.status, t.createdAt),
    index('idx_pickup_orders_expires').on(t.status, t.expiresAt),
    foreignKey({
      columns: [t.businessId, t.locationId],
      foreignColumns: [locations.businessId, locations.id],
      name: 'fk_pickup_orders_location_tenant',
    }),
  ],
);

export const pickupOrderItems = mysqlTable(
  'pickup_order_items',
  {
    id: char('id', { length: 36 }).primaryKey(),
    orderId: char('order_id', { length: 36 }).notNull(),
    businessId: char('business_id', { length: 36 }).notNull(),
    productId: char('product_id', { length: 36 }).notNull(),
    productNameSnapshot: varchar('product_name_snapshot', { length: 140 }).notNull(),
    unitPriceSnapshotPaise: bigint('unit_price_snapshot_paise', { mode: 'number' }).notNull(),
    quantity: int('quantity').notNull(),
    lineTotalPaise: bigint('line_total_paise', { mode: 'number' }).notNull(),
  },
  (t) => [
    index('idx_pickup_items_order').on(t.orderId),
    foreignKey({
      columns: [t.businessId, t.orderId],
      foreignColumns: [pickupOrders.businessId, pickupOrders.id],
      name: 'fk_pickup_items_order_tenant',
    }),
    foreignKey({
      columns: [t.businessId, t.productId],
      foreignColumns: [products.businessId, products.id],
      name: 'fk_pickup_items_product_tenant',
    }),
  ],
);
