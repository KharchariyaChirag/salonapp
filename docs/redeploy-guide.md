# Redeploy Guide — Updating `radhameera.com` After a Git Commit

Use this checklist every time you make code or config changes locally and want to publish them to your live server (`103.173.99.179` / `https://radhameera.com`).

---

## 1. Local PC (Windows PowerShell) — Test, Commit & Push

Run inside `c:\chirag\projects\salonapp`:

```powershell
# 1. Verify code quality & builds before pushing
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm build

# 2. Check changed files (never stage .env or secrets)
git status

# 3. Commit & push to GitHub
git add .
git commit -m "feat: describe your update"
git push
```

---

## 2. Live Server (`103.173.99.179`) — Backup, Pull & Deploy

SSH into your VPS (`ssh root@103.173.99.179` or `ssh deploy@103.173.99.179`), then run:

### A. Take a quick database backup before deploying
```bash
cd /opt/salonlive
set -a; source /etc/salonlive/prod.env; set +a
MYSQL_CONTAINER=salonlive-mysql-1 MYSQL_DATABASE=salonlive_prod MYSQL_BACKUP_USER=root MYSQL_BACKUP_PASSWORD="$MYSQL_ROOT_PASSWORD" BACKUP_PASSPHRASE_FILE=/etc/salonlive/backup.passphrase /opt/salonlive/deploy/backup/backup-mysql.sh
```

### B. Pull your latest Git commit
```bash
cd /opt/salonlive
git pull
```
*(If running as `root` and Git prints `dubious ownership`, run `git config --global --add safe.directory /opt/salonlive` once, then `git pull`.)*

### C. Apply any new database migrations
*(Safe to run on every deploy — Drizzle automatically skips already-applied migrations.)*
```bash
docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml --profile migrate run --rm migrate
```

### D. Rebuild & restart the app containers
```bash
docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml up -d --build api web
```
If you also changed `deploy/nginx/salonlive.conf`, recreate Nginx too:
```bash
docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml up -d --force-recreate nginx
```

---

## 3. Verify Live Deployment & Clean Old Docker Layers

```bash
docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml ps
curl -fsS https://radhameera.com/api/v1/health
docker image prune -f
```
- Confirm `mysql`, `api`, `web`, and `nginx` are `Up` / `healthy`.
- Confirm `https://radhameera.com/api/v1/health` prints `{"status":"ok","db":"connected",...}`.
- Open `https://radhameera.com` in your browser and verify your update.

---

## 4. Quick Rollback (If an Update Has a Bug)

If a release causes an issue and **no destructive DB migration** ran:
```bash
cd /opt/salonlive
git log -n 5 --oneline
git checkout <PREVIOUS_GOOD_COMMIT_SHA>
docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml up -d --build api web
```
*(If a database restore is ever needed, use the encrypted `.sql.gz.gpg` backup created in Step 2A inside `/var/backups/salonlive/daily/`.)*

---

## One-Line Server Update Command (When Only Code Changed, No Nginx Change)
After pushing from your PC and taking a backup, you can run:
```bash
cd /opt/salonlive && set -a && source /etc/salonlive/prod.env && set +a && git pull && docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml --profile migrate run --rm migrate && docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml up -d --build api web && curl -fsS https://radhameera.com/api/v1/health
```
