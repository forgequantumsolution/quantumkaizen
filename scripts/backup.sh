#!/usr/bin/env bash
# Quantum Kaizen - database backup.
#
# STATUS: delivered untested. This script was checked for shell syntax only
# (bash -n). It has never been run. Qualify it with OQ-BKP-01 and OQ-BKP-02
# (docs/validation/06-oq-protocol.md) before relying on it.
#
# What it backs up: the whole PostgreSQL database. All records, the audit
# trail, electronic signatures and every uploaded file (documents, training
# content, laboratory raw data, logo) are stored in the database, so one dump
# is a complete backup of the application data. It does NOT back up server
# configuration (.env, secrets, licence keys, proxy and TLS configuration).
#
# What it writes into BACKUP_DIR (one "backup set" per run):
#   <prefix>-<database>-<UTC time>.dump      pg_dump custom format (compressed)
#   <prefix>-<database>-<UTC time>.sha256    SHA-256 of the dump (sha256sum format)
#   <prefix>-<database>-<UTC time>.manifest  what, when, versions, row counts
#
# Configuration (environment variables; nothing is read from files):
#   BACKUP_DATABASE_URL    connection string to back up. If unset, DIRECT_URL is
#                          used, then DATABASE_URL. Use a direct connection, not
#                          a connection pooler.
#   BACKUP_DIR             required. Directory for backup sets. Must not be
#                          inside the application or web directory.
#   BACKUP_RETENTION_DAYS  sets older than this many days are removed after a
#                          successful backup. Default 30. 0 removes every
#                          earlier set and keeps only the one just written.
#   BACKUP_PREFIX          file name prefix. Default "qk".
#
# Exit codes: 0 success; 1 configuration or tool problem; 2 backup failed
# (no .dump file is left behind); 3 backup written but retention clean-up failed.
#
# Note: the connection string is passed to pg_dump and psql as an argument and
# is visible in the process list of this host while they run. Run backups from
# a host and account that other users cannot inspect, or give a connection
# string without password and supply the password through ~/.pgpass.
#
# Usage:  BACKUP_DIR=/var/backups/qk DATABASE_URL=postgresql://... scripts/backup.sh

set -euo pipefail
umask 077

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
fail() { log "ERROR: $2" >&2; exit "$1"; }

# Prisma connection strings carry query parameters (schema, pgbouncer,
# connection_limit) that pg_dump and psql reject. Keep only sslmode.
libpq_url() {
  local url="$1" base query sslmode=""
  base="${url%%\?*}"
  if [ "$base" != "$url" ]; then
    query="${url#*\?}"
    local IFS='&' part
    for part in $query; do
      case "$part" in sslmode=*) sslmode="$part" ;; esac
    done
  fi
  if [ -n "$sslmode" ]; then printf '%s?%s' "$base" "$sslmode"; else printf '%s' "$base"; fi
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}'
  else return 1
  fi
}

# Time stamp N days ago in the same format as the file names (GNU date, then BSD date).
cutoff_stamp() {
  date -u -d "$1 days ago" +%Y%m%dT%H%M%SZ 2>/dev/null || date -u -v-"$1"d +%Y%m%dT%H%M%SZ
}

SRC_URL="${BACKUP_DATABASE_URL:-${DIRECT_URL:-${DATABASE_URL:-}}}"
[ -n "$SRC_URL" ] || fail 1 "No connection string. Set BACKUP_DATABASE_URL, DIRECT_URL or DATABASE_URL."
[ -n "${BACKUP_DIR:-}" ] || fail 1 "BACKUP_DIR is not set."
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
case "$RETENTION_DAYS" in ''|*[!0-9]*) fail 1 "BACKUP_RETENTION_DAYS must be a whole number of days." ;; esac
PREFIX="${BACKUP_PREFIX:-qk}"
case "$PREFIX" in ''|*[!A-Za-z0-9_]*) fail 1 "BACKUP_PREFIX may contain only letters, digits and underscore." ;; esac

for tool in pg_dump pg_restore psql awk; do
  command -v "$tool" >/dev/null 2>&1 || fail 1 "$tool not found in PATH."
done
command -v sha256sum >/dev/null 2>&1 || command -v shasum >/dev/null 2>&1 || fail 1 "sha256sum or shasum not found in PATH."

mkdir -p "$BACKUP_DIR"
[ -w "$BACKUP_DIR" ] || fail 1 "BACKUP_DIR is not writable: $BACKUP_DIR"

# One run at a time.
LOCK="$BACKUP_DIR/.${PREFIX}-backup.lock"
mkdir "$LOCK" 2>/dev/null || fail 1 "Another backup is running, or a previous run was interrupted. Remove $LOCK after checking."
PART=""
cleanup() {
  [ -n "$PART" ] && rm -f "$PART"
  rmdir "$LOCK" 2>/dev/null || true
}
trap cleanup EXIT

