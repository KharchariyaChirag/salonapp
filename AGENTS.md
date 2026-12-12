# AGENTS.md — Engineering & AI Agent Guidelines

This repository implements **SalonLive** (placeholder name), a mobile-first multi-tenant Salon Management & Live Traffic SaaS platform. Every agent and developer working in this repository MUST read `plans.md` and `docs/progress.md` before modifying code.

---

## 1. Tech Stack & Monorepo Boundaries

- **Package Manager**: `pnpm` workspaces
- **Frontend (`apps/web`)**: Nuxt 4, Vue 3, TypeScript, Pinia, Nuxt UI (v3/v4), Tailwind CSS 4, Lucide icons, `@vite-pwa/nuxt`, Apache ECharts (lazy-loaded on admin reports only).
- **Backend (`apps/api`)**: Node.js (22/24 LTS), TypeScript, Fastify (modular monolith), Zod, `@node-rs/argon2`, native WebSockets (`ws` / `@fastify/websocket`).
- **Database**: MySQL 8.0+ / 8.4 LTS (InnoDB), Drizzle ORM + `mysql2` (`drizzle-kit` migrations).
- **Shared Contracts (`packages/shared`)**: Zod request/response schemas, TypeScript DTOs, integer paise math/rounding helpers, INR formatting, and status enums.
- **Testing**: Vitest (unit + real-MySQL integration tests), Playwright (E2E across mobile `360px` and desktop `1440px`).

### Module Dependency Rules (`apps/api/src/modules/*`)
1. `businesses` — tenant businesses, locations, public slug lifecycle.
2. `identity` — users, Argon2id credentials, DB-backed sessions, invitations/resets, memberships.
3. `salon-management` — services, employee profiles, employee-service compensation rates.
4. `earnings` — service entries, idempotency, rate/price snapshotting, daily closures, daily reports.
5. `traffic` — generic live traffic engine (`traffic_resources`, `traffic_settings`, `traffic_state`, `traffic_events` outbox).

**Strict decoupling rule**: `traffic` MUST NEVER import from `salon-management` or `earnings`, and must never expose employee names, salaries, or financial records. `traffic` interacts only with `business_id`, `location_id`, and generic resource labels/counts.

---

## 2. Non-Negotiable Security & Financial Invariants

1. **Server-Side Authority**: Never trust client-supplied `business_id`, `employee_id`, `role`, prices, or calculated earnings. Resolve active tenant and role exclusively from the server-side DB session.
2. **Tenant Isolation**: Every tenant-owned query, mutation, report, and WebSocket check MUST scope by `business_id` from the session. Cross-tenant access attempts must return `403` or `404` without leaking record existence.
3. **Money & Rounding**: Store and calculate money in **integer paise** (`BIGINT` / `INT` in MySQL — never floating-point JS `number` arithmetic on rupees). Use documented **half-away-from-zero** rounding to whole paise for percentage rates. Keep all MySQL `DATETIME(3)` timestamps strictly in UTC.
4. **Immutable Financial Snapshots**: Every `service_entries` row snapshots `unit_price_snapshot`, `rate_mode_snapshot`, `rate_value_snapshot`, `unit_earning_snapshot`, `total_revenue`, and `total_earning` at save time. Future rate/price edits must never alter past entries.
5. **Audit & Soft-State Only**: Never hard-delete employees, services, or financial entries with history. All edits, voids, and closed-day overrides must write an `audit_events` row inside the same DB transaction.
6. **Concurrency & Idempotency**:
   - Service entry creation requires an `idempotency_key` unique per `(business_id, actor_id, operation)` — retries return the same result; different payloads with the same key return `409`.
   - Day closures and closed-day corrections use `SELECT ... FOR UPDATE` row locking to prevent race conditions.
   - Traffic updates and entry edits enforce optimistic `version` checks (returning HTTP `409` on mismatch).
7. **Session & Auth Hygiene**:
   - Use `HttpOnly`, `SameSite=Lax`, `Secure` (in production) cookies; zero tokens in `localStorage`.
   - Enforce CSRF validation on cookie-authenticated state-changing requests.
   - Deactivating a user/membership immediately revokes all active DB sessions for that user/tenant.
   - Never log credentials, session tokens, or private earnings in public/info logs.
8. **Public Traffic Privacy & Honesty**:
   - `/api/v1/public/locations/:slug/*` and `/ws/traffic` must ONLY return safe `PublicTrafficDto` fields.
   - Never fabricate live status or show a green "Live" dot when WebSocket is disconnected or data exceeds `stale_after_minutes`.
   - Service worker (`@vite-pwa/nuxt`) caches static shell assets ONLY — never cache `/api/*` financial or live traffic responses.

---

## 3. User-Friendly UI/UX Standards

Read `docs/ui-design.md` before building any screen. Every feature must prioritize clarity and speed for non-technical users on budget Android phones:

- **Mobile-First & Zero Overflow**: Test every view at `360px` width; zero horizontal scrolling; primary buttons/chips `>= 44×44px` (`48px` preferred for quick actions).
- **Plain Everyday Language**: Avoid accounting/engineering jargon in the UI (e.g., use *"Today's Earnings"*, *"Service Value"*, *"Free / Busy"* instead of *"Accrued Liability"*, *"Resource Utilization"*).
- **Employee 2–3 Tap Quick Log**: Show service price AND employee payout right on each service tile; support pinned favorites, `- 1 +` stepper, double-submit lock, and instant undo/edit toast.
- **Admin 1-Tap Rush-Hour Controls**: Put current Open/Closed + Crowd Level on the admin home screen; support 1-tap crowd cards, staff status chips, live customer preview, and downloadable printable QR poster.
- **3-Second Customer Comprehension**: `/b/{slug}` pairs color + icon + plain-English takeaway (*"Quiet — Walk right in"*), anonymous chair/staff dots, optional wait range, and honest freshness timestamps.
- **Resilient States**: Every screen must implement clean loading skeletons, helpful empty states with 1-click next actions, inline form validation, and clear offline/error recovery.

---

## 4. Workflow & Phase Discipline

1. **Follow Phase Gates**: Work through Phases 0 -> 5 in `plans.md` sequentially. Do not implement future-phase features or items in "Not in MVP" without explicit owner approval.
2. **Design Before Code**: Document API changes in `docs/api.md`, schema changes in `docs/data-model.md`, and architectural tradeoffs in `docs/decisions.md`.
3. **Test Requirements**:
   - Run `pnpm lint`, `pnpm typecheck`, and relevant Vitest/Playwright tests after changes.
   - Integration tests touching DB constraints, locks, or tenant isolation MUST run against **real MySQL 8+ (InnoDB)** (not mocks or SQLite).
4. **Update Progress**: At the end of each phase (or meaningful milestone), update `docs/progress.md` with exact commands run, test outcomes, files changed, migration notes, and remaining checklist items, then pause for owner review.
