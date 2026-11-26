#!/usr/bin/env bash
# Automated PostgreSQL backup for OfficeMeet (retains last 14 days by default).
# Can be scheduled via cron: 0 2 * * * /opt/officemeet/infrastructure/scripts/backup-db.sh

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups/postgres}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
CONTAINER_NAME="${POSTGRES_CONTAINER:-officemeet-postgres}"
POSTGRES_USER="${POSTGRES_USER:-officemeet}"
POSTGRES_DB="${POSTGRES_DB:-officemeet}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/officemeet_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"
echo "==> Backing up database '${POSTGRES_DB}' from container '${CONTAINER_NAME}' to ${OUT_FILE}"

docker exec "${CONTAINER_NAME}" pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" --clean --if-exists \
  | gzip -9 > "${OUT_FILE}"

find "${BACKUP_DIR}" -type f -name "officemeet_*.sql.gz" -mtime +"${RETENTION_DAYS}" -delete
echo "==> Backup complete: ${OUT_FILE}"
