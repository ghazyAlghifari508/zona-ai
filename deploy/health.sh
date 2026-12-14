#!/usr/bin/env bash
set -euo pipefail
source /opt/deployment/common.sh
check_db() {
  PGCONNECT_TIMEOUT=2 as_user postgres PGCONNECT_TIMEOUT psql -w -XAtq -h "$socket" -d zonallm -c 'select 1' >/dev/null
}
check_router() { curl -fsS --max-time 2 http://127.0.0.1:20129/api/health >/dev/null; }

case "${1:-all}" in
  postgres) (check_db) ;;
  router) check_router ;;
  all)
    (check_db)
    check_router
    host=${APP_URL#https://}
    curl -fsS --max-time 2 -H "Host: ${host%/}" http://127.0.0.1:3000/readyz >/dev/null ;;
  *) exit 2 ;;
esac
