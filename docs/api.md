# REST & WebSocket API Specification — SalonLive

Base REST prefix: `/api/v1`  
Error format: `application/problem+json` (RFC 9457)  
WebSocket endpoint: `/ws/traffic`  
Auth: DB-backed `HttpOnly`, `SameSite=Lax` cookie (`salonlive_sid`) + `X-CSRF-Token` header on authenticated `POST`, `PUT`, `PATCH`, `DELETE` requests.

---

## Health (Phase 0)

### `GET /api/v1/health`
Verifies Fastify process and MySQL (`SELECT 1`). Returns `200` (`status: "ok"`) or `503` (`status: "degraded"`).

---

## Phase 1: Identity & Provisioning

### `POST /api/v1/auth/login`
Rate-limited (`10/min` per IP). Locks account for 15 minutes after 5 consecutive failed attempts.
- **Request**: `{ "identifier": "owner@emerald-demo.local", "password": "..." }`
- **Response `200`**:
```json
{
  "user": { "id": "...", "identifier": "owner@emerald-demo.local", "displayName": "Meera" },
  "membership": {
    "businessId": "...",
    "businessName": "Emerald Studio",
    "role": "OWNER_ADMIN",
    "locationId": "...",
    "locationName": "Navrangpura Main",
    "locationSlug": "emerald-demo"
  },
  "employeeId": null,
  "csrfToken": "<session-bound-csrf-token>"
}
```
- **Errors**: `401` (`application/problem+json`) for invalid credentials, locked, or inactive accounts (no enumeration).

### `POST /api/v1/auth/logout`
Authenticated + `X-CSRF-Token`. Revokes current session in `sessions` and clears cookie. Returns `204`.

### `GET /api/v1/auth/me`
Authenticated. Returns current `user`, `membership`, `employeeId`, and `csrfToken`. Returns `401` if missing, expired, revoked, or member/business deactivated.

### `POST /api/v1/auth/invitations/accept`
Rate-limited. Redeems a one-time `INVITE` or `PASSWORD_RESET` token.
- **Request**: `{ "token": "<raw-token>", "newPassword": "<min 8 chars>" }`
- **Response `200`**: `{ "accepted": true, "identifier": "..." }`
- **Errors**: `400` invalid/expired/used token or weak password.

---

## Phase 1: Business, Employees, Services & Rates

### `GET /api/v1/business`
Authenticated (`OWNER_ADMIN` or `EMPLOYEE`). Returns active business, primary location, and setup checklist counts (`servicesCount`, `employeesCount`, `missingRatePairsCount` for admins).

### `PATCH /api/v1/business`
`OWNER_ADMIN` + CSRF. Updates `{ name?, locationName?, publicEnabled? }`. Audited in `audit_events`.

### `GET /api/v1/employees` & `POST /api/v1/employees`
`OWNER_ADMIN` (+ CSRF on `POST`).
- `GET`: Supports `?page=1&limit=25&search=&active=true|false`. Never returns `passwordHash`.
- `POST`: `{ "displayName": "Aarav", "identifier": "aarav@salon.in" }` — creates inactive-password user, `EMPLOYEE` membership, `employees` row, and 48-hour one-time `INVITE` token (`inviteUrl`). Audited.

### `PATCH /api/v1/employees/:id`
`OWNER_ADMIN` + CSRF. Updates `{ displayName?, active? }`. Setting `active: false` also deactivates membership and immediately revokes all active DB `sessions` for that user in the same transaction. Audited.

### `POST /api/v1/employees/:id/reset-link`
`OWNER_ADMIN` + CSRF. Generates a 24-hour one-time `PASSWORD_RESET` link for an active employee. Audited.

### `GET /api/v1/services` & `POST /api/v1/services`
`OWNER_ADMIN` (+ CSRF on `POST`).
- `GET`: Supports `?page=1&limit=25&search=&category=&active=true|false`.
- `POST`: `{ "name": "Haircut", "category": "Hair", "defaultPricePaise": 20000 }`. Audited.