URL="$(libpq_url "$SRC_URL")"
q() { psql "$URL" -X -A -t -q -v ON_ERROR_STOP=1 -c "$1"; }

log "Connecting"
DB_NAME="$(q 'SELECT current_database();')" || fail 2 "Cannot connect to the database."
case "$DB_NAME" in ''|*[!A-Za-z0-9_.-]*) fail 2 "Unexpected database name; refusing to use it in a file name." ;; esac
SERVER_VERSION="$(q 'SHOW server_version;')"
DUMP_VERSION="$(pg_dump --version)"

# Row counts of the tables a restore test compares. Taken just before the dump:
# if users are working during the backup, the dump can contain slightly more
# rows than the manifest says, never fewer for the append-only tables.
count_of() {
  local n
  if n="$(q "SELECT count(*) FROM \"$1\";" 2>/dev/null)"; then printf '%s' "$n"; else printf 'n/a'; fi
}
TABLES="AuditTrailEntry ESignature AuditTrailReview DocumentVersion LimsFile LmsContentAsset User Ticket"
COUNTS=""
for t in $TABLES; do COUNTS="${COUNTS}rows.${t}=$(count_of "$t")"$'\n'; done
LAST_MIGRATION="$(q 'SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY finished_at DESC, migration_name DESC LIMIT 1;' 2>/dev/null || printf 'n/a')"
DB_SIZE="$(q 'SELECT pg_database_size(current_database());' 2>/dev/null || printf 'n/a')"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
STARTED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
BASE="${PREFIX}-${DB_NAME}-${STAMP}"
DUMP="$BACKUP_DIR/$BASE.dump"
PART="$DUMP.part"

log "Dumping database \"$DB_NAME\" (server $SERVER_VERSION) to $BASE.dump"
if ! pg_dump --dbname="$URL" --format=custom --file="$PART"; then
  fail 2 "pg_dump failed. No backup was written."
fi
[ -s "$PART" ] || fail 2 "pg_dump produced an empty file. No backup was written."

log "Checking that the dump is readable"
pg_restore --list "$PART" >/dev/null || fail 2 "The dump cannot be read back by pg_restore. No backup was written."

SUM="$(sha256_of "$PART")" || fail 2 "Could not calculate the checksum. No backup was written."
SIZE="$(wc -c < "$PART" | tr -d ' ')"
FINISHED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

mv "$PART" "$DUMP"
PART=""
printf '%s  %s\n' "$SUM" "$BASE.dump" > "$BACKUP_DIR/$BASE.sha256"
{
  printf 'backup_set=%s\n' "$BASE"
  printf 'database=%s\n' "$DB_NAME"
  printf 'started_utc=%s\n' "$STARTED"
  printf 'finished_utc=%s\n' "$FINISHED"
  printf 'server_version=%s\n' "$SERVER_VERSION"
  printf 'pg_dump_version=%s\n' "$DUMP_VERSION"
  printf 'host=%s\n' "$(hostname)"
  printf 'dump_file=%s\n' "$BASE.dump"
  printf 'dump_bytes=%s\n' "$SIZE"
  printf 'dump_sha256=%s\n' "$SUM"
  printf 'database_bytes=%s\n' "$DB_SIZE"
  printf 'last_migration=%s\n' "$LAST_MIGRATION"
  printf '%s' "$COUNTS"
} > "$BACKUP_DIR/$BASE.manifest"
chmod 600 "$DUMP" "$BACKUP_DIR/$BASE.sha256" "$BACKUP_DIR/$BASE.manifest"

log "Backup written: $BASE.dump ($SIZE bytes, sha256 $SUM)"

# Retention: only after a successful backup, and never the set just written.
CUTOFF="$(cutoff_stamp "$RETENTION_DAYS")" || { log "ERROR: cannot calculate the retention date; nothing removed." >&2; exit 3; }
REMOVED=0
RC=0
for f in "$BACKUP_DIR/$PREFIX-$DB_NAME-"*.dump; do
  [ -e "$f" ] || continue
  name="$(basename "$f" .dump)"
  [ "$name" = "$BASE" ] && continue
  stamp="${name##*-}"
  case "$stamp" in
    [0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z) ;;
    *) continue ;;
  esac
  if [[ "$stamp" < "$CUTOFF" ]]; then
    if rm -f "$BACKUP_DIR/$name.dump" "$BACKUP_DIR/$name.sha256" "$BACKUP_DIR/$name.manifest"; then
      log "Removed (older than $RETENTION_DAYS days): $name"
      REMOVED=$((REMOVED + 1))
    else
      log "ERROR: could not remove $name" >&2
      RC=3
    fi
  fi
done
log "Retention: $REMOVED set(s) removed, limit $RETENTION_DAYS days"
log "Done. Copy the three files of this set to off-site storage."
exit "$RC"
