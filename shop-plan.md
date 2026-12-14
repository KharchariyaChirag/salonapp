# Shop & Local Pickup Marketplace Plan (`shop.radhameera.com`)

Version 1.0 | 14 December 2026 | Companion to [plans.md](./plans.md)

---

## 1. Product Vision & Scope
Build an attractive, mobile-first local product storefront at **`shop.radhameera.com`** connected directly to **SalonLive (`radhameera.com`)**:
- **Local Market Discovery**: Customers discover products sold by nearby salons (filter by **City / Area / Pincode** or optional **"Near Me"** distance) and see each salon's **live Open/Closed & Crowd Status** in real time before walking in.
- **Cash at Shop / Pickup Reservation (MVP)**: Customers reserve products online with **no online payment** required right now (**Pay Cash at Shop on Pickup**).
- **Strict Stock Hold ("Do Not Double-Sell")**: Confirming a pickup order immediately reserves stock in MySQL (`SELECT ... FOR UPDATE`), shows a prominent **"Hold / Pending Pickup"** alert on the salon's Admin Dashboard, and prevents another customer from reserving the last unit.
- **Attractive Client Experience**: Upgrade both `shop.radhameera.com` and `radhameera.com/b/{slug}` so customers get a warm, visual storefront combining **Live Walk-In Tracking** + **Local Products**.

### Deferred to Later Release (Keep Schema Ready, Do Not Build in MVP)
Online payments (Razorpay/UPI), home delivery & courier tracking, customer loyalty wallets, and multi-warehouse shipping. *(We will keep `payment_method` and `fulfillment_type` columns extensible so these plug in cleanly later.)*

---

## 2. How `radhameera.com` and `shop.radhameera.com` Connect

| Portal | URL | Purpose |
|---|---|---|
| **Salon Admin** | `radhameera.com/admin/products` & `/admin/orders` | Salon owners add/manage products, upload photos, set shop area/pincode, and manage confirmed pickup orders (*Hold → Ready → Picked Up / Cancelled*). |
| **Salon Live Page** | `radhameera.com/b/{slug}` | Upgraded visual client view: live crowd gauge + chairs free/busy + **"Products Available at This Salon"** strip linking to `shop.radhameera.com/s/{slug}`. |
| **Local Shop Home** | `shop.radhameera.com` | Public local marketplace showing products across nearby areas/salons, area & category filters, live salon open/crowd badges, and 2-step pickup reservation. |
| **Salon Storefront** | `shop.radhameera.com/s/{slug}` | Dedicated storefront view for one salon showing its live Open/Crowd status + full product catalog. |

### Database & Hosting Strategy (Fits Current `3.8 GiB` VPS Now, Easy Upgrade Next Month)
- **Single MySQL 8.4 Container**: Keep using `salonlive-mysql-1` (saves ~500 MB–1 GB RAM on the current `3.8 GiB` VPS).
- **Clean Module Separation**:
  - `apps/api` adds a `commerce` module (`products`, `pickup_orders`, `pickup_order_items`) and public read/reserve endpoints (`/api/v1/public/shop/*`), keeping `salon-management`, `earnings`, and `traffic` decoupled.
  - `apps/shop` (Nuxt 4 + Nuxt UI + Tailwind CSS 4) serves `shop.radhameera.com` as its own container (`shop-web`, `512M` cap), talking to `api:3001` over the internal Docker network.
  - Product photos are stored on VPS disk (`/var/uploads/products`, max 2 MB JPEG/PNG/WebP, magic-byte validated & served via Nginx `/uploads/` at `$0` extra storage cost).
- **Next-Month VPS Upgrade**: Entire stack (`mysql`, `api`, `web`, `shop-web`, `nginx`, `/var/uploads`) moves cleanly to a larger VPS in ~15 minutes using `mysqldump` + `docker compose`.

---

## 3. Data Model Additions (MySQL 8.4 InnoDB)

### A. Location Area Fields (Extend `locations`)
Add non-secret public discovery columns to `locations`:
- `city` (`VARCHAR(80)`, e.g. `Ahmedabad`)
- `area_name` (`VARCHAR(120)`, e.g. `Navrangpura`, `CG Road`)
- `pincode` (`VARCHAR(12)`, indexed for fast area search)
- `address_line` (`VARCHAR(240)`, displayed on pickup confirmation)
- `latitude` / `longitude` (`DECIMAL(9,6)` nullable, optional salon pin for "Near Me" sorting)

