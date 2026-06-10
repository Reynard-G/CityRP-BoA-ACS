#!/usr/bin/env bash
set -euo pipefail

# Clones production data into the staging database via a full pg_dump/pg_restore.
# Production is only ever read. Requires PROD_DATABASE_URL and STAGING_DATABASE_URL.
#
# Railway's public Postgres proxy does not negotiate SSL the way libpq defaults
# expect, so SSL and SCRAM channel binding are disabled for these connections.
export PGSSLMODE=disable
export PGCHANNELBINDING=disable

: "${PROD_DATABASE_URL:?PROD_DATABASE_URL is required}"
: "${STAGING_DATABASE_URL:?STAGING_DATABASE_URL is required}"

if [ "$PROD_DATABASE_URL" = "$STAGING_DATABASE_URL" ]; then
  echo "ERROR: STAGING_DATABASE_URL equals PROD_DATABASE_URL. Refusing to run." >&2
  exit 1
fi

# Guard against pointing staging at the prod host/database by accident.
prod_hostdb="$(printf '%s' "$PROD_DATABASE_URL" | sed -E 's#.*@##')"
staging_hostdb="$(printf '%s' "$STAGING_DATABASE_URL" | sed -E 's#.*@##')"
if [ "$prod_hostdb" = "$staging_hostdb" ]; then
  echo "ERROR: staging host/database matches prod ($prod_hostdb). Refusing to run." >&2
  exit 1
fi

# pg_dump must be at least the server's major version.
server_major="$(psql "$PROD_DATABASE_URL" -tAc 'SHOW server_version' | cut -d. -f1)"
client_major="$(pg_dump --version | grep -oE '[0-9]+' | head -1)"
if [ "$client_major" -lt "$server_major" ]; then
  echo "ERROR: pg_dump $client_major is older than server $server_major. Upgrade postgresql-client." >&2
  exit 1
fi

dump_file="$(mktemp -t prod-clone.XXXXXX.dump)"
trap 'rm -f "$dump_file"' EXIT

echo "Dumping production (read-only) ..."
pg_dump -Fc "$PROD_DATABASE_URL" -f "$dump_file"

echo "Resetting staging public schema ..."
psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -c 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;'

echo "Restoring into staging ..."
pg_restore --no-owner --no-privileges -d "$STAGING_DATABASE_URL" "$dump_file"

echo "Done. Staging now mirrors production."
