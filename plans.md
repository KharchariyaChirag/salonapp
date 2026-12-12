# Salon Management & Live Traffic Platform — MVP Implementation Plan

Version 1.1 | 12 December 2026 | Working product name: SalonLive (placeholder)

## 1. Product mission and scope
Build a beautiful, fast, mobile-first multi-tenant SaaS platform that feels effortless for non-technical salon owners, busy stylists/barbers, and walk-in customers. Salon is the initial business vertical; the live traffic engine must work independently of salon earnings and services so other verticals can adopt it later. A business can have multiple locations in the schema; MVP UI supports one initial location per business. Two portals only: authenticated business portal (owner/admin and employees), and anonymous customer traffic portal. Provision businesses through a protected operator command initially; no self-service billing.

### MVP 1: Management
- Admin creates employees, activates/deactivates accounts, creates services, sets customer service prices and employee-specific compensation per service.
- Employees record completed services daily, with service, quantity, completion time and optional note. Default quantity 1; no customer PII required.
- Employees see their own daily entries, earnings and date-filtered history. Admin sees all employees, totals, service counts, revenue (recorded service value, not cash collected) and earnings liability.
- Admin can correct or void entries with reason and audit trail. Employee may edit own entries until day close, subject to admin policy; closed day corrections are admin-only and audited. Never silently delete financial history.
- Separate service price from employee pay. Support fixed INR amount per service and optionally percentage of service price; no taxes, tips, payroll deductions or payment processing in MVP. Earnings are accrued, not necessarily paid. Default fixed amount; percentage mode may be disabled until owner confirms. No payroll compliance claims.

### MVP 2: Live traffic
- Admin manually controls store open/closed, crowd status and waiting count; updates each employee availability. Employees do not change public traffic in MVP unless later granted permission.
- Public link and QR code per location; no customer account. Display open/closed, crowd level, anonymous available/busy staff counts, last update, optional manually entered wait estimate, and current occupancy visualization. Do not show earnings, employee identities, customer names or internal data.
- Real-time WebSocket updates (`ws` on Node.js), no recurring HTTP polling for live data. HTTP initial snapshot and reconnect recovery permitted. Show disconnected/stale status; never fabricate live data or historical trends.
- Traffic engine uses generic resources (staff, chairs, bays, etc.) with configurable labels and thresholds. Salon-specific service entries must not automatically change traffic unless explicitly configured in a later release.

### Not in MVP
Appointments, queue reservations, online payments, payroll disbursement, POS, inventory, CRM, loyalty, AI predictions, geolocation discovery, push notifications, native apps, subscriptions, microservices, Redis, and multi-location administration UI. Do not implement these without approval.

