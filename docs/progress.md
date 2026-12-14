# Implementation Progress Log

Last updated: 2026-12-14

---

## Current Status: Phase S3 Complete (Local Marketplace Storefront `apps/shop`, Nearby Discovery & Production Subdomain Config) — Ready for Server Redeploy & Owner Review

### Completed in Phase S3
- **Shared Geo & Marketplace API (`packages/shared/`, `apps/api/`)**:
  - Added Haversine `calculateDistanceKm` + `formatDistanceLabel` (`packages/shared/src/geo.ts` + unit tests) and marketplace query/response schemas in `packages/shared/src/schemas.ts`.
  - Implemented `GET /api/v1/public/shop/areas`, `GET /api/v1/public/shop/salons`, and `GET /api/v1/public/shop/products` (`apps/api/src/modules/commerce/marketplace.ts`) with area/pincode/category/open-now filtering, optional `lat`/`lng` Near-Me sorting, and live salon Open/Crowd badges.
  - Added `SHOP_ORIGIN` to `apps/api/src/config/env.ts` and multi-origin allowlist to CORS (`apps/api/src/app.ts`) and `/ws/traffic` (`apps/api/src/realtime/traffic-ws.ts`), verified in `apps/api/tests/unit/security.test.ts` and `apps/api/tests/integration/phaseS3.test.ts`.
- **`apps/shop` Storefront (`shop.radhameera.com`) & Cross-Links (`apps/web`)**:
  - Created `apps/shop` (`@salonlive/shop`, Nuxt 4 + Nuxt UI) with marketplace home (`/`), Near-Me GPS & area/pincode discovery, dedicated salon storefront (`/s/[slug]`) with live `/ws/traffic` crowd pill, 2-tap guest pickup modal (`ReservePickupModal.vue`) generating `RM-XXXXX` pickup codes, and order status lookup (`/orders`).
  - Added `NUXT_PUBLIC_SHOP_ORIGIN` cross-links (`Reserve on Shop →`) on `apps/web` `/b/[slug]`.
- **Production Subdomain Container & Nginx Config (`deploy/`)**:
  - Added `deploy/docker/shop.Dockerfile`, `shop-web` service (`512M` cap) + `SHOP_ORIGIN` / `NUXT_PUBLIC_SHOP_ORIGIN` in `deploy/compose/docker-compose.prod.yml`, and `shop.radhameera.com` server blocks in `deploy/nginx/salonlive.conf`.

### Completed in Phase S2
- **Data Model & Migration (`apps/api/src/db/`, `packages/shared/`)**:
  - Added `pickup_orders` (`PAY_AT_SHOP`, `SHOP_PICKUP`, `CONFIRMED|READY|PICKED_UP|CANCELLED|EXPIRED`, `order_code`, `request_fingerprint`, `expires_at`, `idempotency_key`) and `pickup_order_items` (`0002_puzzling_kabuki.sql`).
  - Added Zod schemas, enums, and DTOs in `packages/shared/src/enums.ts` and `packages/shared/src/schemas.ts`.
- **Transactional Pickup Locking & Orders API (`apps/api/src/modules/commerce/orders.ts`)**:
  - Implemented `POST /api/v1/public/shop/orders` (rate-limited, SHA-256 payload fingerprint idempotency, deterministic `productId` `SELECT ... FOR UPDATE` row locking with transient `ER_CHECKREAD`/`ER_LOCK_DEADLOCK` retry, atomic `available_qty -> reserved_qty` move, counter pickup code `RM-XXXXX`).
  - Implemented `GET /api/v1/public/shop/orders/lookup` (`orderCode` + `phoneLast4`), `GET /api/v1/orders` (status/search filters + live hold counts), `PATCH /api/v1/orders/:id` (`MARK_READY`, `COMPLETE_PICKUP`, `CANCEL` stock restore with optimistic `version` check), and `POST /api/v1/orders/release-expired` + CLI `pnpm --filter @salonlive/api cleanup:expired-orders` (`apps/api/src/cli/release-expired-orders.ts`).
