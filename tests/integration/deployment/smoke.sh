#!/usr/bin/env bash
set -Eeuo pipefail
image=${1:?Image required}
root=$(pwd)
work=$(mktemp -d)
fixture=zona-fixture
app=zona-smoke
network=zona-smoke
original=zona-smoke-data
recovery=zona-smoke-restore
broken=zona-smoke-invalid
mock_account=00000000000000000000000000000000
mock_domain=$mock_account.r2.cloudflarestorage.com

[[ $(docker image inspect -f '{{json .Config.ExposedPorts}}' "$image") == '{"3000/tcp":{}}' ]]
[[ $(docker image inspect -f '{{json .Config.Volumes}}' "$image") == null ]]

cleanup() {
  local result=$?
  if ((result)); then
    docker logs "$app" 2>&1 | tail -100 || true
    docker logs "$fixture" 2>&1 | tail -30 || true
  fi
  docker rm -f "$app" "$fixture" >/dev/null 2>&1 || true
  docker volume rm "$original" "$recovery" "$broken" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
trap 'printf "Container smoke failed at line %s\n" "$LINENO" >&2' ERR

secret() { openssl rand -hex 32; }
edge=$(secret)
password=$(secret)
cat > "$work/runtime.env" <<EOF
APP_URL=https://app.example.test
BETTER_AUTH_URL=https://app.example.test
BETTER_AUTH_SECRET=$(openssl rand -base64 48)
ADMIN_EMAILS=admin@example.test
GOOGLE_CLIENT_ID=ci-fixture.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=isolated-ci-fixture
TAVILY_API_KEY=tvly-isolated-fixture
ROUTER_HOSTNAME=router.app.example.test
ROUTER_INITIAL_PASSWORD=$password
ROUTER_EDGE_PASSWORD=$edge
ROUTER_SECRET=$(secret)
R2_ACCOUNT_ID=$mock_account
R2_BUCKET_NAME=attachments-smoke
R2_ACCESS_KEY_ID=attachment-fixture
R2_SECRET_ACCESS_KEY=attachment-fixture-secret
BACKUP_R2_BUCKET=backup-smoke
BACKUP_R2_ACCESS_KEY_ID=backup-fixture
BACKUP_R2_SECRET_ACCESS_KEY=backup-fixture-secret
BACKUP_RETENTION=1
NODE_EXTRA_CA_CERTS=/fixture/tls.crt
EOF
printf '::add-mask::%s\n' "$password" "$edge"
cp tests/integration/deployment/fixture.py "$work/"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$mock_domain" \
  -addext "subjectAltName=DNS:$mock_domain" -addext "basicConstraints=critical,CA:TRUE" \
  -keyout "$work/tls.key" -out "$work/tls.crt" 2>/dev/null
docker network create --internal "$network" >/dev/null
docker run -d --name "$fixture" --network "$network" --network-alias "$mock_domain" \
  -v "$work:/fixture:ro" python:3.13-alpine@sha256:b47659d21a60135f52f162f9a9234784dcef99bdbaf6cd57c8486bfd0eddb29d \
  python /fixture/fixture.py >/dev/null

start() {
  local volume=$1
  shift
  docker run -d --name "$app" --network "$network" --memory 4g --cpus 1.25 --stop-timeout 45 \
    --log-opt max-size=5m --log-opt max-file=2 -v "$volume:/data" -v "$work/tls.crt:/fixture/tls.crt:ro" \
    --env-file "$work/runtime.env" "$image" "$@" >/dev/null
}

until_ready() {
  for probe in {1..120}; do
    [[ $(docker inspect -f '{{.State.Running}}' "$app") == true ]]
    if docker exec "$app" /opt/deployment/health.sh; then return 0; fi
    sleep 1
  done
  return 1
}

sql() {
  docker exec -u postgres "$app" psql -w -XAtq -v ON_ERROR_STOP=1 -h /data/runtime/postgres -d zonallm -c "$1"
}

http() { docker exec "$app" curl -sS --max-time 12 "$@"; }
status() { http -o /dev/null -w '%{http_code}' "$@"; }
web=http://127.0.0.1:3000
zona='Host: app.example.test'
router='Host: router.app.example.test'

verify_http() {
  [[ $(status -H "$zona" "$web/healthz") == 200 ]]
  [[ $(status -H "$zona" "$web/readyz") == 200 ]]
  [[ $(status -H "$zona" "$web/") == 200 ]]
  [[ $(status -H 'Host: untrusted.example' -H "$router" "$web/") =~ ^(400|421)$ ]]
  [[ $(status -H 'Host: untrusted.example' -H 'X-Forwarded-Host: app.example.test' "$web/") == 421 ]]
  [[ $(status -H "$router" "$web/") == 403 ]]
  # Direct-origin dashboard access is blocked by design (S2.4).
  # Dashboard is only accessible through Cloudflare Tunnel on :3002.
  # /api/keys doesn't match the API regex so it falls through to location / → 403.
  [[ $(status -H "$router" "$web/api/keys") == 403 ]]
  # /v1/* routes match the API location regex which returns 404 for router hostname.
  [[ $(status -H "$router" "$web/v1/models") == 404 ]]
  [[ $(status http://127.0.0.1:20128/v1/models) == 401 ]]
  docker exec "$app" /opt/deployment/health.sh postgres
  docker exec "$app" /opt/deployment/health.sh router
}

start "$original"
until_ready
verify_http
[[ $(sql "SELECT current_setting('server_version_num')::int / 10000") == 17 ]]
[[ $(sql "SELECT count(*) FROM pg_extension WHERE extname IN ('vector', 'pgcrypto')") == 2 ]]
[[ $(sql "SELECT am.amname FROM pg_class i JOIN pg_am am ON am.oid=i.relam WHERE i.relname='document_chunks_embedding_hnsw'") == hnsw ]]
[[ $(sql "SELECT vector_dims(array_fill(1::real, ARRAY[1536])::vector)") == 1536 ]]
[[ $(sql "SELECT count(*) FROM model_catalog") -gt 1 ]]
[[ $(sql "SELECT has_table_privilege('zona_app', 'model_catalog', 'INSERT') AND NOT has_schema_privilege('zona_app', 'public', 'CREATE')") == t ]]
[[ $(sql "SELECT count(*) FROM drizzle.__drizzle_migrations") -eq $(jq '.entries | length' src/lib/db/migrations/meta/_journal.json) ]]

docker exec "$app" bun --no-env-file -e '
  import assert from "node:assert/strict"
  const rows = (await Bun.file("/proc/net/tcp").text()).split("\n").slice(1).filter(Boolean).map(row => row.trim().split(/\s+/))
  for (const port of [5432, 20128, 20129, 3001]) {
    const listeners = rows.filter(row => row[3] === "0A" && parseInt(row[1].split(":")[1], 16) === port)
    assert.equal(listeners.length, 1)
    assert.equal(listeners[0][1].split(":")[0], "0100007F")
  }
'
sql "UPDATE model_catalog SET display_name='D4 persistence marker' WHERE id='auto'" >/dev/null
docker exec "$app" bun --no-env-file -e '
  import assert from "node:assert/strict"
  const origin = "http://127.0.0.1:20129"
  const headers = { "content-type": "application/json" }
  async function post(path, payload) {
    const response = await fetch(origin + path, { method: "POST", headers, body: JSON.stringify(payload) })
    assert.ok(response.ok, `${path}: ${response.status}`)
    return response
  }
  const login = await post("/api/auth/login", { password: process.env.ROUTER_INITIAL_PASSWORD })
  headers.cookie = login.headers.getSetCookie()[0].split(";")[0]
  await post("/api/keys", { name: "D4 persistence marker" })
  const baseUrl = `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/v1`
  const { node } = await (await post("/api/provider-nodes", { name: "CI embeddings", prefix: "ci-embed", type: "custom-embedding", baseUrl })).json()
  await post("/api/providers", { provider: node.id, apiKey: "isolated-provider-fixture", name: "CI embeddings", testStatus: "active" })
  const key = await Bun.file("/data/runtime/app/router-key").text()
  const response = await fetch("http://127.0.0.1:20128/v1/embeddings", {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: "ci-embed/test", input: ["disposable fixture"] }),
  })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).data[0].embedding.length, 1536)
