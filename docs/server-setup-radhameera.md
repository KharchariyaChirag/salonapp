# Server Reference & Publish Guide — `radhameera.com`

> **Security Note**: This file stores **non-secret** server & domain architecture details for future developers/operators. **NEVER** commit server root passwords, SSH private keys, database passwords, or `SESSION_SECRET` into Git.

---

## 1. Infrastructure & Server Specs

| Item | Value |
|---|---|
| Domain | `radhameera.com` (`www.radhameera.com` redirects to apex) |
| DNS Registrar | Namecheap |
| VPS Provider | Webyne (`webyne.com`) |
| Public IPv4 | `103.173.99.179` |
| CPU | `2 vCPU` (`nproc = 2`) |
| Memory | `3.8 GiB RAM` + `2.0 GiB Swap` |
| Disk | `50 GB` (`~41 GB` free on `/`) |
| OS | Ubuntu Linux (Docker Compose production stack) |
| Resource Tuning | MySQL `innodb_buffer_pool_size=512M` (`1024M` container cap), API `512M`, Web `512M` |

---

## 2. Step 1 — Configure Namecheap DNS

In Namecheap **Domain List → Manage `radhameera.com` → Advanced DNS**:
1. Add/update **A Record**: Host `@`, Value `103.173.99.179`, TTL `5 min` (or `Automatic`).
2. Add/update **A Record**: Host `www`, Value `103.173.99.179`, TTL `5 min`.
3. Remove any default parking/URL redirect records.
4. Verify propagation from your local PC:
   ```powershell
   nslookup radhameera.com
   ```
   Wait until it resolves to `103.173.99.179` before running Certbot in Step 6.

---

## 3. Step 2 — Secure VPS & Install Required Technologies

SSH into your server (`ssh root@103.173.99.179`), then run:

### A. Update OS & Install Base Packages
```bash
apt update && apt upgrade -y
apt install -y curl git ufw fail2ban gnupg certbot unattended-upgrades ca-certificates
```

### B. Install Docker Engine & Docker Compose Plugin
```bash
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  tee /etc/apt/sources.list.d/docker.list > /dev/null

apt update
apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
docker --version
docker compose version
```

### C. Create Non-Root Deploy User & Firewall (`ufw`)
```bash
adduser deploy
usermod -aG sudo,docker deploy

# Copy your SSH public key so you can log in without a password
mkdir -p /home/deploy/.ssh
cp ~/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys 2>/dev/null || true
chown -R deploy:deploy /home/deploy/.ssh
chmod 700 /home/deploy/.ssh
chmod 600 /home/deploy/.ssh/authorized_keys

# Enable firewall (SSH, HTTP, HTTPS only — never open 3306 or 3000/3001)
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
ufw status
```
> Test logging in as `ssh deploy@103.173.99.179` in a second terminal! Once verified, disable root & password SSH in `/etc/ssh/sshd_config` (`PermitRootLogin no`, `PasswordAuthentication no`) and run `systemctl restart ssh`.

---

## 4. Step 3 — Deploy Project Files & Production `.env`

As the `deploy` user on the server:
```bash
sudo mkdir -p /opt/salonlive /etc/salonlive /var/www/certbot /var/backups/salonlive
sudo chown -R deploy:deploy /opt/salonlive
```
Upload or `git clone` your repository into `/opt/salonlive`:
```bash
cd /opt/salonlive
# Option A: git clone <your-repo-url> .
# Option B: from local Windows PowerShell (excluding node_modules/.env):
#   tar --exclude=node_modules --exclude=.nuxt --exclude=.output --exclude=.env -czf salonapp.tgz -C c:\chirag\projects\salonapp .
#   scp salonapp.tgz deploy@103.173.99.179:/opt/salonlive/
```

Create the restricted production env file `/etc/salonlive/prod.env` (replace generated secrets):
```bash
# Generate random secrets on the server:
openssl rand -hex 32   # use for SESSION_SECRET
openssl rand -hex 24   # use for passwords
```

Write `/etc/salonlive/prod.env`:
```env
NODE_ENV=production
LOG_LEVEL=info
APP_ORIGIN=https://radhameera.com

MYSQL_DATABASE=salonlive_prod
MYSQL_APP_USER=salonlive_app
MYSQL_APP_PASSWORD=<STRONG_APP_PASSWORD>
MYSQL_ROOT_PASSWORD=<STRONG_ROOT_PASSWORD>

# Privileged user used ONLY by --profile migrate
MIGRATION_DATABASE_URL=mysql://root:<STRONG_ROOT_PASSWORD>@mysql:3306/salonlive_prod?allowPublicKeyRetrieval=true
# Least-privilege user used by running API container
DATABASE_URL=mysql://salonlive_app:<STRONG_APP_PASSWORD>@mysql:3306/salonlive_prod?allowPublicKeyRetrieval=true

SESSION_SECRET=<64_CHAR_HEX_FROM_OPENSSL>
SESSION_COOKIE_NAME=salonlive_sid
SESSION_TTL_HOURS=24
```
Lock down permissions:
```bash
sudo chmod 600 /etc/salonlive/prod.env
```