### `PATCH /api/v1/services/:id`
`OWNER_ADMIN` + CSRF. Requires `version` for optimistic concurrency (`409` on mismatch). Updates `name`, `category`, `defaultPricePaise`, or `active`. Audited.

### `GET /api/v1/employees/:id/rates` & `PUT /api/v1/employees/:id/rates`
`OWNER_ADMIN` (+ CSRF on `PUT`).
- `GET`: Lists all active business services paired with the employee's current active rate (`[effectiveFrom, effectiveTo)`).
- `PUT`: `{ "items": [{ "serviceId": "...", "mode": "FIXED" | "PERCENT", "value": 8000, "confirmAbovePrice": false }] }`
  - `FIXED`: `value` in integer paise (`>= 0`). Rejects `value > defaultPricePaise` unless `confirmAbovePrice: true`.
  - `PERCENT`: `value` in integer basis points (`0..10000`, e.g., `4000` = `40.00%`).
  - Uses `SELECT ... FOR UPDATE` inside a MySQL transaction to close previous open-ended rate windows (`effectiveTo = now`) without overlaps and insert the new rate + `audit_events`.

---

## Phase 2: Daily Entries, Earnings & Closures

### `GET /api/v1/staff/my-services`
Authenticated (`EMPLOYEE` sees own eligible services; `OWNER_ADMIN` may pass `?employeeId=...`).
Returns active services paired with the effective rate at `now` and precomputed `unitEarningPaise` so the mobile grid shows *"Price ₹200 • You earn ₹80"* directly on each tile. Services without a rate return `rate: null, eligible: false`.

### `GET /api/v1/entries`
Authenticated (`OWNER_ADMIN` or `EMPLOYEE`).
- Query: `?date=YYYY-MM-DD` (or `?fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD`, max 90 days), optional `employeeId` (admin only; ignored/locked to self for employees), `status=ACTIVE|VOIDED|ALL` (default `ACTIVE`), `page`, `limit` (max 100).
- Returns `{ items: ServiceEntryDto[], page, limit, total, isDayClosed: boolean | null }`.

### `POST /api/v1/entries`
Authenticated + `X-CSRF-Token`.
- **Request**: `{ serviceId, quantity (1..1000), idempotencyKey (8..128), completedAtUtc? (defaults to now; no future dates >60s), note?, employeeId? (admin only), unitPriceOverridePaise? (admin only, requires reason), reason? }`.
- **Server Rules**:
  1. Locks parent `locations` row (`SELECT ... FOR UPDATE`) to coordinate with `POST /days/:date/close`.
  2. Derives `businessDate` in `businesses.timezone` (`Asia/Kolkata`).
  3. Checks idempotency `(businessId, createdBy, idempotencyKey)`: identical payload returns existing entry (`200`); different payload returns `409`.
  4. Checks `business_day_closures` for `(locationId, businessDate)`: closed days block `EMPLOYEE` (`409`); `OWNER_ADMIN` requires explicit `reason`.
  5. Resolves active rate `[effectiveFrom, effectiveTo)` at `completedAtUtc` (missing rate returns `400`). Computes integer paise snapshots + `audit_events` atomically.

### `PATCH /api/v1/entries/:id`
Authenticated + `X-CSRF-Token`. Requires optimistic `version`.
- `EMPLOYEE`: may only edit their own `ACTIVE` entries on an open day (`quantity`, `note`, `serviceId`, `completedAtUtc` within open window).
- `OWNER_ADMIN`: may edit any tenant `ACTIVE` entry; closed-day corrections require `reason`. Re-resolves price/rate snapshots if `serviceId`, `employeeId`, or `completedAtUtc` changed. Writes `audit_events` with before/after snapshots.

### `POST /api/v1/entries/:id/void`
`OWNER_ADMIN` + `X-CSRF-Token`. Requires `{ version, reason (min 3 chars) }`.
Locks `locations` + `service_entries` (`FOR UPDATE`), marks `status = 'VOIDED'`, increments `version`, writes `audit_events`. Never deletes financial rows.