### B. `products` (Tenant-Scoped by `business_id` & `location_id`)
- `id` (`CHAR(36)` PK), `business_id`, `location_id`
- `name` (`VARCHAR(140)`), `slug` (`VARCHAR(140)`), `category` (`VARCHAR(64)`), `brand` (`VARCHAR(80)` nullable)
- `description` (`TEXT` nullable), `image_url` (`VARCHAR(255)` nullable)
- `price_paise` (`BIGINT` non-negative — integer paise, never floats)
- `available_qty` (`INT` non-negative — units currently free to reserve)
- `reserved_qty` (`INT` non-negative — units currently held for active pickup orders)
- `active` (`BOOLEAN`), `version` (`INT` optimistic concurrency)
- `created_at`, `updated_at` (`DATETIME(3)` UTC)
- Indexes: `(business_id, location_id, active)`, `(active, category)`

### C. `pickup_orders` & `pickup_order_items`
- `pickup_orders`:
  - `id` (`CHAR(36)` PK), `business_id`, `location_id`
  - `order_code` (`VARCHAR(16)` unique, e.g. `RM-4821` for quick verbal pickup check at counter)
  - `customer_name` (`VARCHAR(120)`), `customer_phone` (`VARCHAR(20)`)
  - `pickup_slot_label` (`VARCHAR(64)`, e.g. `Today Evening`, `Tomorrow`)
  - `payment_method` (`ENUM('PAY_AT_SHOP')` — extensible for `ONLINE_RAZORPAY` later)
  - `fulfillment_type` (`ENUM('SHOP_PICKUP')` — extensible for `LOCAL_DELIVERY` later)
  - `status` (`ENUM('CONFIRMED', 'READY', 'PICKED_UP', 'CANCELLED', 'EXPIRED')`)
  - `total_paise` (`BIGINT`), `expires_at` (`DATETIME(3)` UTC, e.g. +24h hold)
  - `idempotency_key` (`VARCHAR(128)` unique per `(location_id, idempotency_key)`)
  - `cancel_reason` (`VARCHAR(240)` nullable), `version` (`INT`), `created_at`, `updated_at`
- `pickup_order_items`:
  - `id` (`CHAR(36)` PK), `order_id`, `business_id`, `product_id`
  - `product_name_snapshot` (`VARCHAR(140)`), `unit_price_snapshot_paise` (`BIGINT`), `quantity` (`INT`), `line_total_paise` (`BIGINT`)

---

## 4. Stock Reservation & Anti-Oversell Rules

1. **Confirm Order (`POST /api/v1/public/shop/orders`)**:
   - Rate-limited by IP (`20/min`) and requires `idempotencyKey` (double-tap safe).
   - Validates `location.active && location.publicEnabled && business.active`.
   - Locks product rows in deterministic `product_id` order with `SELECT ... FOR UPDATE`.
   - Verifies `product.active === true` and `product.available_qty >= item.quantity` (returns `409 Out of Stock` with remaining count if insufficient).
   - Atomically sets `available_qty = available_qty - qty` and `reserved_qty = reserved_qty + qty`.
   - Inserts `pickup_orders` (`status = 'CONFIRMED'`), `pickup_order_items` (price snapshots), and `audit_events` in the same transaction.
2. **Salon Admin Order Handling (`PATCH /api/v1/orders/:id`)**:
   - **Mark Ready (`CONFIRMED → READY`)**: Notifies/shows customer "Ready at counter".
   - **Complete Pickup (`CONFIRMED/READY → PICKED_UP`)**: Cash collected at counter; decrements `reserved_qty = reserved_qty - qty` (stock permanently sold).
   - **Cancel (`CONFIRMED/READY → CANCELLED`)**: Requires reason; atomically restores `available_qty = available_qty + qty` and decrements `reserved_qty = reserved_qty - qty`.
3. **Auto-Expiry Worker (Optional Hold Timeout)**:
   - Unclaimed orders past `expires_at` can be auto-expired (or flagged for 1-tap release in `/admin/orders`) so expired holds automatically return `reserved_qty` back to `available_qty` and never permanently freeze inventory.

---

## 5. Attractive, User-Friendly Client & Admin UX

### A. Upgraded Client View (`shop.radhameera.com` & `radhameera.com/b/{slug}`)
- **Warm High-Craft Aesthetic**: Warm ivory `#F7F6F2`, crisp white product cards, deep emerald `#203D32` CTAs, warm gold `#C59B43` stock/featured badges, mobile-first `360px` zero-overflow grid.
- **Live Salon Status + Distance on Every Store/Product Card**:
  - Shows **`Open Now • Quiet`** (or `Busy` / `Closed`) powered by `/ws/traffic` alongside **`Navrangpura • ~1.2 km away`** so customers immediately know both **what's in stock** and **if the shop is free right now**.
