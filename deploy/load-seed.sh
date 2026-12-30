#!/usr/bin/env bash
# Load the pharma seed data into a NEW database beside the current one.
# Nothing is deleted: the current database stays, so going back is one line in .env.
#
#   bash load-seed.sh quantumkaizen-pharma-seed.sql.gz [new_database_name]
#
# Run it on the server, in the folder that holds .env and docker-compose.prod.yml.
set -euo pipefail
FILE="${1:?Give the seed file, for example quantumkaizen-pharma-seed.sql.gz}"
NEW_DB="${2:-quantumkaizen_pharma}"
[[ "$NEW_DB" =~ ^[a-z_][a-z0-9_]*$ ]] || { echo "Use small letters, digits and _ in the database name."; exit 1; }
gunzip -t "$FILE"
sql() { docker exec -i qk-postgres sh -c 'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "$1"' sh "$1"; }

if [ "$(echo "select count(*) from pg_database where datname='$NEW_DB'" | docker exec -i qk-postgres sh -c 'psql -At -U "$POSTGRES_USER" -d postgres')" != "0" ]; then
  echo "Database $NEW_DB already exists. Nothing was changed. Give another name."; exit 1
fi
echo "create database \"$NEW_DB\"" | sql postgres
gunzip -c "$FILE" | sql "$NEW_DB" > /dev/null
echo 'select count(*) as samples from "Sample"' | sql "$NEW_DB"
echo "Loaded into $NEW_DB. To switch the app to it:"
echo "  1. Note the present POSTGRES_DB value in .env, then set POSTGRES_DB=$NEW_DB"
echo "  2. Deploy as usual (deploy.sh), or: docker compose -f docker-compose.prod.yml up -d api worker"
echo "To go back, restore the old POSTGRES_DB value and repeat step 2."
