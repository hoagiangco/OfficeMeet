#!/usr/bin/env bash
# Restore a gzipped PostgreSQL backup produced by backup-db.sh.
# Usage: ./infrastructure/scripts/restore-db.sh ./backups/postgres/officemeet_YYYYMMDDTHHMMSSZ.sql.gz

set -euo pipefail

BACKUP_FILE="${1:?Usage: restore-db.sh <path-to-backup.sql.gz>}"
CONTAINER_NAME="${POSTGRES_CONTAINER:-officemeet-postgres}"
POSTGRES_USER="${POSTGRES_USER:-officemeet}"
POSTGRES_DB="${POSTGRES_DB:-officemeet}"

if [ ! -f "${BACKUP_FILE}" ]; then
  echo "Backup file not found: ${BACKUP_FILE}" >&2
  exit 1
fi

echo "==> Restoring '${BACKUP_FILE}' into '${POSTGRES_DB}' on '${CONTAINER_NAME}'"
gunzip -c "${BACKUP_FILE}" | docker exec -i "${CONTAINER_NAME}" psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB}"
echo "==> Restore complete."