---

## 5. Step 4 — Start MySQL, Apply Least-Privilege Grants & Run Migrations

```bash
cd /opt/salonlive
docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml up -d mysql
```
Wait until MySQL reports `healthy` (`docker compose -f deploy/compose/docker-compose.prod.yml ps`), then restrict `salonlive_app` to DML only (`SELECT, INSERT, UPDATE, DELETE`) and run Drizzle migrations:
```bash
docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml exec mysql \
  mysql -u root -p"<STRONG_ROOT_PASSWORD>" -e "
    REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'salonlive_app'@'%';
    GRANT SELECT, INSERT, UPDATE, DELETE ON salonlive_prod.* TO 'salonlive_app'@'%';
    FLUSH PRIVILEGES;
  "

docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml --profile migrate run --rm migrate
```

---

## 6. Step 5 — Build App, Issue Let's Encrypt TLS & Go Live

1. **Build and start `api`, `web`, and temporary HTTP-only `nginx` bootstrap**:
   ```bash
   cd /opt/salonlive
   NGINX_CONF_FILE=../nginx/salonlive-bootstrap.conf \
     docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml up -d --build api web nginx
   ```
2. **Issue TLS certificate for `radhameera.com` & `www.radhameera.com`**:
   ```bash
   sudo certbot certonly --webroot -w /var/www/certbot \
     -d radhameera.com -d www.radhameera.com \
     --email <YOUR_EMAIL> --agree-tos --no-eff-email
   ```
3. **Switch Nginx to full HTTPS + `wss://` WebSocket proxy (`deploy/nginx/salonlive.conf`)**:
   ```bash
   docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml up -d --force-recreate nginx
   ```
4. **Verify live production site**:
   ```bash
   curl -fsS https://radhameera.com/api/v1/health
   ```
   Open `https://radhameera.com/login` in Chrome on your phone and desktop.

---

## 7. Step 6 — Provision Your First Salon Tenant

Run the operator provisioning CLI inside the running `api` container:
```bash
cd /opt/salonlive
docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml exec api \
  node dist/cli/provision.js \
  --business "Radha Meera Salon" \
  --location "Main Branch" \
  --slug "radha-meera" \
  --owner-email "owner@radhameera.com" \
  --owner-name "Owner"
```
Open the printed one-time `https://radhameera.com/accept-invite?token=...` link to set your admin password and sign in!

---

## 8. Step 7 — Automatic TLS Renewal & Daily Encrypted Backups

### Auto-Reload Nginx on Certbot Renewal
```bash
sudo tee /etc/letsencrypt/renewal-hooks/deploy/reload-salonlive-nginx.sh > /dev/null <<'EOF'
#!/usr/bin/env bash
cd /opt/salonlive && docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml exec -T nginx nginx -s reload
EOF
sudo chmod +x /etc/letsencrypt/renewal-hooks/deploy/reload-salonlive-nginx.sh
sudo certbot renew --dry-run
```

### Daily Encrypted MySQL Backup & Monthly Restore Drill
```bash
openssl rand -base64 32 | sudo tee /etc/salonlive/backup.passphrase > /dev/null
sudo chmod 600 /etc/salonlive/backup.passphrase
chmod +x /opt/salonlive/deploy/backup/backup-mysql.sh /opt/salonlive/deploy/backup/restore-drill.sh
```
Add a daily root cron job (`sudo crontab -e`) at 2:30 AM IST (`21:00 UTC`):
```cron
0 21 * * * bash -c 'set -a; source /etc/salonlive/prod.env; set +a; MYSQL_CONTAINER=salonlive-mysql-1 MYSQL_DATABASE=salonlive_prod MYSQL_BACKUP_USER=root MYSQL_BACKUP_PASSWORD="$MYSQL_ROOT_PASSWORD" BACKUP_PASSPHRASE_FILE=/etc/salonlive/backup.passphrase /opt/salonlive/deploy/backup/backup-mysql.sh' >> /var/log/salonlive-backup.log 2>&1
```
Run your first restore drill immediately:
```bash
sudo MYSQL_ROOT_PASSWORD='<STRONG_ROOT_PASSWORD>' /opt/salonlive/deploy/backup/restore-drill.sh "$(ls -t /var/backups/salonlive/daily/*.gpg | head -n1)"
```

---

## 9. Future Code Updates (Zero-Mystery Redeploy)
For the full step-by-step update & rollback checklist after committing to Git, see [redeploy-guide.md](./redeploy-guide.md). Quick summary:
```bash
cd /opt/salonlive
# 1. Back up database first
# 2. Pull updated code (git pull)
# 3. Run any new migrations:
docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml --profile migrate run --rm migrate
# 4. Rebuild & restart app containers:
docker compose --env-file /etc/salonlive/prod.env -f deploy/compose/docker-compose.prod.yml up -d --build api web
```