### `POST /api/v1/days/:date/close`
`OWNER_ADMIN` + `X-CSRF-Token`. Path `:date` is `YYYY-MM-DD` (cannot close future date).
Locks `locations` (`FOR UPDATE`), verifies day is not already closed (`409` if already closed), inserts `business_day_closures`, and writes `audit_events` with the day's active revenue/earnings summary.

### `GET /api/v1/reports/daily`
Authenticated (`OWNER_ADMIN` or `EMPLOYEE`).
- Query: `?date=YYYY-MM-DD` (defaults to today in `businesses.timezone`) + optional `&days=7` (`1..31`) for daily bar history.
- Sums only `status = 'ACTIVE'` entries.
- `EMPLOYEE` receives strictly their own `totalEarningPaise`, `servicesCount`, `entriesCount`, `isDayClosed`, and own `dailySeries` (never salon revenue or other employees' totals).
- `OWNER_ADMIN` receives salon-wide `totalRevenuePaise`, `totalEarningPaise`, `remainingBeforeExpensesPaise`, `servicesCount`, `entriesCount`, `isDayClosed`, `byEmployee[]`, and `dailySeries[]`.

---

## Phase 3: Reusable Live Traffic & WebSockets

### `GET /api/v1/locations/:id/traffic`
`OWNER_ADMIN`. Returns `{ state, settings, resources, publicPreview: PublicTrafficDto, staffUtilization }` where `staffUtilization` is `busy / (available + busy)` (nullable) for admin internal reference only.

### `PATCH /api/v1/locations/:id/traffic`
`OWNER_ADMIN` + `X-CSRF-Token`. Requires `version` (`409` on conflict).
Updates `{ isOpen?, crowdLevel?, waitingCount?, waitMin?, waitMax?, staleAfterMinutes?, resourceSingular?, resourcePlural? }`.
- When `isOpen` is `false`, `crowdLevel` becomes `'CLOSED'` and public waiting/availability counts are cleared in the public snapshot.
- When reopening (`isOpen` transitions `false -> true`), a non-`CLOSED` `crowdLevel` (`QUIET`, `MODERATE`, `BUSY`, `FULL`) is required.
- Increments `traffic_state.version`, inserts `traffic_events` outbox + `audit_events` atomically, and broadcasts post-commit.

### `POST /api/v1/locations/:id/resources`
`OWNER_ADMIN` + `X-CSRF-Token`. Creates a generic resource (`internalLabel`, `resourceType`, optional `status`). Increments `traffic_state.version`, records `traffic_events` outbox, and broadcasts post-commit.

### `PATCH /api/v1/locations/:id/resources/:resourceId`
`OWNER_ADMIN` + `X-CSRF-Token`. Updates `{ status?, internalLabel?, active? }`. Increments `traffic_state.version`, records `traffic_events` outbox, and broadcasts post-commit.

### `GET /api/v1/public/locations/:slug/traffic`
Anonymous, rate-limited, `Cache-Control: no-store`. Returns `PublicTrafficDto` only (no internal IDs, staff names, or financial data). Returns `404` if location/business is inactive or `publicEnabled` is `false`.

### `GET /api/v1/public/locations/:slug/branding`
Anonymous, rate-limited. Returns `{ slug, displayName, resourceSingular, resourcePlural }` (`404` if disabled/inactive).

### `WS /ws/traffic`
Public WebSocket subscription endpoint (4 KB max frame, origin check in production, 1 active location room per socket):
- Client -> Server: `{ "type": "subscribe", "slug": "..." }` or `{ "type": "ping" }`
- Server -> Client: `{ "type": "subscribed", "data": PublicTrafficDto }`, `{ "type": "traffic_updated", "data": PublicTrafficDto }`, `{ "type": "location_unavailable", "slug": "..." }`, `{ "type": "pong", "timestampUtc": "..." }`
