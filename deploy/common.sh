#!/usr/bin/env bash

deploy=/opt/deployment
runtime=/data/runtime
socket=$runtime/postgres
postgres_data=/data/postgres
router_data=/data/9router
staging=/data/backup-staging

log() { printf '[deployment] %s\n' "$*" >&2; }
fail() { log "$*"; exit 1; }

as_user() {
  user=$1
  keep=" $2 PATH LANG TZ "
  shift 2
  while IFS= read -r name; do
    [[ $keep == *" $name "* ]] || unset "$name"
  done < <(compgen -e)
  case "$user" in
    router) export HOME="$router_data" TMPDIR="$runtime/router-tmp" ;;
    zona) export HOME="$runtime/app" TMPDIR="$runtime/app/tmp" ;;
    tunnel) export HOME="$runtime/tunnel" TMPDIR="$runtime/tunnel" ;;
  *) export HOME=/nonexistent ;;
  esac
  exec "$deploy/drop-user" "$user" "$@" 9>&-
}

db_admin() (
  as_user postgres '' psql -w -X -q -v ON_ERROR_STOP=1 -h "$socket" "$@"
)

wait_for() {
  local label=$1 deadline=$((SECONDS + $2))
  shift 2
  until "$@" >/dev/null 2>&1; do
    (( SECONDS < deadline )) || fail "Readiness timed out: $label"
    sleep 1
  done
}
