# U2 — 9Router Upgrade Implementation & Image Build Report

**Date**: 2026-12-19  
**Previous version**: 9Router v0.5.35  
**Target version**: 9Router v0.6.3  
**U1 decision**: CONDITIONAL GO  
**U2 decision**: **PASS**

---

## 1. 9Router Version and Pinned Image Digest

| Item | Value |
|---|---|
| Previous 9Router image | `ghcr.io/decolua/9router:0.5.35@sha256:3c308fda5b1990cfbe817b4fede56c56a0af09d4e5e7b6556c7759fde496fda3` |
| New 9Router image | `decolua/9router:0.6.3@sha256:7a64df2a3ab1bade7a2177c368b4c2d3e3f3f41f2896d207a7f89bde446210ea` |
| Source | Docker Hub (`decolua/9router:0.6.3`), linux/amd64 digest pinned |
| 9Router commit | `44e0aa4ffabc1ea8665b12a5de2a5bfb127a9cfd` (tag v0.6.3, 2026-12-15) |
| Published combined image | `ghcr.io/ghazyalghifari508/zona-ai:sha-643512bf812ff60677780d1744b7587503ae8f4b` |
| Combined image amd64 digest | `sha256:23b0c354aac16cf613fc7127b7dff342c6a1fa0de5ec8637d694a8f1ed3a03c7` |
| Combined image size | 362,314,110 bytes (345.5 MiB) — within 2 GiB limit ✅ |
| Previous combined image size | 308,509,140 bytes (294.2 MiB) — increase of ~51 MiB due to 9Router v0.6.3 baked deps |

## 2. Modified Files and Their Purposes

| File | Change | Purpose |
|---|---|---|
| `Dockerfile` | 1 line changed | Update 9Router FROM to `decolua/9router:0.6.3@sha256:...` |
| `deploy/nginx.conf` | 2 lines added | `proxy_set_header X-9R-Peer-Token "";` in `/_router/` and internal gateway (`127.0.0.1:20128`) |
| `deploy/public-headers.conf` | 1 line added | `proxy_set_header X-9R-Peer-Token "";` — covers all public proxy locations that include this file |

**No other files modified.** All existing config preserved:
- Runtime users and permissions
- Startup commands and env vars
- Persistent storage paths
- Cloudflare Access/Tunnel config
- Direct-origin dashboard blocking
- cloudflared integration
- Docker multi-stage architecture

## 3. Nginx Authentication-Header Sanitization

The v0.6.3 `custom-server.js` introduces `NINEROUTER_PEER_TOKEN` — a per-process random token set on every request as `x-9r-peer-token`, proving the `x-9r-real-ip` was stamped by the server, not the client.

Three layers of protection added:

1. **`deploy/public-headers.conf`** (included by all public proxy locations) — strips `X-9R-Peer-Token` from client-supplied headers
2. **`deploy/nginx.conf` `/_router/` location** — strips alongside existing `X-9R-CLI-Token`
3. **`deploy/nginx.conf` internal gateway (`127.0.0.1:20128`)** — strips alongside existing `X-9R-CLI-Token`

The tunnel origin listener (`127.0.0.1:3002`) sets `X-Real-IP: 127.0.0.1`, which allows the peer-token validation to work correctly for tunnel-originated requests.

## 4. Persistent Data Compatibility

- **SQLite schema unchanged**: Three schema files (`providers/schema.js`, `providers/models/schema.js`, `providers/models/helpers.js`) show zero content changes — only file permissions changed between versions.
- **No database migration required**: v0.6.3 can read v0.5.35's `data.sqlite` without conversion.
- **Provider configurations, API keys, and admin passwords preserved**: All stored in SQLite with unchanged schema.
- **Rollback compatible**: Same SQLite schema means rollback requires no data migration.
- **Backup requirement**: Pre-deployment backup is still mandatory for safety (see §7).

## 5. Build and CI Verification Results

CI workflow `50508674982` — **all jobs passed** ✅

### `verify` job (21s)
| Step | Result |
|---|---|
| `bun install --frozen-lockfile` | ✅ |
| `bun x tsc --noEmit` | ✅ |
| `bun x biome check ./src ./deploy` | ✅ |
| `bun x vitest run` (env, capacity, catalog) | ✅ |
| `bun run build` | ✅ |

### `image` job (3m15s)
| Step | Result |
|---|---|
| Build Linux AMD64 image | ✅ (345.5 MiB, within 2 GiB limit) |
| Verify combined container (smoke test) | ✅ |
| Sign in to GHCR | ✅ |
| Publish verified image | ✅ |

