#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
source /opt/deployment/common.sh

restore_key=
case "${1:-}" in
  '') ;;
  restore) [[ $# == 2 && $2 =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || fail 'Usage: start.sh restore YYYY-MM-DD'
    restore_key=$2 ;;
  *) fail 'Usage: start.sh [restore YYYY-MM-DD]' ;;
esac

[[ $(id -u) == 0 ]] || fail 'The launcher requires root to prepare the volume and launch dedicated service users'
[[ ${PORT:-3000} == 3000 ]] || fail 'Set the Altare container port to 3000'

export NODE_ENV=production ZONA_LOCAL_DATABASE=1
export NINE_ROUTER_BASE_URL=http://127.0.0.1:20128/v1
export INFERENCE_CONCURRENCY=${INFERENCE_CONCURRENCY:-8}
export DOCUMENT_CONCURRENCY=${DOCUMENT_CONCURRENCY:-1}
export PAYMENTS_ENABLED=${PAYMENTS_ENABLED:-false}
export DATABASE_URL=postgresql://zona_app:validation@127.0.0.1:5432/zonallm
app_settings='NODE_ENV ZONA_LOCAL_DATABASE DATABASE_URL APP_URL BETTER_AUTH_URL BETTER_AUTH_SECRET ADMIN_EMAILS GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET NINE_ROUTER_BASE_URL NINE_ROUTER_API_KEY R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BUCKET_NAME R2_PUBLIC_URL TAVILY_API_KEY INFERENCE_CONCURRENCY DOCUMENT_CONCURRENCY GENERATION_TIMEOUT_MS DOCUMENT_TIMEOUT_MS EMBEDDING_MODEL EMBEDDING_BASE_URL EMBEDDING_API_KEY PAYMENTS_ENABLED MIDTRANS_IS_PRODUCTION MIDTRANS_SERVER_KEY MIDTRANS_CLIENT_KEY MIDTRANS_SIGNATURE_SECRET_KEY LANGFUSE_BASE_URL LANGFUSE_PUBLIC_KEY LANGFUSE_SECRET_KEY EXA_API_KEY RATE_LIMIT_CHAT_PER_MINUTE RATE_LIMIT_COMPARE_PER_MINUTE RATE_LIMIT_UPLOAD_PER_MINUTE RATE_LIMIT_SEARCH_PER_MINUTE'
app_host=$(NINE_ROUTER_API_KEY=validation "$deploy/drop-user" zona bun --no-env-file "$deploy/config.js") ||
  fail 'Runtime configuration validation failed'

for path in /data "$runtime" "$postgres_data" "$router_data" "$staging" "$runtime/app" "$runtime/app/tmp" "$runtime/router-tmp" "$socket" "$runtime/proxy"; do
  [[ ! -L $path ]] || fail "Unexpected symlink: $path"
done
install -d -m 0711 /data "$runtime"
exec 9>"$runtime/instance.lock"
flock -n 9 || fail 'Another instance owns this data folder'
install -d -m 0700 -o postgres -g postgres "$postgres_data" "$socket"
install -d -m 0700 -o router -g router "$router_data" "$runtime/router-tmp"
install -d -m 0700 -o zona -g zona "$runtime/app" "$runtime/app/tmp"
install -d -m 0700 -o ingress -g ingress "$runtime/proxy"
install -d -m 0700 -o tunnel -g tunnel "$runtime/tunnel"
install -d -m 0711 "$staging"

[[ ! -e $runtime/restore-in-progress ]] || fail 'Interrupted restore. Keep this data folder and retry on a fresh recovery volume'
if [[ -n $restore_key ]]; then
  [[ ${BACKUP_ENABLED:-true} == true ]] || fail 'Configure backup R2 access for restore'
  [[ -z $(ls -A "$postgres_data") && -z $(ls -A "$router_data") && ! -e $runtime/app/router-key ]] ||
    fail 'Restore requires an empty recovery volume'
  touch "$runtime/restore-in-progress"
fi

pg_pid= app_pid= router_pid= proxy_pid= tunnel_pid= backup_pid= task_pid=
stop_group() { [[ -z $1 ]] || kill -TERM -- "-$1" 2>/dev/null || true; }

stop_process() {
  [[ -z $1 ]] && return 0
  kill "-$2" "$1" 2>/dev/null || true
}

join_process() {
  local pid=$1 deadline=$((SECONDS + $2))
  [[ -z $pid ]] && return 0
  while kill -0 "$pid" 2>/dev/null && (( SECONDS < deadline )); do sleep 0.2; done
  if kill -0 "$pid" 2>/dev/null; then
    log 'Shutdown deadline exceeded for a service'
    kill -KILL "$pid" 2>/dev/null || true
  fi
  wait "$pid" 2>/dev/null || true
}

shutdown() {
  local status=$?
  trap - EXIT
  trap '' TERM INT
  log 'Stopping services'
  stop_group "$task_pid"
  stop_group "$backup_pid"
  stop_process "$tunnel_pid" TERM
  stop_process "$proxy_pid" QUIT
  join_process "$tunnel_pid" 5
  join_process "$proxy_pid" 9
  stop_process "$app_pid" TERM
  stop_process "$router_pid" TERM
  join_process "$app_pid" 5
  join_process "$router_pid" 5
  stop_process "$pg_pid" INT
  join_process "$pg_pid" 22
  exit "$status"
}
trap shutdown EXIT
trap 'exit 0' TERM INT

step() {
  setsid timeout --kill-after=3s "$@" 9>&- &
  task_pid=$!
  wait "$task_pid" || fail 'A startup task failed; see the preceding diagnostic'
  task_pid=
}

if [[ -z $(ls -A "$postgres_data") ]]; then
  step 90s "$deploy/drop-user" postgres \
    env -i PATH="$PATH" initdb -D "$postgres_data" --auth-local=trust --auth-host=scram-sha-256 \
    --locale=C.UTF-8 --encoding=UTF8 --data-checksums
elif [[ ! -f $postgres_data/PG_VERSION || $(<"$postgres_data/PG_VERSION") != 17 || ! -f $postgres_data/global/pg_control ]]; then
  fail 'Invalid PostgreSQL 17 data directory. Preserve it and investigate before retrying'
fi

as_user postgres '' postgres -D "$postgres_data" -c "config_file=$deploy/postgres.conf" -c "hba_file=$deploy/pg_hba.conf" &
pg_pid=$!
wait_for PostgreSQL 60 db_admin -d postgres -Atc 'select 1'
db_admin -d postgres >/dev/null <<'SQL'
SELECT 'CREATE ROLE zona_owner NOLOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'zona_owner') \gexec
SELECT 'CREATE ROLE zona_app LOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'zona_app') \gexec
SELECT 'CREATE DATABASE zonallm OWNER zona_owner' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'zonallm') \gexec
REVOKE ALL ON DATABASE zonallm FROM PUBLIC;
GRANT CONNECT ON DATABASE zonallm TO zona_app;
SQL

