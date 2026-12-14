# Architecture Decision Records (ADRs)

This file tracks key technology, architecture, and product design decisions for SalonLive.

---

## ADR-001: Backend Runtime — Node.js (TypeScript + Fastify) over PHP / ASP.NET Core
- **Date**: 2026-12-12
- **Status**: Accepted
- **Context**: The frontend uses Nuxt 4 + Vue 3 + TypeScript. The backend needs REST endpoints, strong MySQL transaction/lock control for earnings & day closures, and persistent WebSockets for live traffic updates on a single budget VPS (~₹499/mo). The owner requested choosing between PHP and Node.js.
- **Decision**: Use **Node.js (22/24 LTS) with TypeScript and Fastify** as a modular monolith (`apps/api`).
- **Rationale**:
  1. **Native persistent WebSockets**: Fastify + `ws` (`@fastify/websocket`) runs long-lived WebSocket rooms in the same process as the REST API, avoiding separate daemons required by traditional PHP-FPM (such as Laravel Reverb or Swoole).
  2. **End-to-end TypeScript sharing**: Zod validation schemas, DTO interfaces, integer paise rounding rules, and INR formatting live once in `packages/shared` and are consumed directly by both `apps/api` and `apps/web`.
  3. **Low operational overhead**: Single Node.js toolchain (`pnpm`, `Vitest`, `ESLint`) and low memory footprint on Ubuntu 24.04 Docker Compose.
- **Consequences**: Requires disciplined modular boundaries inside `apps/api/src/modules/*` and strict integer-paise math to prevent JavaScript floating-point bugs.

---

## ADR-002: Database & ORM — MySQL 8+ (InnoDB) with Drizzle ORM (`mysql2`)
- **Date**: 2026-12-12
- **Status**: Accepted (Switched from PostgreSQL per owner preference)
- **Context**: Financial entries, rate validity windows, and day closures require explicit ACID transactions, `SELECT ... FOR UPDATE` locks, composite tenant-aware foreign keys, and exact money representation. The owner has strong operational experience with MySQL and wants to keep the option to migrate databases in the future if needed.
- **Decision**: Use **MySQL 8.0+ / 8.4 LTS (InnoDB, `utf8mb4_unicode_ci`)** with **Drizzle ORM** (`mysql2` driver and `drizzle-kit` migrations).
- **Rationale & Guardrails**:
  - Owner familiarity reduces operational and backup/restore risk (`mysqldump --single-transaction`).
  - InnoDB supports ACID transactions, composite foreign keys, and `SELECT ... FOR UPDATE` row locks (`for('update')`) for day closures and closed-day edits.
  - Because MySQL lacks Postgres exclusion constraints and `timestamptz`, we will: (1) enforce non-overlapping `employee_service_rates` windows transactionally with row locks, (2) store all timestamps in `DATETIME(3)` strictly as UTC (`timezone: 'Z'`), and (3) keep DB queries isolated inside module repository/service boundaries so switching engines later remains straightforward.
  - Zero native binary query-engine overhead on small VPS containers, and clean Vitest integration testing against real MySQL 8+.

---

## ADR-003: Realtime Transport — Native WebSockets (`/ws/traffic`) Without Redis in MVP
- **Date**: 2026-12-12
- **Status**: Accepted
- **Context**: Public customer pages need sub-2-second live updates without recurring HTTP polling.
- **Decision**: Use native WebSockets via `@fastify/websocket` (`ws`) with in-memory location rooms and a MySQL `traffic_events` outbox table. No Redis in MVP.
- **Rationale**:
  - Minimal client bundle on `/b/{slug}` (native browser `WebSocket` API — zero client realtime library weight).
  - Transactional `traffic_events` outbox guarantees at-least-once broadcast recovery even if a socket send fails after commit.
  - Redis pub/sub can be added cleanly later if horizontal scaling beyond one API container is needed.

---

## ADR-004: Authentication & Session Revocation — DB-Backed Cookies + Argon2id
- **Date**: 2026-12-12
- **Status**: Accepted
- **Context**: When an admin deactivates a staff member, their access must stop immediately. Storing JWTs in `localStorage` creates XSS and revocation gaps.
- **Decision**: Use `@node-rs/argon2` for password hashing, opaque random session tokens stored hashed in MySQL `sessions`, `HttpOnly` `SameSite=Lax` cookies, and CSRF protection on cookie-authenticated mutations.
- **Rationale**: Immediate revocation on employee deactivation (`DELETE FROM sessions WHERE user_id = ...`), zero token exposure to client JS, and clean multi-tenant `active_business_id` context.

---

## ADR-005: Money Representation — Integer Paise
- **Date**: 2026-12-12
- **Status**: Accepted
- **Context**: JavaScript `number` uses IEEE-754 floats, which can introduce rounding drift (`0.1 + 0.2 !== 0.3`).
- **Decision**: Store and compute all monetary values in **integer paise** (`1 INR = 100 paise`, `bigint` or safe `integer` in DB where values fit, `numeric`/integer validation in Zod) using a single shared helper in `packages/shared` implementing **half-away-from-zero** rounding for percentage commissions.
- **Rationale**: Eliminates floating-point inaccuracies across API, DB, and frontend preview calculations.

---

## ADR-006: User-Friendly-First UX Defaults
- **Date**: 2026-12-12
- **Status**: Accepted
- **Context**: Target users are busy salon owners, stylists/barbers on budget mobile phones, and walk-in customers checking status on the go.
- **Decision**:
  - Prioritize 2–3 tap service logging for employees with visible per-service pay on every tile and an Undo/Edit window while the day is open.
  - Surface a 1-tap Open/Closed & Crowd shortcut on the admin home screen plus a printable QR poster export.
  - Use plain, everyday terminology in the UI instead of accounting/engineering jargon, while keeping all strings externalized for future Gujarati/Hindi translation.

---

## ADR-007: Subdomain Shop (`shop.radhameera.com`) + Shared MySQL 8.4 + Local Media Uploads
- **Date**: 2026-12-14
- **Status**: Accepted
- **Context**: Salon owners manage services, staff, and live walk-in traffic on `radhameera.com` and want to sell physical products on `shop.radhameera.com` with Pay-at-Shop pickup reservations, nearby area discovery, and live salon status on a single `3.8 GiB` RAM VPS.
- **Decision**:
  1. Add a decoupled `commerce` module inside `apps/api` sharing the existing `salonlive-mysql-1` MySQL 8.4 database (`locations` area columns, `products`, and upcoming `pickup_orders`). `traffic` and `realtime` remain strictly decoupled from `commerce`.
  2. Store uploaded product photos (`<= 2 MB`, magic-byte verified JPEG/PNG/WebP) on VPS disk (`UPLOAD_DIR/products`) served under `/uploads/products/*` so image hosting adds zero S3/object-storage cost.
  3. Serve the customer product marketplace on `shop.radhameera.com` (`apps/shop` in Phase S3) while showcasing each salon's products directly on `radhameera.com/b/{slug}` and managing inventory from `radhameera.com/admin/products`.
