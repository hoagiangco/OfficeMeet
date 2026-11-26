#!/usr/bin/env bash
# OfficeMeet Non-Destructive PostgreSQL Backup & Restore Drill (Phase 5 / Chặng 4)
# 1. Runs backup-db.sh to create a fresh .sql.gz snapshot of the production/staging database.
# 2. Creates a temporary drill database (`officemeet_restore_drill`) inside the Postgres container.
# 3. Restores the backup into the temporary database and verifies core tables exist.
# 4. Drops the temporary drill database so production data is never touched.
#
# Usage:
#   ./infrastructure/scripts/drill-backup-restore.sh

set -euo pipefail

CONTAINER_NAME="${POSTGRES_CONTAINER:-officemeet-postgres}"
POSTGRES_USER="${POSTGRES_USER:-officemeet}"
POSTGRES_DB="${POSTGRES_DB:-officemeet}"
DRILL_DB="officemeet_restore_drill"
BACKUP_DIR="${BACKUP_DIR:-./backups/postgres}"

echo "==> [1/4] Creating fresh database backup via backup-db.sh..."
POSTGRES_CONTAINER="${CONTAINER_NAME}" \
POSTGRES_USER="${POSTGRES_USER}" \
POSTGRES_DB="${POSTGRES_DB}" \
BACKUP_DIR="${BACKUP_DIR}" \
./infrastructure/scripts/backup-db.sh

LATEST_BACKUP="$(ls -1t "${BACKUP_DIR}"/officemeet_*.sql.gz | head -n 1)"
if [[ -z "${LATEST_BACKUP}" || ! -f "${LATEST_BACKUP}" ]]; then
  echo "ERROR: Could not find generated backup archive in ${BACKUP_DIR}" >&2
  exit 1
fi
echo "    Latest archive: ${LATEST_BACKUP}"

cleanup() {
  echo "==> [4/4] Cleaning up temporary drill database '${DRILL_DB}'..."
  docker exec "${CONTAINER_NAME}" psql -U "${POSTGRES_USER}" -d postgres \
    -c "DROP DATABASE IF EXISTS ${DRILL_DB};" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "==> [2/4] Creating temporary drill database '${DRILL_DB}'..."
docker exec "${CONTAINER_NAME}" psql -U "${POSTGRES_USER}" -d postgres \
  -c "DROP DATABASE IF EXISTS ${DRILL_DB}; CREATE DATABASE ${DRILL_DB};"

echo "==> [3/4] Restoring '${LATEST_BACKUP}' into '${DRILL_DB}' and verifying schema..."
gunzip -c "${LATEST_BACKUP}" \
  | docker exec -i "${CONTAINER_NAME}" psql -U "${POSTGRES_USER}" -d "${DRILL_DB}" >/dev/null

TABLES="$(docker exec "${CONTAINER_NAME}" psql -U "${POSTGRES_USER}" -d "${DRILL_DB}" -tAc \
  "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name;")"

for expected in "users" "sessions" "rooms" "meetings" "participants" "meeting_events" "chat_messages"; do
  if echo "${TABLES}" | grep -qx "${expected}"; then
    echo "    [PASS] Verified table '${expected}' in restored drill database"
  else
    echo "    [FAIL] Missing table '${expected}' in restored drill database" >&2
    exit 1
  fi
done

echo "==> Backup & Restore drill succeeded with zero errors!"
