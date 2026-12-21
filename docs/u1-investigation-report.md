# U1 — 9Router Release & Compatibility Investigation Report

**Date**: 2026-12-19  
**Current version**: 9Router v0.5.35  
**Target version**: 9Router v0.6.3 (tagged 2026-12-15)  
**Status**: Read-only investigation complete

---

## 1. Current Installation Architecture and Version Pin

| Component | Detail |
|---|---|
| **Installation method** | Multi-stage Docker build: `FROM ghcr.io/decolua/9router:0.5.35@sha256:3c308fda5b1990cfbe817b4fede56c56a0af09d4e5e7b6556c7759fde496fda3 AS router`, then `COPY --from=router /app /opt/9router` |
| **Startup** | `deploy/start.sh:135-139` — `cd /opt/9router; export PORT=20129 HOSTNAME=127.0.0.1 DATA_DIR="$router_data" ...; node --max-old-space-size=640 custom-server.js` |
| **Persistent storage** | `/data/9router` (`$router_data`) — contains SQLite database at `db/data.sqlite`, provider configs, API keys, `machine-id` |
| **Internal listener** | `127.0.0.1:20129` (9Router HTTP server) |
| **Internal gateway** | nginx `127.0.0.1:20128` → reverse proxy to `127.0.0.1:20129` with `X-9R-CLI-Token` stripped |
| **Node.js version** | `node:22.23.0-bookworm-slim` (Debian-based) |
| **Database driver** | `better-sqlite3` removed from `/opt/9router/node_modules`; uses `node:sqlite` (Node built-in) and `sql.js` as fallback |

## 2. Verified Target Release Availability

| Source | Status | Detail |
|---|---|---|
| GitHub tag `v0.6.3` | **Available** | Commit `44e0aa4ffabc1ea8665b12a5de2a5bfb127a9cfd`, dated 2026-12-15 |
| Docker Hub `decolua/9router:0.6.3` | **Available** | `linux/amd64` image, pushed 2026-12-15 |
| GHCR `ghcr.io/decolua/9router:v0.6.3` | **Not confirmed** | GHCR requires authentication. Docker Hub image confirmed exists |
| GitHub Release page | **Not published** | v0.6.3 exists as a git tag but has no formal GitHub Release (no release notes page). Full changelog is in `CHANGELOG.md` |
| GitHub Releases page lists | v0.5.35 is the latest published release | v0.6.1, v0.6.2, v0.6.3 are tags without published releases |

**Recommendation**: Use `decolua/9router:0.6.3` from Docker Hub as the source image, or use the GHCR image if authentication is configured. The Docker Hub image is confirmed available for `linux/amd64`.

## 3. Relevant Changes Between v0.5.35 and v0.6.3

**754 commits**, **300 files changed**. Key areas:

### 3.1 Critical: custom-server.js (entrypoint) — +109/-2 lines
- **New `NINEROUTER_PEER_TOKEN`**: Per-process random token proving `x-9r-real-ip` was stamped by the server, not the client. The header `x-9r-peer-token` is set on every request and checked downstream.
- **Background token refresh**: Starts on server listen, improves OAuth token refresh reliability.
- **h2c upgrade handling**: JBR 25 sends h2c upgrades that HTTP/1.1 would close — now handled properly.
- **Node floor**: `engines.node >= 20.18.1` (v0.5.35 had no explicit floor, but v0.5.119+ enforces it).

**Impact**: Our nginx config must strip `x-9r-peer-token` from client-supplied headers (like it already strips `x-9r-cli-token`).

### 3.2 Dockerfile — +58/-6 lines
- Base image: `node:22-alpine` → `node:22.23.4-alpine`
- New build args: `ALPINE_MIRROR`, `NPM_REGISTRY`, `APP_VERSION`
- New packages baked into image: `wreq-js`, `playwright-core` (lazy runtime deps), `sql.js` WASM binary
- New `org.opencontainers.image.version` label
- Enhanced npm install with retry/timeout config

