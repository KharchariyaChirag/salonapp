# Production Deployment & Operator Manual — SalonLive

Target OS: **Ubuntu 24.04 LTS** (single VPS, e.g. 2 vCPU / 3.8 GiB RAM / 50 GB SSD)  
For the exact step-by-step runbook tailored to `radhameera.com` (`103.173.99.179` on Webyne + Namecheap), see [server-setup-radhameera.md](./server-setup-radhameera.md).  
Architecture: **Nginx (80/443 TLS + `/ws/` upgrade)** → **Nuxt 4 SSR (`web:3000`)** & **Fastify API (`api:3001`)** → **MySQL 8.4 LTS (`mysql:3306`, internal Docker network only)**

---

## 1. VPS Hardening Checklist (Before First Deploy)
1. Create a non-root sudo user and verify SSH key login works.
2. Disable password & root SSH in `/etc/ssh/sshd_config`:
   - `PermitRootLogin no`
   - `PasswordAuthentication no`
3. Enable firewall (`ufw`):
   - Allow `22/tcp` (ideally restricted to admin IP), `80/tcp`, `443/tcp`.
   - Never expose port `3306` on the host.
4. Enable `unattended-upgrades` for OS security patches and configure Docker log rotation (already set in `deploy/compose/docker-compose.prod.yml`).

---

## 2. Secrets & Least-Privilege MySQL Users
Store secrets outside Git in a restricted root/operator-owned env file (`chmod 600 /etc/salonlive/prod.env`). Never reuse dev passwords.

### Separate Migration vs. Runtime DB Users
Create a privileged migration user (`salonlive_migrator`) and a least-privilege application runtime user (`salonlive_app`):
```sql
CREATE DATABASE salonlive_prod CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Privileged user for Drizzle migrations only
CREATE USER 'salonlive_migrator'@'%' IDENTIFIED BY '<STRONG_MIGRATOR_PASSWORD>';
GRANT ALL PRIVILEGES ON salonlive_prod.* TO 'salonlive_migrator'@'%';

-- Least-privilege runtime user (DML only, no DDL)
CREATE USER 'salonlive_app'@'%' IDENTIFIED BY '<STRONG_APP_PASSWORD>';
GRANT SELECT, INSERT, UPDATE, DELETE ON salonlive_prod.* TO 'salonlive_app'@'%';

FLUSH PRIVILEGES;
```

---

## 3. TLS, Nginx & First Deployment
1. Replace `YOUR_DOMAIN` in `deploy/nginx/salonlive.conf`.
2. Obtain Let's Encrypt certificates via Certbot (`/etc/letsencrypt/live/YOUR_DOMAIN/...`) and enable the `certbot renew` systemd timer.
3. Start MySQL and run one-shot Drizzle migrations:
   ```bash
   docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml up -d mysql
   docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml --profile migrate run --rm migrate
   ```
4. Build and start `api`, `web`, and `nginx`:
   ```bash
   docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml up -d --build api web nginx
   ```
5. Verify health & `wss://` WebSocket upgrade on the real public domain:
   - `curl -fsS https://YOUR_DOMAIN/api/v1/health` → `{"status":"ok","db":"connected",...}`
   - Open `https://YOUR_DOMAIN/b/<slug>` in two browser tabs and confirm live updates propagate without polling or reload.

---

## 4. Operator Commands (Tenant Provisioning & Maintenance)

### Provision a New Salon Tenant
```bash
docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml exec api \
  node dist/cli/provision.js \
  --business "Salon Name" \
  --location "Main Branch" \
  --slug "salon-slug" \
  --owner-email "owner@salon.in" \
  --owner-name "Owner Name"
```
This outputs a **one-time `inviteUrl`** (valid 48h) so the owner sets their own password without default passwords.

### Traffic Event Retention Cleanup (30 Days)
Deletes only delivered `traffic_events` older than 30 days (never touches `audit_events` or financial entries):
```bash
docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml exec api \
  node dist/cli/cleanup-traffic-events.js --days=30
```

---

## 5. Backups, Restore Drill & Rollback
- **Daily Encrypted Backup**: Schedule `deploy/backup/backup-mysql.sh` via cron (e.g., `02:30 IST`) with offsite sync (`rclone`/`restic`). Retains 7 daily + 4 weekly backups.
- **Monthly Restore Drill**: Run `deploy/backup/restore-drill.sh <latest-backup-file>` monthly to verify backup integrity into a temporary database (`RPO target: 24h`, `RTO target: 4h`).
- **Release Rollback**:
  1. Always run `backup-mysql.sh` immediately before applying new migrations.
  2. Tag immutable release images by Git commit SHA; if an app regression occurs, redeploy the previous compatible image tag. Only restore a database backup after explicit owner approval and data-loss assessment.

---

## 6. Monitoring Targets & Pilot Salon Checklist
Monitor: disk space, CPU/RAM, HTTP 5xx rates, API p95 latency (`< 300ms`), WebSocket connections/reconnects, unpublished `traffic_events` outbox age, daily backup exit status, and TLS cert expiry.

### Pilot Salon Go-Live Checklist
- [ ] Provision pilot salon and share one-time owner invite link
- [ ] Owner adds services, staff, and pay rates (fixed ₹ / % commission verified)
- [ ] Staff test 2–3 tap quick log on budget Android mobile (`360px`)
- [ ] Owner verifies daily totals, day close, and audited correction flow
- [ ] Owner prints QR poster from `/admin/traffic` and confirms live customer updates on `/b/{slug}` over mobile data (`wss://`)
- [ ] Backup & restore drill verified before onboarding additional tenants
