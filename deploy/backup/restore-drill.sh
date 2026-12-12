#!/usr/bin/env bash
set -euo pipefail

# Non-destructive monthly restore verification drill into an isolated temporary database.
# Usage: ./restore-drill.sh /var/backups/salonlive/daily/salonlive_prod-....sql.gz.gpg

BACKUP_FILE="${1:?Provide path to encrypted .sql.gz.gpg backup}"
MYSQL_CONTAINER="${MYSQL_CONTAINER:-salonlive-mysql-1}"
MYSQL_ROOT_PASSWORD="${MYSQL_ROOT_PASSWORD:?Set MYSQL_ROOT_PASSWORD}"
BACKUP_PASSPHRASE_FILE="${BACKUP_PASSPHRASE_FILE:-/etc/salonlive/backup.passphrase}"
DRILL_DB="salonlive_restore_drill_$(date -u +%Y%m%d%H%M%S)"

echo "Creating temporary verification database: $DRILL_DB"
docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$MYSQL_CONTAINER" \
  mysql -u root -e "CREATE DATABASE \`$DRILL_DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

cleanup() {
  docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$MYSQL_CONTAINER" \
    mysql -u root -e "DROP DATABASE IF EXISTS \`$DRILL_DB\`;" >/dev/null 2>&1 || true
}
trap cleanup EXIT

gpg --batch --yes --decrypt --passphrase-file "$BACKUP_PASSPHRASE_FILE" "$BACKUP_FILE" \
  | gunzip -c \
  | docker exec -i -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$MYSQL_CONTAINER" mysql -u root "$DRILL_DB"

TABLE_COUNT="$(docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$MYSQL_CONTAINER" \
  mysql -N -B -u root -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DRILL_DB';")"

echo "Restore drill succeeded! Verified $TABLE_COUNT tables in $DRILL_DB."