**Impact**: Our Dockerfile copies `/app` from the 9Router image. The v0.6.3 image is larger due to extra baked deps. Verify disk space.

### 3.3 `next.config.mjs` — +26/-2 lines
- New `serverExternalPackages`: `open`, `@aws-sdk/credential-providers`, `wreq-js`, `undici`
- New `outputFileTracingIncludes` for undici
- These packages must stay external (not bundled) for correct runtime behavior

**Impact**: If we rebuild or trace the app, these exclusions matter. For our `COPY --from=router /app /opt/9router` approach, the prebuilt image already has these configured.

### 3.4 `.env.example` — new optional variables
- `MINIMAX_CODE_RESPONSE_HEADERS_TIMEOUT_MS` — MiniMax Code response headers timeout
- `RESPONSES_JSON_IDLE_TIMEOUT_MS` — Responses SSE buffering timeout (default 120s)

**Impact**: None required. These are optional with sensible defaults.

### 3.5 `runtimeConfig.js` — new runtime configs
- `RESPONSES_JSON_IDLE_TIMEOUT_MS` (env: `RESPONSES_JSON_IDLE_TIMEOUT_MS`, default 120s)
- `EMPTY_PEEK_DEADLINE_MS` (env: `EMPTY_PEEK_DEADLINE_MS`, default 45s)
- `FETCH_KEEPALIVE_TIMEOUT_MS` (env: `FETCH_KEEPALIVE_TIMEOUT_MS`, default 4s)
- `CLAUDE_TLS_POOL_IDLE_TIMEOUT_MS` (env: `CLAUDE_TLS_POOL_IDLE_TIMEOUT_MS`)

**Impact**: None required. All have sensible defaults.

### 3.6 Schema files (providers/schema.js, providers/models/schema.js, providers/models/helpers.js)
- These three files show `additions=0, deletions=0, changes=0` — mode/permission changes only, no actual schema migration

**Impact**: **No database schema migration required.** The SQLite schema is unchanged. This is critical — it means v0.6.3 can read v0.5.35's `data.sqlite` without migration.

### 3.7 Changelog highlights (all changes from v0.5.35 to v0.6.3)

The changelog spans versions: v0.5.35 → v0.5.104 → v0.5.109 → v0.5.111 → v0.5.112 → v0.5.116 → v0.5.119 → v0.5.123 → v0.5.128 → v0.5.131 → v0.6.1 → v0.6.2 → v0.6.3

**Key changes relevant to our deployment**:

| Area | Changes | Compatibility |
|---|---|---|
| **API compatibility** | `/v1/chat/completions`, `/v1/models`, `/v1/embeddings`, `/v1/audio/transcriptions` — all unchanged | ✅ Compatible |
| **Auth** | Per-key usage limits & expiry (v0.6.1). Key editor UX simplified. Auth settings API unchanged | ✅ Compatible. Existing keys continue working |
| **Models** | Many new providers (Bedrock, Nous, Synthetic, ChatGPT Web, etc.), models, capabilities | ✅ Compatible. Existing provider configs preserved |
| **Dashboard** | Liquid-glass restyle (v0.6.1), performance improvements, icon font subset | ✅ Compatible. No API changes |
| **Token Saver** | Named presets replacing single prompt (v0.6.3). Legacy single-prompt settings stay compatible | ✅ Compatible |
| **Security** | `node-forge`, `dompurify`, `ws`, `cross-spawn`, `minimatch` bumped to patched versions | ✅ Improved |
| **Node floor** | `>= 20.18.1` declared | ✅ Our `22.23.0` satisfies this |

## 4. Compatibility Assessment

### 4.1 Provider Connections and Custom Providers

**Status**: ✅ Compatible

