# SalonLive — Salon Management & Live Traffic Platform

A fast, mobile-first, multi-tenant SaaS platform built for salons and service businesses:
- **Business Management Portal (Admin & Staff)**: Track daily completed services in 2–3 taps, compute accurate staff earnings from fixed or percentage rates with immutable historical snapshots, manage daily closures, and review clean daily reports.
- **Live Traffic Portal (Public Link & QR)**: Give walk-in customers an instant, zero-login answer to *"How busy is the salon right now?"* powered by real-time WebSockets—without exposing any private business data or staff names.

> **Status**: **Phases 0–4 + Phase 5 Code/Infra Hardening Complete**. Ready for VPS staging deployment & pilot salon verification (see [docs/deployment.md](./docs/deployment.md)).

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Nuxt 4, Vue 3, TypeScript, Pinia, Nuxt UI v4, Tailwind CSS 4, Lucide Icons, PWA |
| Backend | Node.js (22/24 LTS), TypeScript, Fastify 5 (modular monolith), Zod |
| Realtime | Native WebSockets (`ws` / `@fastify/websocket`) |
| Database | MySQL 8.0+ / 8.4 LTS (InnoDB), Drizzle ORM + `mysql2` (`drizzle-kit`) |
| Auth | Argon2id (`@node-rs/argon2`), DB-backed `HttpOnly` cookies, CSRF protection |
| Shared | `pnpm` workspace (`packages/shared`) |
| Testing | Vitest (unit + real-MySQL integration), Playwright (E2E) |
| Deployment | Docker Compose, Nginx, Let's Encrypt TLS on Ubuntu 24.04 LTS |

---

## Quick Start (Local Development)

1. **Copy environment template**:
   ```bash
   cp .env.example .env
   ```
2. **Install dependencies**:
   ```bash
   pnpm install
   ```
3. **Start MySQL 8.4 (Docker Compose)**:
   ```bash
   docker compose -f deploy/compose/docker-compose.dev.yml up -d
   ```
4. **Apply Drizzle MySQL migrations & optional dev demo seed**:
   ```bash
   pnpm db:migrate
   pnpm db:seed
   ```
5. **Run API & Web dev servers**:
   ```bash
   pnpm dev
   ```
   - Web app (Phase 0 previews): `http://localhost:3000`
   - API health endpoint: `http://localhost:3001/api/v1/health`

### Verification Commands
```bash
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm build
```

---

## Project Documentation

- [plans.md](./plans.md) — Complete MVP scope, architecture, data model, earnings rules, API outline, deployment plan, and phased roadmap.
- [AGENTS.md](./AGENTS.md) — Engineering standards, security invariants, module boundaries, and AI agent rules.
- [docs/decisions.md](./docs/decisions.md) — Architecture Decision Records (ADRs).
- [docs/data-model.md](./docs/data-model.md) — MySQL 8+ InnoDB schema overview and locking rules.
- [docs/api.md](./docs/api.md) — REST & WebSocket API specification.
- [docs/ui-design.md](./docs/ui-design.md) — User-friendly UI/UX specification, visual tokens, mobile flows, and copywriting rules.
- [docs/test-plan.md](./docs/test-plan.md) — Unit, real-MySQL integration, and Playwright E2E test plan.
- [docs/deployment.md](./docs/deployment.md) — Production deployment architecture, backups, and pilot go-live checklist.
- [docs/server-setup-radhameera.md](./docs/server-setup-radhameera.md) — Step-by-step VPS (`103.173.99.179`) & domain (`radhameera.com`) publish guide.
- [docs/progress.md](./docs/progress.md) — Phase-by-phase implementation tracker and verification log.
