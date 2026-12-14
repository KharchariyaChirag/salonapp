# SalonLive — Salon Management & Live Traffic Platform

A fast, mobile-first, multi-tenant SaaS platform built for salons and service businesses:
- **Business Management Portal (Admin & Staff)**: Track daily completed services in 2–3 taps, compute accurate staff earnings from fixed or percentage rates with immutable historical snapshots, manage daily closures, and review clean daily reports.
- **Live Traffic Portal (Public Link & QR)**: Give walk-in customers an instant, zero-login answer to *"How busy is the salon right now?"* powered by real-time WebSockets—without exposing any private business data or staff names.

> **Status**: **Phases 0–4 + Phase 5 Hardening & Live VPS Deploy (`https://radhameera.com`) Complete**. See [docs/redeploy-guide.md](./docs/redeploy-guide.md) for pushing updates and [docs/deployment.md](./docs/deployment.md) for pilot verification.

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
- [shop-plan.md](./shop-plan.md) — Local product marketplace & shop-pickup plan for `shop.radhameera.com`.
- [AGENTS.md](./AGENTS.md) — Engineering standards, security invariants, module boundaries, and AI agent rules.
- [docs/decisions.md](./docs/decisions.md) — Architecture Decision Records (ADRs).
- [docs/data-model.md](./docs/data-model.md) — MySQL 8+ InnoDB schema overview and locking rules.
- [docs/api.md](./docs/api.md) — REST & WebSocket API specification.
- [docs/ui-design.md](./docs/ui-design.md) — User-friendly UI/UX specification, visual tokens, mobile flows, and copywriting rules.
- [docs/test-plan.md](./docs/test-plan.md) — Unit, real-MySQL integration, and Playwright E2E test plan.
- [docs/deployment.md](./docs/deployment.md) — Production deployment architecture, backups, and pilot go-live checklist.
- [docs/server-setup-radhameera.md](./docs/server-setup-radhameera.md) — Step-by-step initial VPS (`103.173.99.179`) & domain (`radhameera.com`) setup guide.
- [docs/redeploy-guide.md](./docs/redeploy-guide.md) — Quick checklist to deploy future updates after committing to Git.
- [docs/progress.md](./docs/progress.md) — Phase-by-phase implementation tracker and verification log.

---

## Server File Access (FileZilla / SFTP)

Do **not** install plain FTP (`vsftpd` / port `21`). Use **SFTP** over SSH (port `22`), which is encrypted and already allowed by `ufw`. Never commit passwords or SSH private keys to Git.

### Connect with FileZilla (Full Server Access or App Folder)
1. Open **FileZilla → File → Site Manager → New Site**:
   - **Protocol**: `SFTP - SSH File Transfer Protocol`
   - **Host**: `103.173.99.179`
   - **Port**: `22`
   - **Logon Type**: `Key file` *(recommended)* or `Normal`
   - **User**: `root` *(full server access)* or `deploy` *(app folder `/opt/salonlive`)*
   - **Password / Key file**: your server credential (stored locally in FileZilla only)

### Quick Server Check (If SFTP Connection Fails)
```bash
grep -E "^(PermitRootLogin|PasswordAuthentication|Subsystem)" /etc/ssh/sshd_config
```
Ensure `Subsystem sftp /usr/lib/openssh/sftp-server` (or `internal-sftp`) is enabled; after any edit run `sshd -t && systemctl restart ssh`.

### Safety Rules
- Never modify Docker MySQL data files inside `/var/lib/docker/volumes/` directly while containers are running.
- Use [docs/redeploy-guide.md](./docs/redeploy-guide.md) (`git pull` + `docker compose ... up -d --build api web`) for code updates rather than overwriting `/opt/salonlive` manually via FileZilla.