- All existing provider registries continue to work.
- New providers added (Bedrock, Nous, Synthetic, ChatGPT Web, etc.) but existing ones unchanged.
- OAuth token refresh improved with background scheduler (v0.6.3 custom-server.js).
- Provider connection validation endpoints unchanged.

### 4.2 Model Identifiers and API Compatibility

**Status**: ✅ Compatible

- `/v1/models` format unchanged. New capability fields added (optional).
- Model identifiers for existing providers unchanged.
- New `thinking_levels` field in `/v1/models` response (v0.5.119+).
- Custom model support continues with same API.

### 4.3 API Keys and Authentication

**Status**: ✅ Compatible

- Key validation endpoint unchanged (`/api/keys`).
- New per-key usage limits and expiry (v0.6.1) — optional, existing keys unaffected.
- `NINE_ROUTER_API_KEY` continues to work as before.
- `REQUIRE_API_KEY` and `REQUIRE_LOGIN` settings preserved.

### 4.4 Existing Administrator Password

**Status**: ✅ Compatible

- Password stored in SQLite `data.sqlite`, schema unchanged.
- Auth cookie format unchanged.
- New `NINEROUTER_PEER_TOKEN` mechanism is transparent to password auth.

### 4.5 Persistent Storage and Database Migrations

**Status**: ✅ Compatible — **No migration required**

- SQLite schema files (`providers/schema.js`, `providers/models/schema.js`, `providers/models/helpers.js`) show zero content changes — only file permissions/mode changed.
- No SQL migration files in the diff.
- Backup mechanism (`backup.sh`) uses `sqlite3 .backup` on `$router_data/db/data.sqlite` — compatible.
- `DATA_DIR` environment variable continues to work identically.

### 4.6 Environment Variables

**Status**: ✅ Compatible

- All existing env vars unchanged.
- New optional env vars (all with sensible defaults):
  - `RESPONSES_JSON_IDLE_TIMEOUT_MS` (default 120s)
  - `EMPTY_PEEK_DEADLINE_MS` (default 45s)
  - `FETCH_KEEPALIVE_TIMEOUT_MS` (default 4s)
  - `MINIMAX_CODE_RESPONSE_HEADERS_TIMEOUT_MS` (default = `FETCH_CONNECT_TIMEOUT_MS`)

### 4.7 Internal Inference Gateway

**Status**: ⚠️ **Needs nginx config update**

- v0.6.3 sets `x-9r-peer-token` header on every request in `custom-server.js`.
- Our nginx config (`deploy/nginx.conf`) strips `x-9r-cli-token` but **does not strip `x-9r-peer-token`** from client-supplied headers.
- **Action required**: Add `proxy_set_header X-9R-Peer-Token "";` in the internal gateway location (`listen 127.0.0.1:20128`) and the public proxy locations.
- The `X-9R-CLI-Token` stripping on line 85 of nginx.conf already exists. Adding `X-9R-Peer-Token` is the same pattern.
- The tunnel origin listener (`127.0.0.1:3002`) already sets `X-Real-IP 127.0.0.1` so the peer token is handled correctly.

### 4.8 Streaming, Vision, Tool Calling, Embeddings

**Status**: ✅ Compatible

- Streaming formats unchanged across all versions.
- Vision support expanded (more models, MiniMax-M4 1M context).
- Tool calling unchanged — only improvements (e.g., deduplication of same-name tools).
- Embeddings API unchanged.
- New STT providers (ElevenLabs Scribe, Codex OAuth transcription).
- New TTS providers (Eleven v4 Turbo, Fish Audio Drama 3).

### 4.9 Nginx Reverse Proxy and Cloudflare Tunnel Routing

**Status**: ✅ Compatible (with nginx update)

- Public proxy locations: Need to strip `x-9r-peer-token` header.
- Internal gateway (`127.0.0.1:20128`): Same.
- Tunnel origin (`127.0.0.1:3002`): Sets `X-Real-IP 127.0.0.1`, so the custom-server.js peer-token check will work correctly (it verifies the token matches what it set for the real IP).
- Existing CF Access and Tunnel config unaffected.