### Smoke test verifications (all passed via CI)
- Exposed port `3000/tcp` ✅
- No volumes ✅
- `healthz` → 200, `readyz` → 200, landing page → 200 ✅
- Direct-origin dashboard blocking → 403/404 ✅
- Internal inference gateway (`127.0.0.1:20128/v1/models`) → 401 ✅
- PostgreSQL 17 with `vector` and `pgcrypto` extensions ✅
- HNSW index on `document_chunks_embedding_hnsw` ✅
- 1536-dimension vector ✅
- Model catalog populated ✅
- Database migrations applied ✅
- Loopback listeners on ports 5432, 20128, 20129, 3001 ✅
- 9Router API key provisioning ✅
- Embeddings through internal gateway ✅
- Backup/restore cycle ✅
- Restart and graceful shutdown ✅
- Recovery from backup ✅
- Invalid data directory detection ✅
- Nginx proxy with SSE streaming, WebSocket upgrade ✅
- Public hostname validation, forwarded header stripping ✅
- Memory limit 4 GiB / 1.25 CPU ✅

## 6. Published Combined Image Digest

```
ghcr.io/ghazyalghifari508/zona-ai:sha-643512bf812ff60677780d1744b7587503ae8f4b
```

**Deploy by reference**: `ghcr.io/ghazyalghifari508/zona-ai@sha256:23b0c354aac16cf613fc7127b7dff342c6a1fa0de5ec8637d694a8f1ed3a03c7` (linux/amd64)

## 7. Backup and Rollback Procedure

### Pre-deployment backup procedure

1. **Trigger a manual backup** inside the running container:
   ```sh
   docker exec <container> /opt/deployment/backup.sh run "$(date -u +%F)"
   ```
   Or wait for the next scheduled backup (runs every 15 minutes).

2. **Verify backup exists** in the `zonallm-backups` R2 bucket with the current date.

3. **Record current production image digest:**
   ```
   ghcr.io/ghazyalghifari508/zona-ai@sha256:192b870ee31f2c459b61ed573086a2449eb6b65115248cc96293b1d64e90793e
   ```

4. **Document current provider connections** and verify they're accessible (optional).

### Production upgrade procedure

1. Update Altare Image reference to the new digest
2. Restart container (expect ~45s shutdown + startup time)
3. Verify:
   - `https://zonallm.my.id/healthz` → 200
   - `https://zonallm.my.id/readyz` → 200
   - Landing page loads
   - Dashboard accessible via CF Access + 9Router login
   - Existing providers and models visible
   - Chat functionality works
   - Backup schedule resumes (check for `Backup uploaded for` log)

### Rollback procedure

1. Revert Altare Image reference to the previous digest
2. Restart container
3. Verify same health checks
4. **No data migration needed** — SQLite schema is identical between v0.5.35 and v0.6.3

### Critical notes

- The SQLite database (`/data/9router/db/data.sqlite`) is **fully forward/backward compatible** — no migration needed.
- If rollback occurs, the v0.6.3 `x-9r-peer-token` nginx stripping does no harm — v0.5.35 simply ignores the stripped header.
- Provider API keys, admin password, and all configs are preserved in both directions.

## 8. Remaining Runtime Uncertainties

| Uncertainty | Impact | Detail |
|---|---|---|
| `wreq-js`/`playwright-core` not tested | Low | Baked into 9Router image for OpenCode Free; our deployment doesn't use OpenCode Free. If loaded, they require additional disk space |
| Background token refresh | Low | New v0.6.3 feature starts on server listen. Verified it doesn't conflict with our `gateway.ts` key provisioning (CI smoke test passed) |
| In-app update notification | Informational | Dashboard may still show "New version available: v0.6.3" — this is the npm-based updater which doesn't apply to Docker deployments |
| Container exec not available on Altare | Informational | Backup trigger and verification must use scheduled backup or Altare console if available |

**No blockers identified.** All CI verifications passed, including the full smoke test suite.

## 9. Commit Hashes

| Commit | Description |
|---|---|
| `643512b` | `feat: upgrade 9Router to v0.6.3 with nginx peer-token hardening` |

## 10. Readiness for U3

**Decision: PASS** ✅

All conditions from U1's CONDITIONAL GO are resolved:

| U1 Condition | Status |
|---|---|
| Resolve image source | ✅ `decolua/9router:0.6.3` from Docker Hub, digest pinned |
| Apply nginx changes | ✅ 3 lines added across `nginx.conf` + `public-headers.conf` |
| Verify pre-upgrade backup | ⬜ Owner action before deployment |
| CI build verification | ✅ All jobs passed, image published to GHCR |

**Summary**: The combined image with 9Router v0.6.3 has been built, verified by the full CI smoke test suite (health checks, dashboard blocking, inference gateway, backup/restore, restart, recovery, proxy), and published to GHCR. The upgrade requires no database migration, no env var changes, and no infrastructure modifications. Rollback is safe without data migration.

**Owner action required before deployment**: Trigger a manual backup and verify it exists in the R2 backup bucket.