if [[ -n $restore_key ]]; then
  step 420s "$deploy/backup.sh" restore "$restore_key"
fi

password=$(openssl rand -hex 32)
printf "ALTER ROLE zona_app PASSWORD '%s';\n" "$password" | db_admin -d zonallm >/dev/null
export DATABASE_URL="postgresql://zona_app:$password@127.0.0.1:5432/zonallm"
unset password
step 300s "$deploy/drop-user" postgres \
  env -i PATH="$PATH" bun --no-env-file "$deploy/database.js"
db_admin -d zonallm >/dev/null <<'SQL'
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO zona_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO zona_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO zona_app;
SQL
(as_user zona "$app_settings" timeout 90s bun --no-env-file "$deploy/catalog-cli.js" bootstrap "$deploy/model-catalog.bootstrap.json")

(
  cd /opt/9router
  export PORT=20129 HOSTNAME=127.0.0.1 DATA_DIR="$router_data"
  export INITIAL_PASSWORD="$ROUTER_INITIAL_PASSWORD" AUTH_COOKIE_SECURE=true
  export JWT_SECRET="$ROUTER_SECRET" API_KEY_SECRET="$ROUTER_SECRET" MACHINE_ID_SALT="$ROUTER_SECRET"
  export NEXT_TELEMETRY_DISABLED=1 ENABLE_REQUEST_LOGS=false REQUIRE_API_KEY=true
  as_user router 'NODE_ENV PORT HOSTNAME DATA_DIR INITIAL_PASSWORD AUTH_COOKIE_SECURE JWT_SECRET API_KEY_SECRET MACHINE_ID_SALT NEXT_TELEMETRY_DISABLED ENABLE_REQUEST_LOGS REQUIRE_API_KEY NODE_EXTRA_CA_CERTS' \
    node --max-old-space-size=640 custom-server.js
) &
router_pid=$!
wait_for 9Router 60 curl -fsS --max-time 2 http://127.0.0.1:20129/api/health
(as_user zona 'ROUTER_INITIAL_PASSWORD NINE_ROUTER_API_KEY' timeout 55s bun --no-env-file "$deploy/gateway.js")
export NINE_ROUTER_API_KEY
NINE_ROUTER_API_KEY=$(<"$runtime/app/router-key")