- **Admin Hold Alerts & Queue UI (`apps/web/`)**:
  - Added prominent **Pickup Order(s) Held — Do Not Sell to Walk-Ins** banner on `/admin` showing active pickup codes and totals.
  - Built `/admin/orders` with status filter tabs, hold summary strip, Call & WhatsApp buttons, `Mark Ready`, `Cash Paid & Picked Up`, `Cancel & Release`, and `Release Expired Holds`.

### Completed in Phase S1
- **Data Model & Migration (`apps/api/src/db/`, `packages/shared/`)**:
  - Extended `locations` with `city`, `area_name`, `pincode`, `address_line`, `latitude`, `longitude` (`idx_locations_pincode`, `idx_locations_city_area`) and added tenant-scoped `products` table (`0001_opposite_orphan.sql`).
  - Added Zod contracts and DTOs in `packages/shared/src/schemas.ts` for business area settings, admin `ProductDto`, and public `PublicProductDto` / `PublicLocationProductsResponse`.
- **Commerce Module & Image Uploads (`apps/api/src/modules/commerce/`, `businesses/`, `traffic/`)**:
  - Extended `GET/PATCH /api/v1/business` and `GET /api/v1/public/locations/:slug/branding` with salon area/pickup address metadata.
  - Implemented `GET/POST /api/v1/products`, `PATCH /api/v1/products/:id` (with `SELECT ... FOR UPDATE`, optimistic `version` `409` conflict guard, quick stock adjustment, and `audit_events`), `POST /api/v1/products/upload-image` (raw binary JPEG/PNG/WebP up to 2 MB with magic-byte validation), `GET /uploads/products/:filename`, and anonymous `GET /api/v1/public/locations/:slug/products`.
  - Updated `deploy/nginx/salonlive.conf`, `deploy/compose/docker-compose.prod.yml`, and `deploy/docker/api.Dockerfile` for persistent `/var/uploads` product photos, and updated `apps/api/src/db/seed.ts` with demo area + 2 sample products.
- **Admin & Public Client UI (`apps/web/`)**:
  - Updated `/admin/settings` with City, Area, Pincode, Address, and optional GPS shop pin.
  - Built `/admin/products` with photo upload preview, category pills, `- 1 +` quick shelf stock stepper, Edit drawer, and visibility toggle.
  - Upgraded `/b/{slug}` with salon area/address strip, **"Products at This Salon"** showcase grid, and interactive Quick-View card (`apps/web/app/i18n/messages.ts`).

### Completed in Phase 5
- **Security Hardening & Architecture Verification (`apps/api`)**:
  - Updated `apps/api/src/app.ts` with `trustProxy: 'loopback, linklocal, uniquelocal'` in production, extended Pino redaction (`cookie`, `authorization`, `set-cookie`, `password`, `passwordHash`, `token`, `csrfToken`), and defensive HTTP security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`).
  - Added `apps/api/src/cli/cleanup-traffic-events.ts` (`pnpm --filter @salonlive/api cleanup:traffic`) to prune delivered `traffic_events` older than 30 days without touching `audit_events` or financial records.
  - Added `apps/api/tests/unit/security.test.ts` verifying production security headers, 500 error redaction, and strict decoupling of `traffic` & `realtime` from `salon-management` & `earnings`.
  - Adjusted `/ws/traffic` rate limit (`600/min`) in `apps/api/src/realtime/traffic-ws.ts` so bursty public WebSocket traffic succeeds without relaxing `/auth/login` (`10/min`).
- **Load Benchmark (`apps/api/tests/load/ws-load.ts`)**:
  - Added `pnpm --filter @salonlive/api test:load` verifying 200 simultaneous public WebSocket connections (`apiSnapshotP95Ms: 5.2ms`, `wsBroadcastP95Ms: 32.51ms`, `wsBroadcastMaxMs: 32.86ms`).
- **Production Deployment, Proxy & Backup Artifacts (`deploy/`, `packages/shared`, `docs/`)**:
  - Added `packages/shared/tsconfig.build.json` and compiled `packages/shared/dist` exports for native Node production execution.
  - Created `deploy/docker/api.Dockerfile`, `deploy/docker/web.Dockerfile`, `.dockerignore`, `deploy/compose/docker-compose.prod.yml` (internal-only MySQL 8.4 + one-shot `migrate` profile + healthchecks + non-root app containers), and `deploy/nginx/salonlive.conf` (TLS + `/ws/` upgrade + headers).
  - Created `deploy/backup/backup-mysql.sh` (AES256-encrypted `mysqldump`, 7 daily + 4 weekly retention) and `deploy/backup/restore-drill.sh` (non-destructive isolated DB verification).
  - Created `docs/deployment.md` (Ubuntu 24.04 VPS hardening, least-privilege MySQL SQL grants, TLS/Nginx, operator CLI, rollback, and pilot go-live checklist) and updated `docs/test-plan.md`.

---

## Phase Checklist

### Phase 0–4
- [x] Complete

### Phase 5 — Production Hardening & Pilot
- [x] Security review, decoupling guard tests, 200-socket WebSocket load benchmark, production Docker/Compose/Nginx, encrypted backup/restore scripts, and `docs/deployment.md` / `docs/server-setup-radhameera.md`
- [x] Live VPS deployment (`radhameera.com` / `103.173.99.179`), Let's Encrypt HTTPS, `https://radhameera.com/api/v1/health` (`200 ok`), and encrypted MySQL backup + restore drill (`17` tables verified)
- [ ] Schedule daily backup cron, verify `wss://` in browser, and complete 1-salon pilot sign-off

