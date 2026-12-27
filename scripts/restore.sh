#!/usr/bin/env bash
# Quantum Kaizen - database restore.
#
# STATUS: delivered untested. This script was checked for shell syntax only
# (bash -n). It has never been run. Qualify it with OQ-BKP-02
# (docs/validation/06-oq-protocol.md) before relying on it.
#
# Restores one backup set written by scripts/backup.sh into the database named
# by RESTORE_DATABASE_URL. The procedure, including the checks to make after a
# restore, is in docs/operations/backup-and-restore.md.
#
# Safety rules built into this script:
#   - The target comes from RESTORE_DATABASE_URL only. DATABASE_URL is never
#     used as the target, so a shell that holds the production settings does
#     not restore over production by accident.
#   - The dump is checked against its .sha256 file first. No checksum file or
#     a mismatch: nothing is restored.
#   - --confirm <database name> must equal the name of the database the
#     connection string actually reaches.
#   - The target must be empty (no tables in schema "public"). With --clean the
#     script replaces existing objects instead; use that only on a database you
#     intend to overwrite.
#   - If the target is the same connection string as DATABASE_URL or DIRECT_URL,
#     the script stops unless --allow-live-target is given.
#   - The restore runs in one transaction: if it fails, the target is unchanged.
#
# Usage:
#   RESTORE_DATABASE_URL=postgresql://... scripts/restore.sh <file.dump> --confirm <database name> [--clean] [--allow-live-target]
#
# Exit codes: 0 restored and row counts agree with the manifest; 1 refused
# (configuration, checksum, confirmation, non-empty target); 2 restore failed;
# 3 restored, but a row count differs from the manifest or no manifest was found.
#
# Note: the connection string is visible in the process list of this host
# while pg_restore and psql run (see scripts/backup.sh).

set -euo pipefail
umask 077

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
fail() { log "ERROR: $2" >&2; exit "$1"; }
usage() {
  printf 'Usage: RESTORE_DATABASE_URL=... %s <file.dump> --confirm <database name> [--clean] [--allow-live-target]\n' "$0" >&2
  exit 1
}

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

DUMP=""
CONFIRM=""
CLEAN=0
ALLOW_LIVE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --confirm) [ $# -ge 2 ] || usage; CONFIRM="$2"; shift 2 ;;
    --clean) CLEAN=1; shift ;;
    --allow-live-target) ALLOW_LIVE=1; shift ;;
    -h|--help) usage ;;
    -*) log "Unknown option: $1" >&2; usage ;;
    *) [ -z "$DUMP" ] || usage; DUMP="$1"; shift ;;
  esac
done
[ -n "$DUMP" ] || usage

for tool in pg_restore psql awk; do
  command -v "$tool" >/dev/null 2>&1 || fail 1 "$tool not found in PATH."
done
[ -f "$DUMP" ] || fail 1 "Dump file not found: $DUMP"
[ -n "${RESTORE_DATABASE_URL:-}" ] || fail 1 "RESTORE_DATABASE_URL is not set. (DATABASE_URL is deliberately not used as the target.)"

# 1. Checksum.
SUMFILE="${DUMP%.dump}.sha256"
MANIFEST="${DUMP%.dump}.manifest"
[ -f "$SUMFILE" ] || fail 1 "Checksum file not found: $SUMFILE. Nothing restored."
EXPECTED="$(awk 'NR==1 {print $1}' "$SUMFILE")"
ACTUAL="$(sha256_of "$DUMP")" || fail 1 "sha256sum or shasum not found in PATH."
if [ -z "$EXPECTED" ] || [ "$EXPECTED" != "$ACTUAL" ]; then
  fail 1 "Checksum mismatch: the dump is not the file that was backed up. Expected $EXPECTED, found $ACTUAL. Nothing restored."
fi
log "Checksum OK: $ACTUAL"

# 2. Target and confirmation.
URL="$(libpq_url "$RESTORE_DATABASE_URL")"
q() { psql "$URL" -X -A -t -q -v ON_ERROR_STOP=1 -c "$1"; }

for live in "${DATABASE_URL:-}" "${DIRECT_URL:-}"; do
  if [ -n "$live" ] && [ "$(libpq_url "$live")" = "$URL" ] && [ "$ALLOW_LIVE" -ne 1 ]; then
    fail 1 "RESTORE_DATABASE_URL is the same database as DATABASE_URL / DIRECT_URL (the live application database). Nothing restored. Restore into a new empty database, or add --allow-live-target if overwriting the live database is intended and approved."
  fi