'
router_marker() {
  docker exec -u router "$app" sqlite3 -readonly /data/9router/db/data.sqlite \
    "SELECT count(*) FROM apiKeys WHERE name='D4 persistence marker' AND isActive=1"
}
verify_data() {
  [[ $(sql "SELECT display_name FROM model_catalog WHERE id='auto'") == 'D4 persistence marker' ]]
  [[ $(router_marker) == 1 ]]
}
verify_data

day=$(date -u +%F)
for probe in {1..60}; do
  if docker exec "$app" test -f /data/runtime/backup-last-success; then break; fi
  if docker logs "$app" 2>&1 | grep -F 'Daily backup failed' >/dev/null; then exit 1; fi
  sleep 1
done
docker exec "$app" test -f /data/runtime/backup-last-success
docker exec "$fixture" touch /tmp/backup-bucket/2020-01-01.tar
docker exec "$app" /opt/deployment/backup.sh run "$day"
docker exec "$fixture" test ! -e /tmp/backup-bucket/2020-01-01.tar
[[ -z $(docker exec "$app" find /data/backup-staging -mindepth 1 -type d -print -quit) ]]

docker restart --time 45 "$app" >/dev/null
until_ready
verify_http
verify_data
docker stop --time 45 "$app" >/dev/null
[[ $(docker inspect -f '{{.State.ExitCode}}' "$app") == 0 ]]
docker logs "$app" 2>&1 | grep -F 'database system is shut down'
docker rm "$app" >/dev/null
start "$original"
until_ready
verify_data
docker stop --time 45 "$app" >/dev/null
docker rm "$app" >/dev/null

start "$recovery" /opt/deployment/start.sh restore "$day"
until_ready
verify_http
verify_data
docker stop --time 45 "$app" >/dev/null
docker rm "$app" >/dev/null

docker run --rm -v "$broken:/data" --entrypoint bash "$image" -c 'mkdir /data/postgres; echo preserve > /data/postgres/marker'
start "$broken"
[[ $(docker wait "$app") == 1 ]]
docker logs "$app" 2>&1 | grep -F 'Invalid PostgreSQL 17 data directory'
docker rm "$app" >/dev/null
docker run --rm -v "$broken:/data" --entrypoint bash "$image" -c 'test "$(cat /data/postgres/marker)" = preserve'

docker run --rm --network none --memory 4g --cpus 1.25 --entrypoint bash \
  -v "$root/tests/integration/deployment/proxy-fixture.js:/fixture/proxy-fixture.js:ro" "$image" -euc '
    mkdir -p /data/runtime/proxy
    sed -e "s/__APP_HOST__/app.example.test/g" -e "s/__ROUTER_HOST__/router.app.example.test/g" /opt/deployment/nginx.conf > /data/runtime/proxy/nginx.conf
    bun /fixture/proxy-fixture.js serve &
    nginx -c /data/runtime/proxy/nginx.conf -g "daemon off;" &
    for i in {1..10}; do
      if curl -fsS -o /dev/null -H "Host: app.example.test" http://127.0.0.1:3000/probe; then break; fi
      sleep .2
    done
    bun /fixture/proxy-fixture.js
  '

echo 'Combined image smoke passed under 4 GiB / 1.25 CPU'
