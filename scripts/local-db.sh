#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
data_dir="$PWD/.runtime/postgres"
socket_dir="$PWD/.runtime/postgres-socket"
case "${1:-start}" in
  start)
    : "${POSTGRES_PASSWORD:?Run make env first and invoke this through make db-local}"
    mkdir -p "$socket_dir"
    chmod 700 "$socket_dir"
    if [[ ! -f "$data_dir/PG_VERSION" ]]; then
      initdb -D "$data_dir" -U openmera --auth-host=scram-sha-256 --auth-local=trust --pwfile=<(printf '%s' "$POSTGRES_PASSWORD")
    fi
    if ! pg_ctl -D "$data_dir" status >/dev/null 2>&1; then
      pg_ctl -D "$data_dir" -l "$PWD/.runtime/postgres.log" -o "-h 127.0.0.1 -p ${LOCAL_DB_PORT:-55432} -k '$socket_dir'" -w start
    fi
    if ! psql -h "$socket_dir" -p "${LOCAL_DB_PORT:-55432}" -U openmera -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'openmera'" | grep -q 1; then
      createdb -h "$socket_dir" -p "${LOCAL_DB_PORT:-55432}" -U openmera openmera
    fi
    ;;
  stop) pg_ctl -D "$data_dir" -m fast -w stop ;;
  status) pg_ctl -D "$data_dir" status ;;
  *) printf 'Usage: local-db.sh [start|stop|status]\n' >&2; exit 1 ;;
esac