done

TARGET_DB="$(q 'SELECT current_database();')" || fail 1 "Cannot connect to the target database."
if [ -z "$CONFIRM" ]; then
  fail 1 "Confirmation missing. The target database is \"$TARGET_DB\". Run again with: --confirm $TARGET_DB"
fi
if [ "$CONFIRM" != "$TARGET_DB" ]; then
  fail 1 "--confirm \"$CONFIRM\" does not match the target database \"$TARGET_DB\". Nothing restored."
fi

TABLE_COUNT="$(q "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';")"
RESTORE_OPTS=(--no-owner --no-privileges --single-transaction --exit-on-error)
if [ "$TABLE_COUNT" != "0" ]; then
  if [ "$CLEAN" -ne 1 ]; then
    fail 1 "The target database \"$TARGET_DB\" is not empty ($TABLE_COUNT tables). Nothing restored. Use an empty database, or add --clean to replace its content."
  fi
  log "WARNING: target is not empty ($TABLE_COUNT tables); --clean given, existing objects will be replaced."
  RESTORE_OPTS+=(--clean --if-exists)
fi

# 3. Restore.
STARTED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
log "Restoring $(basename "$DUMP") into \"$TARGET_DB\" (server $(q 'SHOW server_version;'), $(pg_restore --version))"
if ! pg_restore "${RESTORE_OPTS[@]}" --dbname="$URL" "$DUMP"; then
  fail 2 "pg_restore failed. The restore ran in one transaction, so the target should be unchanged; check it before retrying."
fi
FINISHED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
log "Restore finished. Started $STARTED, finished $FINISHED (UTC)."

# 4. Row counts against the manifest.
count_of() {
  local n
  if n="$(q "SELECT count(*) FROM \"$1\";" 2>/dev/null)"; then printf '%s' "$n"; else printf 'n/a'; fi
}
manifest_value() {
  [ -f "$MANIFEST" ] || return 0
  awk -F= -v k="$1" '$1 == k { sub(/^[^=]*=/, ""); print; exit }' "$MANIFEST"
}

RC=0
[ -f "$MANIFEST" ] || { log "WARNING: manifest not found ($MANIFEST); counts cannot be compared."; RC=3; }
printf '\n%-22s %14s %14s  %s\n' "Table" "Manifest" "Restored" "Result"
for t in AuditTrailEntry ESignature AuditTrailReview DocumentVersion LimsFile LmsContentAsset User Ticket; do
  want="$(manifest_value "rows.$t")"
  got="$(count_of "$t")"
  if [ -z "$want" ]; then result="no manifest value"; RC=3
  elif [ "$want" = "$got" ]; then result="equal"
  else result="DIFFERENT"; RC=3
  fi
  printf '%-22s %14s %14s  %s\n' "$t" "${want:--}" "$got" "$result"
done
WANT_MIG="$(manifest_value last_migration)"
GOT_MIG="$(q 'SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY finished_at DESC, migration_name DESC LIMIT 1;' 2>/dev/null || printf 'n/a')"
printf '%-22s %s\n' "Last migration (manifest)" "${WANT_MIG:--}"
printf '%-22s %s\n\n' "Last migration (restored)" "$GOT_MIG"
[ -z "$WANT_MIG" ] || [ "$WANT_MIG" = "$GOT_MIG" ] || RC=3

TRIGGERS="$(q "SELECT count(*) FROM pg_trigger WHERE tgname LIKE '%append_only' AND tgenabled = 'O';" 2>/dev/null || printf 'n/a')"
log "Audit trail protection triggers present and enabled: $TRIGGERS (expected 3)"
[ "$TRIGGERS" = "3" ] || RC=3

if [ "$RC" -eq 0 ]; then
  log "Row counts agree with the manifest."
else
  log "ATTENTION: a count differs from the manifest, a value is missing, or a trigger is missing. A higher restored count is expected only if users were working while the backup ran. Record and assess the difference."
fi
log "Next: start the application against this database and complete the checks in docs/operations/backup-and-restore.md, section 5.4 (sign-in, audit trail integrity check, open a document file and a raw data file)."
exit "$RC"