export NITRO_HOST=127.0.0.1 NITRO_PORT=3001
as_user zona "$app_settings NITRO_HOST NITRO_PORT" bun --no-env-file .output/server/index.mjs &
app_pid=$!
wait_for ZonaLLM 60 curl -fsS --max-time 2 http://127.0.0.1:3001/readyz

proxy_config=$runtime/proxy/nginx.conf
sed -e "s/__APP_HOST__/$app_host/g" -e "s/__ROUTER_HOST__/$ROUTER_HOSTNAME/g" "$deploy/nginx.conf" > "$proxy_config"
printf 'admin:%s\n' "$(printf '%s\n' "$ROUTER_EDGE_PASSWORD" | openssl passwd -6 -stdin)" > "$runtime/proxy/dashboard.htpasswd"
chown ingress:ingress "$proxy_config" "$runtime/proxy/dashboard.htpasswd"
as_user ingress '' nginx -c "$proxy_config" -g 'daemon off;' &
proxy_pid=$!
wait_for ingress 20 "$deploy/health.sh"

if [[ -n $restore_key ]]; then
  rm "$runtime/restore-in-progress"
  log 'Isolated recovery completed'
fi
if [[ -z $restore_key && ${BACKUP_ENABLED:-true} == true ]]; then
  setsid "$deploy/backup.sh" schedule 9>&- &
  backup_pid=$!
fi

if [[ -n ${TUNNEL_TOKEN:-} ]]; then
  (
    max_retries=3 retry_delay=5
    for ((i=1; i<=max_retries; i++)); do
      as_user tunnel 'TUNNEL_TOKEN' cloudflared tunnel --no-autoupdate \
        --protocol http2 --edge-ip-version 4 run 9>&-
      rc=$?
      (( i < max_retries )) || break
      log "cloudflared exited (code $rc), retry $i/$max_retries in ${retry_delay}s"
      sleep "$retry_delay"
      (( retry_delay *= 2 ))
      [[ $retry_delay -gt 60 ]] && retry_delay=60
    done
    log 'cloudflared retries exhausted; tunnel inactive'
  ) &
  tunnel_pid=$!
else
  log 'TUNNEL_TOKEN not set; cloudflared skipped; tunnel inactive until S2.4'
fi

log 'Combined container ready'
finished=
services=("$pg_pid" "$router_pid" "$app_pid" "$proxy_pid")
[[ -z $backup_pid ]] || services+=("$backup_pid")
[[ -z $tunnel_pid ]] || log "cloudflared tunnel PID $tunnel_pid (supervised independently)"
wait -n -p finished "${services[@]}" || true
fail "A supervised service stopped (PID ${finished:-unknown}). Restart using the platform."