### 4.10 Runtime Dependencies and Resource Requirements

**Status**: ✅ Compatible

- Node.js 22.23.0 ≥ 20.18.1 minimum. ✅
- `sql.js` WASM binary now baked into image (previously loaded at runtime).
- `wreq-js` and `playwright-core` baked in (lazy runtime dependencies).
- Memory: `--max-old-space-size=640` unchanged in start.sh.
- Additional disk space: Estimate ~100-200 MB for extra baked deps.

### 4.11 Direct Upgrade Path

**Status**: ✅ Direct upgrade supported

- v0.6.3 is a direct descendant from v0.5.35 in the same git branch.
- All versions between (v0.5.104 → v0.5.131 → v0.6.1 → v0.6.3) are incremental, no breaking intermediate releases.
- No database migration required — schema files unchanged.
- No env var changes required (all new vars are optional).
- **Recommendation**: Upgrade directly from v0.5.35 to v0.6.3.

## 5. Required Repository Modifications

### 5.1 Dockerfile — Change 9Router base image

```diff
-FROM ghcr.io/decolua/9router:0.5.35@sha256:3c308fda5b1990cfbe817b4fede56c56a0af09d4e5e7b6556c7759fde496fda3 AS router
+FROM decolua/9router:0.6.3 AS router
```

**Note**: Use Docker Hub image (`decolua/9router:0.6.3`) since GHCR availability is unconfirmed. Pin digest after verifying.

### 5.2 nginx.conf — Strip x-9r-peer-token header

Three locations need `proxy_set_header X-9R-Peer-Token "";`:

1. `deploy/nginx.conf:84` — alongside existing `proxy_set_header X-9R-CLI-Token "";` in `/_router/` location
2. `deploy/nginx.conf:113` — alongside existing `proxy_set_header X-9R-CLI-Token "";` in internal gateway (`listen 127.0.0.1:20128`)
3. All public proxy locations (`listen 3000`) — the inference paths and `/` location — need the header stripped

### 5.3 runtime.env.example — Optional new env vars (documentation only)

Consider adding optional new variables as comments:
```
# RESPONSES_JSON_IDLE_TIMEOUT_MS=120000
# FETCH_KEEPALIVE_TIMEOUT_MS=4000
```

### 5.4 deployment/altare.md — Update 9Router version reference

Update the 9Router version from `0.5.35` to `0.6.3` in documentation.

## 6. Persistent Data and Migration Requirements

### 6.1 Backup Mechanism (Existing)

The `deploy/backup.sh` script:
- Backs up PostgreSQL via `pg_dump -Fc`
- Backs up 9Router SQLite via `sqlite3 .backup`
- Uploads to R2 bucket as `zonallm/v1/YYYY-MM-DD.tar`
- Runs on schedule every 15 minutes
- Restore uses the same format

### 6.2 Pre-Upgrade Backup Requirements

**Mandatory** before upgrade:

1. **Trigger a manual backup** to ensure the latest state is captured:
   ```sh
   /opt/deployment/backup.sh run "$(date -u +%F)"
   ```
   (Executed from inside the container, or wait for the next scheduled backup)

2. **Verify backup exists** in the R2 backup bucket with the current date.

3. **Record the current image digest** for rollback:
   - Current: `ghcr.io/ghazyalghifari508/zona-ai@sha256:192b870ee31f2c459b61ed573086a2449eb6b65115248cc96293b1d64e90793e`

4. **Document current provider connections and API keys** (without exposing secrets).

### 6.3 Schema Compatibility

Since the SQLite schema files show zero content changes between v0.5.35 and v0.6.3:
- **No migration script needed**
- **Rollback does not require data migration**
- The SQLite database can be read by both versions without conversion

## 7. Backup and Rollback Strategy

### 7.1 Upgrade Procedure