- **2-Tap Quick Reserve Sheet (No Forced Password/Signup)**:
  - Product Card → Tap **"Reserve (Pay at Shop)"** → Enter Name + Mobile Number + Pickup Window → Big emerald **"Confirm Pickup"** button.
  - Instant Confirmation Card showing Pickup Code (`RM-4821`), Salon Address/Landmark, Live Status, **"Share / Save Screenshot"**, and a lightweight **"Track My Order"** lookup (`orderCode` + last 4 digits of phone).
- **Upgraded `/b/{slug}` Public Page**:
  - Keeps the 3-second live crowd gauge + free/busy staff dots at the top, and adds a clean **"Available at This Salon"** product showcase strip below it linking straight to `shop.radhameera.com/s/{slug}`.

### B. Admin Dashboard Alerts & Product Manager (`radhameera.com/admin/*`)
- **Home Dashboard Pickup Alert**: Prominent amber/emerald banner on `/admin` whenever `confirmedOrdersCount > 0` (*"2 Pickup Orders Held — Keep items aside, do not sell to walk-ins"*).
- **Products Manager (`/admin/products`)**: Upload product photo, set price (`₹`), available stock (`- 1 +` quick stock adjust), and active toggle.
- **Orders Queue (`/admin/orders`)**: Big mobile-friendly cards sorted newest-first with Pickup Code (`RM-4821`), customer name/phone (click-to-call/WhatsApp), reserved item list, and 1-tap **`Mark Ready`**, **`Cash Paid & Picked Up`**, or **`Cancel & Release Stock`** buttons.
- **Branch Area Setup (`/admin/settings`)**: Easy fields for City, Area Name, Pincode, Pickup Address, and optional "Pin Current Shop Location" button for nearby search.

---

## 6. Infrastructure & DNS Setup (`shop.radhameera.com`)

1. **Namecheap DNS**: Add an **A Record** `shop` → `103.173.99.179` (TTL 5 min).
2. **SSL Certificate**: Expand Certbot to cover `shop.radhameera.com`:
   ```bash
   certbot certonly --webroot -w /var/www/certbot --expand \
     -d radhameera.com -d www.radhameera.com -d shop.radhameera.com
   ```
3. **Nginx**: Add a second `server` block for `shop.radhameera.com` routing `/` → `shop-web:3000`, `/api/` → `api:3001`, `/ws/` → `api:3001`, and `/uploads/` → local volume `/var/uploads`.
4. **Sequential Docker Build on `3.8 GiB` VPS**: Build one image at a time (`up -d --build api`, then `web`, then `shop-web`) to stay safely within memory until upgrading to a larger VPS next month.

---

## 7. Phased Implementation Roadmap

### Phase S1 — Area Metadata, Products Catalog & Admin Management (Complete)
- [x] Add `city`, `area_name`, `pincode`, `address_line`, `latitude`, `longitude` to `locations` + Drizzle migration (`0001_opposite_orphan.sql`).
- [x] Create `products` table, `/uploads` local image upload endpoint (magic-byte check + size limit), and `/admin/products` + `/admin/settings` area UI.
- [x] Update `/b/{slug}` client view with salon area/address and attractive **"Products at This Salon"** preview strip.

### Phase S2 — Pickup Order Reservation & Anti-Oversell Locking (Complete)
- [x] Create `pickup_orders` & `pickup_order_items` tables (`0002_puzzling_kabuki.sql`) + `SELECT ... FOR UPDATE` stock reservation/release logic + idempotency.
- [x] Build `/admin/orders` queue + Dashboard *"Hold Reserved Stock"* alert banner + optional order-expiry release.
- [x] Real-MySQL integration tests verifying concurrent last-item reservation (`1` succeeds, `1` gets `409 Out of Stock`) and cancellation stock restoration.

### Phase S3 — `shop.radhameera.com` Storefront, Nearby Discovery & Live Status (Complete)
- [x] Scaffold `apps/shop` (Nuxt 4 + Nuxt UI) with `shop.radhameera.com` home, area/pincode filter, client/server "Near Me" Haversine sorting, `/s/{slug}` salon storefront, live WebSocket crowd badges, and 2-tap guest pickup confirmation + order lookup.
- [x] Playwright E2E tests (`360px` & `1440px`) + Nginx/Docker Compose deployment artifacts (`shop.Dockerfile`, `salonlive.conf`, `docker-compose.prod.yml`) + multi-origin CORS/WS support on `shop.radhameera.com`.

### Phase S4 — Future Upgrade (When Ready)
- [ ] Online payments (Razorpay/UPI), local home delivery radius & fees, and migration to larger VPS if traffic grows.