### Shop & Local Pickup Marketplace — Phase S1
- [x] Location area columns + `products` table (`0001_opposite_orphan.sql`), `commerce` API + magic-byte image uploads, `/admin/products` + `/admin/settings`, and `/b/{slug}` product showcase strip

### Shop & Local Pickup Marketplace — Phase S2
- [x] `pickup_orders` & `pickup_order_items` tables (`0002_puzzling_kabuki.sql`), `SELECT ... FOR UPDATE` concurrent stock reservation, `/admin` hold alert banner, `/admin/orders` management queue, expiry release, and concurrent real-MySQL tests

### Shop & Local Pickup Marketplace — Phase S3
- [x] `apps/shop` storefront (`/` nearby marketplace, `/s/[slug]` salon shop + live WebSocket status, 2-tap pickup confirmation, `/orders` lookup), marketplace APIs, multi-origin CORS/WS, Nginx/Docker configs, and `mobile-360` + `desktop-1440` E2E coverage
- [x] Client UX upgrade: 2-tab mobile/desktop layout (`Live Track` & `Products`, sticky mobile bottom bar, and live SVG Crowd Gauge on `/s/[slug]`) across both `radhameera.com/b/[slug]` and `shop.radhameera.com`

---

## Verification Log
- `2026-12-14` (Client 2-Tab UX Polish — Final Check):
  - `pnpm test:e2e` -> **Passed** (`4/4`: `salonlive.spec.ts` + `shop.spec.ts` across `mobile-360` & `desktop-1440`, verifying 2-tab switching and zero horizontal overflow)
  - `pnpm lint` -> **Passed** (`0` errors, `0` warnings)
  - `pnpm typecheck` -> **Passed** (`@salonlive/shared`, `@salonlive/api`, `@salonlive/web`, `@salonlive/shop`)
  - `pnpm build` -> **Passed** (`@salonlive/shared`, `@salonlive/api`, `@salonlive/web`, `@salonlive/shop`)
- `2026-12-14` (Phase S3 Final Verification — Local MySQL + API + Web + Shop):
  - `pnpm lint` -> **Passed** (`0` errors, `0` warnings)
  - `pnpm typecheck` -> **Passed** (`@salonlive/shared`, `@salonlive/api`, `@salonlive/web`, `@salonlive/shop`)
  - `pnpm test:unit` -> **Passed** (`@salonlive/shared`: `7/7`; `@salonlive/api`: `4/4`)
  - `pnpm --filter @salonlive/api test:integration` -> **Passed** (`6` files, `10` tests across `phase1`, `phase2`, `phase3`, `phaseS1`, `phaseS2`, `phaseS3` against real MySQL)
  - `pnpm build` -> **Passed** (`@salonlive/shared`, `@salonlive/api`, `@salonlive/web`, `@salonlive/shop`)
  - `pnpm test:e2e` -> **Passed** (`4/4`: `salonlive.spec.ts` + `shop.spec.ts` across `mobile-360` and `desktop-1440`)
