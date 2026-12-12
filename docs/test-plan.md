# Test Plan — SalonLive

## Test Layers
1. **Unit Tests (Vitest — `packages/shared`, `apps/api/tests/unit`)**:
   - Integer paise math, fixed & percentage half-away-from-zero rounding, Section 6 example totals, INR formatting, `Asia/Kolkata` business local date conversions.
   - Fastify app injection tests (`/api/v1/health`).
2. **Integration Tests (Vitest + Real MySQL 8+ InnoDB — `apps/api/tests/integration`, Phases 1–3)**:
   - Cross-tenant isolation across every route, role authorization, CSRF validation, cookie flags, session revocation on user disable.
   - Idempotency key replay & conflict (`409`), rate validity window overlaps, day-closure `SELECT ... FOR UPDATE` race conditions, optimistic `version` conflicts, traffic outbox retry, and public slug disable.
3. **E2E Tests (Playwright — `tests/e2e`, Phases 2–4)**:
   - Mobile `360px` and desktop `1440px` layout verification (zero horizontal overflow).
   - Admin setup -> Employee 2–3 tap quick log -> Daily totals -> Admin crowd update -> Customer `/b/{slug}` live WebSocket update & reconnect recovery.

## Commands
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test:unit`
- `pnpm --filter @salonlive/api test:integration`
- `pnpm --filter @salonlive/api test:load` (200 concurrent public WebSocket connections + API p95 benchmark)
- `pnpm test:e2e` (Playwright `360px` & `1440px`)
- `pnpm build`