## 2. Technology and design decisions
| Layer | Choice | Rationale |
|---|---|---|
| Frontend | Nuxt 4, Vue 3, TypeScript, Pinia | Unified TypeScript stack; SSR public landing and responsive app |
| UI | Nuxt UI (v3/v4), Tailwind CSS 4, Lucide icons | Accessible, mobile-friendly, consistent reusable components |
| Charts | CSS/SVG for traffic; Apache ECharts lazy-loaded for reports | Lightweight customer page; fast initial load on mobile |
| Backend | Node.js 22/24 LTS, TypeScript, Fastify (modular monolith REST API), Zod | Fast, low-memory runtime; shared TypeScript/Zod contracts with Nuxt; ideal for VPS |
| Realtime | Native WebSockets (`ws` / `@fastify/websocket`), WebSockets only | Lightweight location rooms, typed JSON frames, zero polling, single-process fit |
| DB | MySQL 8.0+ / 8.4 LTS (InnoDB), Drizzle ORM + `mysql2` (`drizzle-kit` migrations) | Transactions, `SELECT ... FOR UPDATE` row locking, composite FKs, strict UTC `DATETIME(3)`, integer paise amounts |
| Auth | Session-based auth (`@node-rs/argon2` hashing, DB-backed `HttpOnly` `SameSite` cookies, CSRF token) | Instant session revocation for deactivated staff; no tokens in `localStorage` |
| Shared Contracts | pnpm workspace `packages/shared` (Zod schemas & TypeScript DTOs) + `@fastify/swagger` OpenAPI | Single source of truth for validation and types across frontend & backend |
| Client | Installable PWA (`@vite-pwa/nuxt`); service worker caches static shell only | Mobile app feel without native app cost |
| Deployment | Ubuntu 24.04 LTS, Docker Compose, Nginx, TLS (Let's Encrypt) | Single inexpensive VPS; simple Node + MySQL stack |
| Testing | Vitest (unit + integration against real MySQL 8+), Playwright (E2E) | Unified TypeScript test toolchain verifying finance, isolation, and realtime |

*Backend choice note (Node.js vs PHP):* Node.js (TypeScript + Fastify) is selected over PHP because the platform requires long-lived WebSocket rooms alongside REST APIs without running a separate daemon (such as PHP-FPM + Laravel Reverb/Swoole), allows sharing exact Zod validation and rounding logic with Nuxt 4 in `packages/shared`, and keeps memory usage low on a single VPS.

Pin compatible stable versions and lockfiles (`pnpm-lock.yaml`), use supported Node LTS (22 or 24 LTS), and verify upstream docs before scaffolding. Avoid paid UI kits and external realtime services. Single origin routes `/api` and `/ws` to the Fastify API, and all other requests to Nuxt. Use modular monolith module boundaries inside `apps/api/src/modules/*`; avoid unnecessary generic repository abstractions over Drizzle.

## 3. Repository structure
```text
/
  plans.md
  AGENTS.md
  README.md
  package.json
  pnpm-workspace.yaml
  docs/
    decisions.md
    api.md
    data-model.md
    ui-design.md
    test-plan.md
    deployment.md
    progress.md
  packages/
    shared/                     # Shared Zod schemas, DTO types, rounding & INR formatting helpers
  apps/
    web/                        # Nuxt 4 + Nuxt UI + Tailwind CSS 4 + Pinia + PWA
      app/pages/
        index.vue
        login.vue
        b/[slug]/index.vue
        admin/index.vue
        admin/employees/index.vue
        admin/services/index.vue
        admin/rates.vue
        admin/entries.vue
        admin/traffic.vue
        admin/reports.vue
        admin/settings.vue
        staff/index.vue
        staff/entries.vue
        staff/history.vue
      app/components/{ui,management,traffic}/
      app/composables/
      app/stores/
      app/middleware/
    api/                        # Node.js + TypeScript + Fastify modular monolith
      src/
        app.ts
        server.ts
        config/
        db/                     # Drizzle schema, migrations, seeds, transaction/lock helpers
        plugins/                # auth, csrf, rate-limit, problem-details error handler, swagger
        modules/
          businesses/
          identity/
          salon-management/
          earnings/
          traffic/
        realtime/               # WebSocket server (/ws/traffic), location rooms, outbox dispatcher
      tests/
        unit/
        integration/
  tests/
    e2e/                        # Playwright cross-portal & responsive E2E tests
  deploy/
    nginx/
    compose/
    backup/
  .env.example
```
Each module owns its domain logic, application services, route handlers, and contracts. `traffic` depends on business/location and generic resource identities, never on employee compensation. Publish only safe DTOs. Keep schema migrations in `apps/api/src/db/migrations` via `drizzle-kit`. Add module-boundary lint/architecture checks where useful.

## 4. Roles and access matrix
| Action | Owner/admin | Employee | Public customer |
|---|---|---|---|
| Manage business/services/rates/employees | Own tenant | No | No |
| Add service entries | Any own-tenant employee | Self only | No |
| Read earnings | Own tenant | Self only | No |
| Correct entries | Own tenant, audited | Own open-day entries only | No |
| Close day | Yes | No | No |
| Update crowd/resource status | Yes | No | No |
| Read published traffic | Yes | Yes | Yes |
Enforce on server, including database queries and WebSocket room subscriptions. Do not trust tenant ID, employee ID or role supplied by client. Resolve memberships from the authenticated server-side session and validate that the target location belongs to the active tenant. Separate operator provisioning (CLI/script) from business admin. No public registration for staff; use one-time invitation or reset link. Rate-limit login, public endpoints, and WebSocket handshakes/subscriptions. Use Argon2id password hashing, DB-backed `HttpOnly` `SameSite=Lax` cookies, HTTPS in production, CSRF protection for cookie-authenticated state changes, account lockout, and immediate session deletion/revocation when a member is deactivated.

## 5. Data model
Use UUID identifiers (`CHAR(36)`), strict UTC `DATETIME(3)` for timestamps (enforce `timezone: 'Z'` / UTC on connection and app layer), IANA business timezone (`Asia/Kolkata` default) in `businesses.timezone`, local `DATE` for `business_date` derived server-side, INR currency initially, and integer paise (`BIGINT` / `INT`) consistently (never floating-point numbers). All tenant-owned tables use InnoDB (`utf8mb4_unicode_ci`), include `business_id`, composite tenant-aware foreign keys, and tenant-scoped indexes. Global unique normalized public slug; do not reuse retired slugs without review.

| Table | Important columns / constraints |
|---|---|
| businesses | id, name, type, timezone, currency, active |
| locations | id, business_id, name, slug, public_enabled, active |
| users | id, email/phone login identifier, password_hash (Argon2id), failed_login_count, locked_until, active |
| sessions | id (hashed token), user_id, active_business_id, expires_at, revoked_at, created_at |
| invitations / reset_tokens | id, user_id, business_id, token_hash, purpose, expires_at, used_at |
| memberships | business_id, user_id, role, active; unique `(business_id, user_id)` |
| employees | id, business_id, location_id, membership_id, display_name, active |
| services | id, business_id, name, category, default_price_paise, active, version |
| employee_service_rates | id, business_id, employee_id, service_id, mode, value, effective_from, effective_to; non-overlapping validity windows enforced transactionally with `SELECT ... FOR UPDATE` row locks |
| service_entries | id, business_id, location_id, employee_id, service_id, completed_at, business_date, quantity, unit_price_snapshot, rate_mode_snapshot, rate_value_snapshot, unit_earning_snapshot, total_revenue, total_earning, status, idempotency_key, version, created_by, created_at |
| business_day_closures | id, business_id, location_id, business_date, closed_by, closed_at; unique `(location_id, business_date)` |
| traffic_resources | id, business_id, location_id, resource_type, internal_label, optional employee_id, active, status, updated_at |
| traffic_settings | id, business_id, location_id, resource_singular, resource_plural, stale_after_minutes, threshold_settings |
| traffic_state | id, business_id, location_id, is_open, crowd_level, waiting_count nullable, wait_min/max nullable, updated_at, updated_by, version |
| traffic_events | id, business_id, location_id, version, safe_snapshot_json, changed_at, published_at nullable; unique `(location_id, version)` |
| audit_events | id, business_id, actor_id, entity_type, entity_id, action, safe before/after, reason, occurred_at |

Index entries by `(business_id, location_id, business_date, employee_id)`; rates by `(employee_id, service_id, effective_from)`; traffic events by `(published_at, location_id, version)` for fast outbox polling/retry; sessions by `user_id` and `expires_at`. Exclude voided entries from totals. No hard delete for employees/services with history. Never store authentication secrets or tokens in `audit_events`. Use optimistic concurrency `version` checks and HTTP 409 on conflicting edits. Run migrations with a separate privileged DB user; application DB user uses least privilege (`SELECT, INSERT, UPDATE, DELETE` only, no DDL). Enforce strict `business_id` scoping in every query/repository helper and verify via cross-tenant integration tests.

## 6. Earnings rules and examples
- Rate selected for employee/service at completion time, server-side. A missing rate blocks entry and tells employee to contact admin. Zero pay must be explicit, not missing. Disallow future dates and restrict backdating by configurable admin policy.
- Fixed rate: unit earnings = configured fixed amount. Percentage: unit earnings = service price snapshot × percent / 100, rounded to paise using a documented midpoint rule (half away from zero). Multiply rounded unit earnings by quantity. Validate positive bounded integer quantity, price/pay nonnegative, percent 0–100. Fixed pay above service price requires explicit admin confirmation or is rejected in MVP.
- Total recorded revenue = unit price × quantity. Total accrued earnings = unit earnings × quantity. Daily totals sum active entries by business-local day; do not maintain independent mutable counters in MVP.
- Snapshot price and pay when saving entry; subsequent pricing changes never modify historical records. If service or employee changes on correction, resolve valid rate at completion time and audit old/new values. Service price is current configured price at initial entry unless admin supplies audited historical price for backdated entry; document this limitation in UI. Reject inconsistent date/rate combinations.
- Idempotency key unique per tenant and actor/operation; same key + different payload conflicts (HTTP 409). Commit entry and audit atomically. For closed-day corrections, lock closure/entry transactionally (`SELECT ... FOR UPDATE`) and require reason. Coordinate day closing and entry writes using a common transactional lock. No duplicate entry after retry or double tap.

Example: haircut customer price ₹200, employee A fixed pay ₹80, employee B fixed pay ₹60. A performs 5 haircuts plus 2 beard trims at ₹100 customer price / ₹40 pay: recorded revenue ₹1,200; earnings ₹480; remaining revenue before expenses ₹720 (not profit). B performs 3 haircuts: revenue ₹600, earnings ₹180. Total recorded revenue ₹1,800 and employee earnings ₹660. A rate change tomorrow does not alter these totals.

## 7. Live traffic domain
Status: `CLOSED`, `QUIET`, `MODERATE`, `BUSY`, `FULL`, `UNKNOWN`. Admin manual crowd status is the MVP source of truth; do not infer it from daily sales or website visits. Staff resource statuses `AVAILABLE`, `BUSY`, `ON_BREAK`, `OFF_DUTY`; counts aggregate only active resources. Total on-duty = `available + busy + on_break`; exclude `off_duty`. Capacity utilization = `busy / (available + busy)` if denominator > 0, otherwise unknown. Label this as staff utilization, not physical customer occupancy. Waiting count optional and independent. Display approximate wait range only if admin has entered it. Closed overrides other public statuses and hides waiting/availability claims. Reopening requires refreshed status; do not restore stale availability automatically.

Default stale window 30 minutes, configurable. Show last verified time, stale after threshold, and prompt admin to refresh status. Never label stale data live. Optional automatic status algorithm is a future extension: configurable thresholds, no fixed salon assumptions. Current `version` number increments transactionally whenever public state or resource changes; persist snapshot/event in the same DB transaction (`traffic_events` outbox). Publish after commit. If WebSocket broadcast fails, a lightweight background dispatcher retries persisted unpublished `traffic_events` with at-least-once delivery; clients drop duplicate or older versions. In-memory location rooms in Fastify are sufficient for one API instance, not multiple instances.

### Realtime protocol
1. Client opens public page `/b/{slug}` and opens a native WebSocket connection to `/ws/traffic` (no HTTP long-polling fallback).
2. Client sends `{ "type": "subscribe", "slug": "..." }`. Server validates `public_enabled` and active business/location, resolves safe internal location ID, and registers the socket in that location's room. Rate-limit subscriptions and cap one active location subscription per public socket (leaving previous room when switching).
3. Client fetches safe initial snapshot via `GET /api/v1/public/locations/{slug}/traffic` (or receives initial snapshot frame after subscribe) and compares `version` so a late snapshot cannot overwrite a newer push. Subscribe before fetching snapshot to prevent missed updates.
4. Admin updates status via REST with expected `version`. Server validates authorization, commits DB + outbox event, and broadcasts `{ "type": "traffic_updated", "data": PublicTrafficDto }` to that location room only. Admin private events (if any) use separate authenticated channels; never reuse public payload for private data.
5. Clients update the visual indicator smoothly without page reload. Reconnect uses bounded exponential backoff + jitter, rejoins the room, and re-fetches snapshot; handle initial connect failure gracefully. No regular HTTP polling. On disconnect, display last known status with a clear offline/reconnecting banner; a local browser timer updates "last updated X mins ago" age. Revalidate on tab `visibilitychange` resume/reconnect. Disabling public access broadcasts `{ "type": "location_unavailable", "slug": "..." }`, closes/removes room subscribers, and makes public endpoints return 404.

Public DTO: `slug`, `displayName`, `isOpen`, `crowdLevel`, `availableCount`, `busyCount`, `onBreakCount` (optional), `waitingCount` (nullable), `estimatedWaitMin`, `estimatedWaitMax` (nullable), `resourceLabel`, `updatedAtUtc`, `staleAfterMinutes`, `version`. No internal IDs, salaries, staff names, contact records or audit details. Use `Cache-Control: no-store` for live snapshot, safe static caching for branding.

## 8. REST API outline
Prefix `/api/v1`. RFC 9457 `application/problem+json` error responses, bounded pagination (default 25, max 100), date range bounds, validation errors `400`, unauthenticated `401`, forbidden `403`/`404` as appropriate, conflicts `409`, throttling `429`. All write endpoints enforce tenant, role, and CSRF validation. Use selected active tenant from authorized session context.

| Method | Route | Access |
|---|---|---|
| POST | `/auth/login`, `/auth/logout` | Auth flow |
| GET | `/auth/me` | Authenticated |
| GET/POST | `/employees`, `/services` | Admin |
| PATCH | `/employees/{id}`, `/services/{id}` | Admin |
| GET/PUT | `/employees/{id}/rates` | Admin |
| GET | `/staff/my-services` | Employee, own eligible services/rates |
| GET/POST | `/entries` | Admin/employee scoped |
| PATCH | `/entries/{id}` | Scoped correction |
| POST | `/entries/{id}/void` | Admin |
| GET | `/reports/daily?date=YYYY-MM-DD` | Admin/employee scoped |
| POST | `/days/{date}/close` | Admin |
| GET/PATCH | `/locations/{id}/traffic` | Admin |
| PATCH | `/locations/{id}/resources/{resourceId}` | Admin |
| GET | `/public/locations/{slug}/traffic` | Anonymous safe DTO |
| GET | `/public/locations/{slug}/branding` | Anonymous safe DTO |
| WS | `/ws/traffic` | WebSocket public subscriptions |

Document request/response examples and version semantics in `docs/api.md` before implementing frontend. Public WebSocket endpoint must not accept mutation commands. Limit message size (e.g., 4 KB), idle timeouts, and concurrent connections per IP; enforce strict origin allowlist (same-origin in production; explicit localhost origins in dev). Avoid leaking tenant existence through error responses.

## 9. UI/UX specification (User-Friendly First)
Design goal: a warm, calm, high-craft salon experience that feels as intuitive as WhatsApp or UPI — never a cramped enterprise spreadsheet or generic admin template. Working brand `SalonLive` is a placeholder; keep business name, logo, accent, and resource terminology configurable.

### Visual & Ergonomic Foundations
- **Palette**: Warm ivory `#F7F6F2` background, pure white `#FFFFFF` cards, charcoal `#17251F` primary text, muted slate `#52605A` secondary text, deep emerald `#203D32` primary brand/CTA, restrained warm gold `#C59B43` highlight.
- **Traffic Semantic Colors** (always paired with clear labels + icons, never color alone): Quiet `#1E8E5A` (emerald green), Moderate `#D98218` (warm amber), Busy `#D95326` (coral orange), Full `#C42B2B` (crimson), Closed/Unknown `#64748B` (slate grey).
- **Typography & Spacing**: Clean humanist sans (`Inter` / `Plus Jakarta Sans` + system fallback) with `tabular-nums` for all prices, earnings, and times; `₹1,200` Indian grouping formatting; readable 12-hour timestamps paired with relative labels (`2 mins ago`). 8px spacing rhythm, 14–20px card corners, subtle borders, soft elevation, reduced-motion support.
- **Accessibility & Mobile Discipline**: WCAG AA contrast, full keyboard navigation, visible focus rings, minimum `44×44px` (ideally `48px+` on primary mobile buttons) touch targets. Zero horizontal scrolling across `360px`, `390px`, `768px`, `1024px`, and `1440px`. Skeleton loaders, encouraging empty states with 1-click next actions, accessible toast notifications with **Undo** where safe, and clear offline banners.
- **Plain, Friendly Copywriting**: Avoid accounting jargon on day-to-day screens. Use *"Today's Earnings"* (not *"Accrued Liability"*), *"Service Value"* with an info tooltip explaining recorded value vs. cash collected, and *"Free / Busy"* (not *"Resource Utilization"*). Keep all UI strings externalized for future Gujarati/Hindi localization.

### Admin Dashboard & Management (Low-Friction Control)
- **First-Run Onboarding Checklist**: When a new salon logs in, show a dismissible 3-step setup card (*1. Add your services -> 2. Add staff & their pay -> 3. Share your live link / QR*) so a non-technical owner is productive in under 5 minutes.
- **Today at a Glance**: Top live-status pill showing **OPEN / CLOSED** + current crowd level with a 1-tap **"Update Live Status"** button right on the home screen (no hunting through menus during rush hour).
- **Clear KPI Cards**: Today's Service Value, Staff Earnings Due, Services Completed, Staff Free/On Duty — with clear subtitle noting earnings are accrued (not yet marked paid) and never showing fake profit.
- **Easy Rate Matrix**: Assign pay for one staff member across all services (or one service across all staff) with live inline preview (*"Customer pays ₹200 -> Staff earns ₹80"*), quick toggle between ₹ Fixed and % Commission, and a visible amber badge if any active staff member is missing a rate for a service.
- **Safe Day Close Flow**: Simple end-of-day summary modal (*"12 services • ₹2,400 value • ₹920 staff earnings — Lock today's entries?"*) with plain explanation that closing locks staff edits while still allowing audited admin corrections.
- **Navigation**: Clean desktop sidebar + top bar with date picker; mobile bottom tab bar (`Home`, `Entries`, `Traffic`, `More`) so admins can manage everything comfortably on a phone.

### Employee Portal (2–3 Tap Quick Logging)
- **Mobile-First Bottom Tabs**: `Home`, `Quick Add` (sticky prominent action), `History`, `Profile`.
- **Today's Hero Card**: Large, encouraging card showing today's earned total (`₹480`), completed service count (`7`), and whether today is still open for edits.
- **Fast Quick-Log Flow (<5 seconds)**:
  1. Tap a large visual service tile from **Pinned Favorites / Recent** or instant search/category filter — each tile displays both service name, customer price, and *"You earn ₹80"* right up front so there are zero surprises.
  2. Confirm in a clean bottom sheet: large `- 1 +` quantity stepper, optional quick note (e.g., short presets or free text), live calculated payout (*"Total you earn: ₹80"*), and one big thumb-friendly **"Save Entry"** button (locked while submitting to prevent double taps).
  3. Instant confirmation toast with quick **"Edit"** link if tapped by mistake (while day is open).
- **Simple History**: Clean date filter pills (`Today`, `Yesterday`, `This Week`, custom range) showing daily summaries and itemized entries. Zero visibility into other employees or admin totals.

### Admin Live Traffic Editor (One-Handed Rush-Hour Design)
- **Prominent Open / Closed Toggle**: Large, unmistakable switch with confirmation dialog before closing so nobody closes the shop online by accident.
- **Tactile Crowd Level Cards**: 4 big icon + label buttons (`Quiet`, `Moderate`, `Busy`, `Full`) showing plain meanings (*"Walk right in"*, *"Short wait"*, *"Almost full"*, *"Waitlist"*).
- **Quick Wait Controls**: Big `- / +` stepper for **People Waiting** + 1-tap wait time chips (`No wait`, `5–10 min`, `15–20 min`, `30+ min`, or custom min–max).
- **Staff Status Chips**: Clean list of staff/chairs with 1-tap `Free`, `Busy`, `Break`, `Off` pills.
- **Instant Customer Preview & QR Poster**: Toggleable or side-by-side live preview using the exact same read-only customer card component, plus 1-tap **"Copy Link"**, **"Share on WhatsApp"**, and **"Download Printable QR Poster"** (PDF/PNG card ready to tape to the salon door/mirror).
- **Conflict Safety**: Optimistic `version` check; if another admin updated simultaneously (HTTP 409), show friendly banner to refresh and review before re-saving.

### Public Customer Portal (`/b/{slug}` — 3-Second Comprehension)
- **Zero Login, Instant Clarity**: Branded salon header, optional cover photo, unmistakable **OPEN NOW** / **CLOSED** badge, and a clean inline CSS/SVG traffic gauge (no heavy chart bundle).
- **Plain-English Takeaway**: Pair the visual gauge and icon with an immediate human sentence, e.g. *"Quiet right now — great time to walk in!"* or *"Busy — 3 people waiting (est. 15–20 min)"*.
- **Anonymous Chair/Staff Dots**: Visual free/busy dots + clear text (*"3 Stylists Free • 2 Busy"*) — completely anonymous.
- **Honest Freshness & Offline Banner**: Shows *"Updated 3 mins ago"* with a gentle live indicator only while WebSocket is active. If disconnected or older than the stale threshold (default 30 mins), hide the green live dot and show a calm amber banner (*"Last checked 42 mins ago — status may have changed"*). Never fake live data.
- **One-Tap Sharing**: Native Web Share button with copy-link fallback and optional subtle *"Add to Home Screen"* banner. No login walls, booking nags, or marketing popups.

## 10. Deployment and cost
Provider reference: https://webyne.com/vps-server-india (checked 2026-12-12; page advertised VPS1 Speed VPS, 4 vCPU, 8 GB RAM, 200 GB SSD, 200 Mbps, ₹499/month plus ₹150 monthly-plan setup fee, or ₹499/month on annual term). First-month base ₹649, annual base ₹5,988; taxes/domain/backup costs may be additional. Confirm checkout, Linux/root access, public IPv4, renewal, backups, inbound 443 and WebSocket support. Do not assume advertised capacity is guaranteed performance. No purchase performed.

Start one Ubuntu 24.04 LTS VPS; compose services: `nginx`, `web` (Nuxt 4 Node SSR), `api` (Node.js Fastify), `mysql` (MySQL 8.0+ / 8.4 LTS); optional one-shot migrations and backup job. Expose only Nginx ports 80/443 and restricted SSH. Internal DB/network only; no host port 3306. TLS via Let's Encrypt with automatic renewal. SSH keys, disable password/root SSH after verifying nonroot access, firewall, unattended security updates. Secrets outside Git and images, restricted `.env` file; `.env.example` placeholders. Nonroot containers where possible, persistent DB volume, resource limits, healthchecks, restart policy, log rotation. Nginx `/ws/` must proxy HTTP/1.1 `Upgrade` and `Connection` headers correctly, preserve `Host`/`X-Forwarded-Proto`, set `proxy_read_timeout` above the WebSocket ping/heartbeat interval, and disable proxy buffering. Test `wss://` via real public domain. Trust forwarded headers only from known proxy. One API instance initially; add Redis pub/sub only when multi-instance scaling is proven.

CI: `pnpm lint`, `pnpm typecheck`, `pnpm build`, Vitest unit & real-MySQL integration tests, Playwright E2E tests, build immutable container images tagged with commit SHA; manual production approval. Back up before migrations; apply controlled Drizzle migrations once, verify `/health`, deploy app; documented rollback to compatible release (database restore only with explicit approval/data loss assessment). Daily `mysqldump --single-transaction --routines --triggers` compressed and encrypted offsite; suggested 7 daily + 4 weekly retention, monitor failures and test restore monthly. Provider snapshots are additional, not sole backup. Initial RPO target 24h, RTO target 4h, validated in restore drill. Monitor disk, CPU, RAM, HTTP errors, API latency, WebSocket connections/reconnects, outbox age, backup status and cert expiry. Never log earnings or credentials in public logs. No offline financial writes in MVP; show friendly error/retry using the same idempotency key. Do not cache API earnings or live status in the service worker.

Official references:
- https://nuxt.com/deploy
- https://fastify.dev/docs/latest/
- https://orm.drizzle.team/docs/get-started/mysql-new
- https://nginx.org/en/docs/http/websocket.html

## 11. Implementation phases and agent checklist
Do not start all phases simultaneously. Each phase ends with working tests, documented decisions and a reviewable diff. Estimates below are planning assumptions for one experienced developer, not commitments.

### Phase 0 — Foundation (2–3 developer days)
- [x] Inspect existing repo (if any), document baseline, avoid overwriting existing code. Maintain `AGENTS.md`, `docs/progress.md`, `docs/decisions.md`, and `docs/ui-design.md`.
- [x] Confirm package versions, scaffold pnpm workspace (`apps/web` Nuxt 4, `apps/api` Node.js Fastify, `packages/shared`), MySQL 8+ Docker Compose dev environment, lint/format/typecheck/CI and `/health` endpoints.
- [x] Build design tokens, responsive layouts, friendly empty/loading/error states and reusable Nuxt UI components; mock-only demo screens explicitly labeled. Seed development tenant with fictional data, never production default passwords.
- [x] Acceptance: clean checkout starts locally with documented commands; build & checks pass; no secrets committed (run `pnpm db:migrate && pnpm db:seed` after starting Docker Desktop / MySQL 8.4).

### Phase 1 — Business, identity and configuration (3–5 days)
- [x] Business/location provisioning CLI, Argon2id auth, DB-backed sessions, CSRF protection, tenant memberships, role policies, staff invitation/reset links, account disable + instant session revocation.
- [x] Services, employee management, easy rate matrix UI/API, onboarding checklist; constraints, migrations and audit.
- [x] Acceptance: two independent demo tenants; neither can access the other's records even by guessed IDs; public routes never expose private data.

### Phase 2 — Daily entries and earnings (4–6 days)
- [x] Implement server-side calculation and rate snapshots, idempotency, list/create/correct/void, daily closures with row locks.
- [x] Admin daily reports/charts, employee quick-log UX and history.
- [x] Acceptance: example totals in Section 6 pass; prior earnings unaffected by rate changes; retries do not duplicate entries; corrections and closures audited; concurrent changes return HTTP 409.

### Phase 3 — Reusable traffic engine (3–5 days)
- [x] Generic resources, traffic settings, snapshot/version, transactional `traffic_events` outbox, admin 1-tap controls, safe public endpoint.
- [x] WebSocket `/ws/traffic` location rooms, subscribe/reconnect/version handling, disconnect and stale states.
- [x] Acceptance: two browsers receive updates without reload or polling; location A does not receive location B updates; reconnect restores latest snapshot; disabling public access stops delivery; generic non-salon demo (e.g. car wash bays) works without salon module changes.

### Phase 4 — Public UX and PWA (2–4 days)
- [x] Public branded page `/b/{slug}`, accessible gauge + plain-English status, responsive layouts, printable QR poster & Web Share, installable PWA manifest/icons; static-only service worker caching.
- [x] Verify all portal flows at `360px`–`1440px`, slow network, keyboard and screen reader basics.
- [x] Acceptance: no customer login, readable within 3 seconds, no false live status or private data; offline state clearly marked; no clipping at 360px.

### Phase 5 — Production hardening and pilot (3–5 days)
- [x] Security review, load tests (`tests/load/ws-load.ts`: 200 concurrent sockets), production containers, Nginx TLS/WebSocket (`wss://`) config, encrypted backup/restore scripts, and operator manual (`docs/deployment.md`).
- [ ] Execute live VPS staging/production deployment, monthly restore drill on VPS, and pilot one salon (owner verifies rates, daily totals, traffic usability, and staff quick-log speed) before onboarding additional tenants.
- [ ] Acceptance: live VPS restore drill & `wss://` verified, error monitoring active on VPS, and pilot owner approval before broader rollout.

## 12. Test matrix and performance targets
- Unit: fixed/percent paise rounding, quantities, missing/zero rates, midnight India time (`Asia/Kolkata`), disabled services, closed-day rules, crowd/availability and stale state logic.
- Integration: tenant isolation across every route; authorization, CSRF, cookie flags, session revocation on disable, idempotency, parallel entry/rate updates, closure races, rate validity overlaps, audit rollback, transaction rollback, public slug disable and outbox retry. Test against **real MySQL 8+ (InnoDB)** rather than mocked/in-memory DB for constraint and lock verification.
- E2E: admin configures staff/service/rate; employee logs service in 2–3 taps and sees earnings; admin sees total; admin changes crowd and availability; customer page receives WebSocket update; refresh/reconnect after server restart; two tenants; mobile 360px layout; keyboard; errors and empty state.
- Pilot load target (not guarantee): 10 businesses × 10 concurrent staff and 200 simultaneous public sockets total; test 500 sockets separately as headroom. Target p95 API <300ms for normal CRUD/report date ranges and status propagation <2s on stable network; public LCP <2.5s on representative mobile network. Record hardware/test dataset, CPU/RAM, p95/p99 and errors. Adjust targets if measured constraints require. Bound page sizes, report dates, connection rates and queue sizes. Retain traffic event history only as needed (suggest 30 days after delivery); do not erase financial audit under traffic cleanup.

## 13. Product decisions to confirm before production
1. Does employee pay mean fixed amount per completed service, percentage commission, or both? Default fixed with optional percentage architecture.
2. Does service selling price vary by employee? Default common service price plus employee-specific pay; if owner requires both employee-specific selling price and pay, add effective-dated price override and snapshot it before Phase 2.
3. Who may correct employee entries, and when does a day close? Default own open-day edit and admin-only closed-day corrections with reason.
4. Does admin enter customer count/physical crowd or just a level? Default manual level plus optional waiting count; resource utilization distinct.
5. Is public staff availability count-only? Default yes, no staff names.
6. Business name/branding, public location slug, domain, timezone, currency and hosting checkout to confirm. Default India, INR, `Asia/Kolkata`, SalonLive placeholder.
7. MVP assumes one location UI, no booking/payment/customer account and manual traffic updates. Confirm before expanding scope. Do not block foundation work on these defaults; record changes in `docs/decisions.md`.

## 14. Instructions for Agents
Read `plans.md`, `AGENTS.md`, and `docs/progress.md` before writing code. Follow phase gates strictly: start Phase 0 implementation only after owner authorizes scaffolding/coding. Do not silently change scope or upgrade unrelated dependencies. Keep changes small, production-safe, modular, and fully typed across `packages/shared`, `apps/api`, and `apps/web`. Use real backend data once endpoints exist; demo data only in explicitly named dev seeds. Never trust frontend calculations or permissions. Do not deploy, purchase infrastructure, execute destructive migrations, or use production credentials without explicit approval. Run tests after each phase and record exact commands/results, files changed, migration implications, known limitations, and remaining checklist items in `docs/progress.md`. Stop at each phase boundary for review. Prioritize accurate earnings and live status, tenant security, fast mobile-first UX, and low operating costs over new features.
