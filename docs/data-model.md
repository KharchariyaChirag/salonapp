# Data Model — SalonLive (MySQL 8+ InnoDB)

All tables use **InnoDB** (`utf8mb4_unicode_ci`), **UUID (`CHAR(36)`)** primary keys, **strict UTC `DATETIME(3)`** timestamps (enforced with `timezone: 'Z'` on the MySQL connection), and **integer paise** (`BIGINT` / `INT`) for monetary values.

## Core Conventions
1. **Tenant Isolation**: Every tenant-owned table includes `business_id` and tenant-scoped indexes/foreign keys.
2. **No Hard Financial Deletes**: `employees`, `services`, and `service_entries` with history are soft-deactivated or voided (`status = 'VOIDED'`) and audited in `audit_events`.
3. **Immutable Entry Snapshots**: `service_entries` stores `unit_price_snapshot_paise`, `rate_mode_snapshot`, `rate_value_snapshot`, `unit_earning_snapshot_paise`, `total_revenue_paise`, and `total_earning_paise`.
4. **Concurrency & Locking**:
   - `employee_service_rates`: Half-open `[effective_from, effective_to)` validity windows enforced transactionally with `SELECT ... FOR UPDATE` so windows never overlap.
   - `business_day_closures`: `(location_id, business_date)` unique key + row lock coordination with `service_entries` writes.
   - `traffic_state` & `service_entries`: Optimistic `version` integers checked on update (HTTP `409` on mismatch).
5. **Traffic Decoupling**: `traffic_*` tables reference only `business_id`, `location_id`, and an optional uncoupled `employee_id` FK for resource tracking — `traffic` APIs never expose employee names or financial data.

## Tables Summary
- `businesses`: Tenant root (`id`, `name`, `type`, `timezone`, `currency`, `active`, `created_at`).
- `locations`: Physical branches (`id`, `business_id`, `name`, `slug` globally unique, `public_enabled`, `active`, plus public discovery metadata `city`, `area_name`, `pincode`, `address_line`, `latitude`, `longitude`).
- `users`: Login credentials (`id`, `identifier`, `password_hash`, `failed_login_count`, `locked_until`, `active`).
- `sessions`: DB-backed `HttpOnly` sessions (`id_hash`, `user_id`, `active_business_id`, `expires_at`, `revoked_at`).
- `invitations`: One-time invite/reset tokens (`id`, `user_id`, `business_id`, `token_hash`, `purpose`, `expires_at`, `used_at`).
- `memberships`: User-to-business role (`id`, `business_id`, `user_id`, `role`, `active`; unique `(business_id, user_id)`).
- `employees`: Staff profiles (`id`, `business_id`, `location_id`, `membership_id`, `display_name`, `active`).
- `services`: Service catalog (`id`, `business_id`, `name`, `category`, `default_price_paise`, `active`, `version`).
- `employee_service_rates`: Pay rules (`id`, `business_id`, `employee_id`, `service_id`, `mode`, `value`, `effective_from`, `effective_to`).
- `service_entries`: Completed work ledger with snapshots and `idempotency_key` unique per `(business_id, created_by, idempotency_key)`.
- `business_day_closures`: Closed local business dates (`id`, `business_id`, `location_id`, `business_date`, `closed_by`, `closed_at`).
- `products`: Tenant- and location-scoped retail products for shop pickup (`id`, `business_id`, `location_id`, `name`, `slug`, `category`, `brand`, `description`, `image_url`, `price_paise`, `available_qty`, `reserved_qty`, `active`, `version`, `created_at`, `updated_at`; unique `(location_id, slug)` and `(business_id, id)`, FK `(business_id, location_id)` -> `locations(business_id, id)`).
- `pickup_orders`: Shop pickup product reservations (`id`, `business_id`, `location_id`, `order_code` globally unique `RM-XXXXX`, `customer_name`, `customer_phone`, `pickup_slot_label`, `payment_method = 'PAY_AT_SHOP'`, `fulfillment_type = 'SHOP_PICKUP'`, `status` enum `CONFIRMED | READY | PICKED_UP | CANCELLED | EXPIRED`, `total_paise`, `request_fingerprint`, `expires_at`, `idempotency_key` unique per `(location_id, idempotency_key)`, `cancel_reason`, `version`, `created_at`, `updated_at`).
- `pickup_order_items`: Line items with immutable price/name snapshots (`id`, `order_id`, `business_id`, `product_id`, `product_name_snapshot`, `unit_price_snapshot_paise`, `quantity`, `line_total_paise`; FKs to `pickup_orders(business_id, id)` and `products(business_id, id)`).
- `traffic_resources`: Generic chairs/bays/staff (`id`, `business_id`, `location_id`, `resource_type`, `internal_label`, `employee_id`, `active`, `status`).
- `traffic_settings`: Display terminology & stale threshold (`id`, `business_id`, `location_id`, `resource_singular`, `resource_plural`, `stale_after_minutes`).
- `traffic_state`: Current manual crowd state (`id`, `business_id`, `location_id`, `is_open`, `crowd_level`, `waiting_count`, `wait_min`, `wait_max`, `version`).
- `traffic_events`: Transactional outbox for `/ws/traffic` (`id`, `business_id`, `location_id`, `version`, `safe_snapshot_json`, `changed_at`, `published_at`).
- `audit_events`: Immutable change log (`id`, `business_id`, `actor_id`, `entity_type`, `entity_id`, `action`, `before_json`, `after_json`, `reason`, `occurred_at`).
