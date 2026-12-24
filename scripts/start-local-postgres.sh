#!/usr/bin/env bash
set -euo pipefail

if ! command -v initdb >/dev/null || ! command -v pg_ctl >/dev/null || ! command -v psql >/dev/null; then
  echo "PostgreSQL 17 tools are required. Install PostgreSQL locally, then run pnpm db:up again." >&2
  exit 1
fi

data_dir="$(pwd)/.local/postgres"
socket_dir="/private/tmp/wtpg"
mkdir -p "$socket_dir"

if [[ ! -f "$data_dir/PG_VERSION" ]]; then
  initdb -D "$data_dir" --username=postgres --auth-local=trust --auth-host=scram-sha-256
fi

if ! pg_ctl -D "$data_dir" status >/dev/null 2>&1; then
  pg_ctl -D "$data_dir" -l "$(pwd)/.local/postgres.log" -o "-h 127.0.0.1 -p 54329 -k $socket_dir" start
fi

psql -h "$socket_dir" -p 54329 -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'watchtower_local') THEN
    CREATE ROLE watchtower_local LOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'watchtower_app') THEN
    CREATE ROLE watchtower_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END $$;
ALTER ROLE watchtower_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
SELECT 'CREATE DATABASE watchtower_dev OWNER watchtower_local' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'watchtower_dev')\gexec
SQL

echo "Local PostgreSQL is ready on 127.0.0.1:54329 (watchtower_dev)."