- `2026-12-14` (Phase S2 Verification — Local MySQL + Vite/Nitro):
  - `pnpm --filter @salonlive/api db:migrate` -> **Passed** (`0002_puzzling_kabuki.sql` applied)
  - `pnpm lint` -> **Passed** (`0` errors, `0` warnings)
  - `pnpm typecheck` -> **Passed** (`@salonlive/shared`, `@salonlive/api`, `@salonlive/web`)
  - `pnpm test:unit` -> **Passed** (`@salonlive/shared`: `5/5`; `@salonlive/api`: `4/4` across `health.test.ts` & `security.test.ts`)
  - `pnpm --filter @salonlive/api test:integration` -> **Passed** (`5` files, `8` tests across `phase1`, `phase2`, `phase3`, `phaseS1`, `phaseS2` against real MySQL)
  - `pnpm test:e2e` -> **Passed** (`2/2`: `mobile-360` + `desktop-1440` Playwright E2E including pickup reservation -> `/admin` hold banner -> `/admin/orders` Mark Ready & Cash Paid -> `/b/{slug}` decremented stock)
  - `pnpm build` -> **Passed** (`@salonlive/shared`, `@salonlive/api`, `@salonlive/web`)
- `2026-12-14` (Phase S1 Verification — Local MySQL + Vite/Nitro):
  - `pnpm --filter @salonlive/api db:migrate` -> **Passed** (`0001_opposite_orphan.sql` applied)
  - `pnpm --filter @salonlive/api db:seed` -> **Passed** (`emerald-demo` seeded with area metadata & sample products)
  - `pnpm lint` -> **Passed** (`0` errors, `0` warnings)
  - `pnpm typecheck` -> **Passed** (`@salonlive/shared`, `@salonlive/api`, `@salonlive/web`)
  - `pnpm test:unit` -> **Passed** (`@salonlive/shared`: `5/5`; `@salonlive/api`: `4/4` across `health.test.ts` & `security.test.ts`)
  - `pnpm --filter @salonlive/api test:integration` -> **Passed** (`4` files, `6` tests: `phase1`, `phase2`, `phase3`, `phaseS1` against real MySQL)
  - `pnpm test:e2e` -> **Passed** (`2/2`: `mobile-360` + `desktop-1440` Playwright E2E including `/admin/settings` area, `/admin/products`, and `/b/{slug}` products strip)
  - `pnpm build` -> **Passed** (`@salonlive/shared`, `@salonlive/api`, `@salonlive/web`)
- `2026-12-12` (Live VPS Deployment — `radhameera.com`):
  - `curl -fsS https://radhameera.com/api/v1/health` -> **Passed** (`{"status":"ok","service":"salonlive-api","db":"connected"}`)
  - `backup-mysql.sh` + `restore-drill.sh` -> **Passed** (AES256 encrypted `mysqldump` restored and verified `17` tables in isolated drill DB)
- `2026-12-12` (Phase 5 Final Pass):
  - `pnpm lint` -> **Passed** (0 errors, 0 warnings)
  - `pnpm typecheck` -> **Passed** (`@salonlive/shared`, `@salonlive/api`, `@salonlive/web`)
  - `pnpm build` -> **Passed** (`@salonlive/shared` `dist/`, `@salonlive/api` `dist/`, `@salonlive/web` `.output/` + PWA `sw.js`)
  - `pnpm test:unit` -> **Passed** (`@salonlive/shared`: 5/5; `@salonlive/api`: 4/4 across `health.test.ts` + `security.test.ts`)
  - `pnpm --filter @salonlive/api test:integration` -> **Passed** (`phase1.test.ts` + `phase2.test.ts` + `phase3.test.ts` against real MySQL + WebSockets)
  - `pnpm --filter @salonlive/api test:load` -> **Passed** (`200/200` sockets connected & delivered, `apiSnapshotP95Ms: 5.2`, `wsBroadcastP95Ms: 32.51`)
  - `pnpm test:e2e` -> **Passed** (`mobile-360` + `desktop-1440` Playwright E2E tests)
