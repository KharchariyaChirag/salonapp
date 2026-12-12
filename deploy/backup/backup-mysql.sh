#!/usr/bin/env bash
set -euo pipefail

# Daily encrypted MySQL backup with 7 daily + 4 weekly retention.
# Required env: MYSQL_CONTAINER, MYSQL_DATABASE, MYSQL_BACKUP_USER, MYSQL_BACKUP_PASSWORD, BACKUP_DIR, BACKUP_PASSPHRASE_FILE

MYSQL_CONTAINER="${MYSQL_CONTAINER:-salonlive-mysql-1}"
MYSQL_DATABASE="${MYSQL_DATABASE:-salonlive_prod}"
MYSQL_BACKUP_USER="${MYSQL_BACKUP_USER:-root}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/salonlive}"
BACKUP_PASSPHRASE_FILE="${BACKUP_PASSPHRASE_FILE:-/etc/salonlive/backup.passphrase}"

if [[ -z "${MYSQL_BACKUP_PASSWORD:-}" ]]; then
  echo "ERROR: MYSQL_BACKUP_PASSWORD must be set" >&2
  exit 1
fi
if [[ ! -r "$BACKUP_PASSPHRASE_FILE" ]]; then
  echo "ERROR: Readable BACKUP_PASSPHRASE_FILE not found: $BACKUP_PASSPHRASE_FILE" >&2
  exit 1
fi

TIMESTAMP="$(date -u +%Y%m%d-%H%M%SZ)"
DAY_OF_WEEK="$(date -u +%u)"
DAILY_DIR="$BACKUP_DIR/daily"
WEEKLY_DIR="$BACKUP_DIR/weekly"
mkdir -p "$DAILY_DIR" "$WEEKLY_DIR"
chmod 700 "$BACKUP_DIR" "$DAILY_DIR" "$WEEKLY_DIR"

OUT_FILE="$DAILY_DIR/${MYSQL_DATABASE}-${TIMESTAMP}.sql.gz.gpg"

docker exec -e MYSQL_PWD="$MYSQL_BACKUP_PASSWORD" "$MYSQL_CONTAINER" \
  mysqldump -u "$MYSQL_BACKUP_USER" \
  --single-transaction --routines --triggers --hex-blob \
  "$MYSQL_DATABASE" \
  | gzip -c \
  | gpg --batch --yes --symmetric --cipher-algo AES256 --passphrase-file "$BACKUP_PASSPHRASE_FILE" -o "$OUT_FILE"

chmod 600 "$OUT_FILE"

# Keep weekly Sunday copy (day 7)
if [[ "$DAY_OF_WEEK" == "7" ]]; then
  cp "$OUT_FILE" "$WEEKLY_DIR/${MYSQL_DATABASE}-weekly-${TIMESTAMP}.sql.gz.gpg"
fi

# Retention: 7 daily, 4 weekly (28 days)
find "$DAILY_DIR" -name "*.sql.gz.gpg" -mtime +7 -delete
find "$WEEKLY_DIR" -name "*.sql.gz.gpg" -mtime +28 -delete

echo "Backup completed: $OUT_FILE"
# Optional: sync encrypted directory offsite via rclone / restic / s3cmd here