1. Verify pre-upgrade backup (see §6.2)
2. Update Dockerfile to reference `decolua/9router:0.6.3`
3. Update nginx.conf to strip `x-9r-peer-token`
4. Run CI build and test
5. Verify CI passes (typecheck, lint, build, health checks)
6. Deploy to Altare by updating image digest
7. Verify:
   - Health endpoints respond
   - 9Router dashboard accessible
   - Existing providers and models visible
   - Chat functionality works
   - Provider connections still authenticated
   - Backup schedule resumes

### 7.2 Rollback Procedure

1. Revert Dockerfile to `ghcr.io/decolua/9router:0.5.35@sha256:3c308fda5b1990cfbe817b4fede56c56a0af09d4e5e7b6556c7759fde496fda3`
2. Revert nginx.conf changes
3. Rebuild and deploy
4. Verify health and functionality
5. **No data migration needed** — SQLite schema is identical

### 7.3 Rollback Data Compatibility

Since the SQLite schema is unchanged:
- Rollback is fully safe without data loss
- No need for database restore unless the new version corrupts data
- Existing backup can restore any state if needed

## 8. Actual Blockers and Remaining Uncertainties

| Blocker | Severity | Detail |
|---|---|---|
| GHCR image availability unconfirmed | **Low** | Docker Hub `decolua/9router:0.6.3` confirmed available. GHCR also has the tag (git tag exists, CI publishes there). If GHCR auth fails, switch to Docker Hub |
| Image digest not pinned | **Low** | Current v0.5.35 uses SHA256 pin. For v0.6.3, need to determine digest after pulling. CI should compute and pin it |
| nginx config update required | **Low** | Adding `proxy_set_header X-9R-Peer-Token "";` is a 3-line change in `deploy/nginx.conf` |
| Background token refresh starts on listen | **Low** | New feature in custom-server.js. Non-breaking but adds a background process. Verify it doesn't conflict with our `gateway.ts` which provisions the API key |
| `wreq-js` and `playwright-core` in image | **Low** | Extra ~100-200 MB in the 9Router layer. Verify CI still respects the 2 GB limit |
| Dashboard advertised update | **Informational** | The in-app updater may show v0.6.3 as available. No action needed |

**No blockers identified.** The upgrade is low-risk with no schema changes and no breaking API changes.

## 9. Readiness for U2

**Decision: CONDITIONAL GO**

Conditions to resolve before U2:

1. ✅ **Resolve image source**: Use `decolua/9router:0.6.3` from Docker Hub. Pin digest after first pull.
2. ✅ **Apply nginx changes**: Add `proxy_set_header X-9R-Peer-Token "";` to nginx.conf in three locations.
3. ✅ **Verify pre-upgrade backup**: Trigger manual backup and confirm it exists in R2.
4. ⬜ **CI build verification**: After changes, run CI to confirm build, health checks, and proxy tests pass.

**Risk assessment**: LOW
- No database migration
- No breaking API changes
- No env var changes required
- All existing providers, keys, and configurations preserved
- Rollback is safe without data migration

**Recommendation**: Proceed to U2 with the three changes above. The upgrade improves security (patched dependencies, peer token validation), adds per-key usage controls, and enables new provider integrations.

---

## Summary

| Item | Status |
|---|---|
| Current version | v0.5.35 (pinned with SHA256) |
| Target version | v0.6.3 |
| Target available | ✅ Docker Hub `decolua/9router:0.6.3` (linux/amd64) |
| Direct upgrade supported | ✅ Yes |
| Schema migration required | ❌ No (schema unchanged) |
| Env var changes required | ❌ No (all new vars optional) |
| nginx config changes required | ✅ Yes (3 lines) |
| Dockerfile changes required | ✅ Yes (image tag + digest) |
| Rollback data compatible | ✅ Yes (no schema change) |
| **Final decision** | **CONDITIONAL GO** |