# Deploy ZonaLLM ke Altare

ZonaLLM, 9Router, PostgreSQL, dan cloudflared berada dalam satu Docker App Linux AMD64. GitHub Actions membangun dan menguji image sebelum menerbitkannya ke GHCR. Altare menarik image siap pakai dan menangani HTTPS. [Altare Docker Apps](https://docs.altare.gg/apps/docker)

## Final production architecture

```
internet
  ├─ zonallm.my.id ──► Cloudflare proxy ──► Altare ingress (port 3000)
  │                                       └─► nginx (Host-based routing)
  │                                           ├─ zonallm.my.id ──► ZonaLLM (127.0.0.1:3001)
  │                                           └─ router.zonallm.my.id ──► 404 (public-origin blocked)
  │
  └─ router.zonallm.my.id ──► Cloudflare proxy ──► Cloudflare Access (auth)
                               └─► Cloudflare Tunnel ──► nginx (127.0.0.1:3002, loopback only)
                                                         └─► 9Router (127.0.0.1:20129)
```

- **Public ZonaLLM**: `zonallm.my.id` → Cloudflare proxy (orange cloud) → Altare ingress → nginx → ZonaLLM app (`127.0.0.1:3001`)
- **Admin dashboard**: `router.zonallm.my.id` → Cloudflare proxy (orange cloud) → Cloudflare Access (auth) → Cloudflare Tunnel → nginx loopback listener (`127.0.0.1:3002`) → 9Router (`127.0.0.1:20129`)
- **Public-origin dashboard rejection**: Requests to `router.zonallm.my.id` that bypass Cloudflare Access (e.g. directly hitting Altare ingress with the router Host header) return HTTP 404 from nginx.
- **Basic Auth**: Removed after S2.4 cutover. Cloudflare Access is the sole dashboard authentication layer, backed by native 9Router authentication.

## Image dan pengaturan Altare

Gunakan reference **Image** di bawah. Rilis D4 terbit dengan tag `sha-09380cded55f8135b5ae6ed8fb84d2405e0c748f` dan ukuran image terukur **308.509.140 byte** (294,2 MiB). Deployment 2026-12-22 memakai digest `sha256:0dfc422d9d23fe6297db5f825066c705ae1f164e2f317647bacce901db4bd416` (commit `a70da21`), lalu digest `sha256:ea09656b2137b5c28951cdeb3c29db97b31526d048b5e457ccf19d53a8b22071` (commit `8d57098`, image 362.334.833 byte); digest sebelumnya untuk rollback: `sha256:0dfc422d...` lalu `sha256:ba318a36f88af52cfe45a0e164d7aa07c0b289f806e0e7d5d84942120e32a514`. GitHub Actions menguji start, migrasi, restart, redeploy, recovery, dan proxy sebelum publikasi. [Hasil CI rilis D4](https://github.com/ghazyAlghifari508/zona-ai/actions/runs/49280246992), [GHCR ZonaLLM](https://github.com/ghazyAlghifari508/zona-ai/pkgs/container/zona-ai)

Untuk rilis berikutnya, ambil **Deploy by digest** dari Summary job **image**. Workflow berjalan saat commit masuk ke `main`. Rilis juga bisa dipicu dari **CI → Run workflow → main → Run workflow**.

| Field Altare | Nilai |
|---|---|
| App type | Docker image |
| Image | `ghcr.io/ghazyalghifari508/zona-ai@sha256:ea09656b2137b5c28951cdeb3c29db97b31526d048b5e457ccf19d53a8b22071` |
| Port | `3000`, primary HTTPS |
| Data folder | `/data` |
| Start command | Kosongkan supaya image menjalankan default `/usr/bin/tini -- /opt/deployment/start.sh` |
| Update automatically | Off |
| Resource | Satu app slot, RAM 4 GiB, CPU 125%, disk 15 GiB |
| Private registry | On. Untuk package saat ini, masukkan username GitHub `ghazyAlghifari508` dan classic PAT dengan `read:packages` serta akses package |

Sisakan ruang untuk dua image yang sudah diekstrak, data PostgreSQL dan 9Router, dan sedikitnya 2 GiB untuk staging backup. CI menolak image yang melebihi 2 GiB dalam pengukuran `docker image inspect`. Altare memperhitungkan ruang ekstraksi saat instalasi. [Penyimpanan Docker Apps](https://docs.altare.gg/apps/docker), [Autentikasi GHCR](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry)

Image membawa Bun 1.3.14, Nitro 3.0.260610-beta, Node 22.23.0, 9Router 0.5.35, PostgreSQL 17.12, pgvector 1.0.0, nginx 1.22.1, cloudflared 2026.12.2, dan tini 0.19.0. PostgreSQL, ZonaLLM, 9Router, ingress, tunnel, dan upload backup berjalan dengan UID terpisah.

## Cloudflare Access dan Tunnel configuration

### Cloudflare Access application

- **Hostname**: `router.zonallm.my.id` (entire hostname protected, including all paths and APIs)
- **Authentication**: Cloudflare built-in Identity Provider (one-time PIN via email)
- **Policy**: Administrator-only — single email allowlist (no domain-level or bypass policies)
- **Session duration**: 8 hours
- **Purpose**: Restrict 9Router administration dashboard to the authorized administrator only
- **JWT validation**: Enabled at the connector (audTag/required). Access JWT is validated by cloudflared before requests reach the origin.
- **Public ZonaLLM (`zonallm.my.id`)**: Not protected by Access

### Cloudflare Tunnel

- **Name**: `zonallm-router`
- **Transport**: HTTP/2 over IPv4 (`--protocol http2 --edge-ip-version 4`)
- **Origin**: `http://127.0.0.1:3002` (dedicated loopback-only nginx listener)
- **Runtime credential**: `TUNNEL_TOKEN` injected via Altare environment variable
- **Access JWT validation**: Configured at the connector (`audTag`/`required`), verified before forwarding to origin
- **Retry logic**: 3 retries with exponential backoff (5s → 10s → 20s, capped at 60s). After exhaustion, the tunnel remains inactive without affecting other services.
- **Failure isolation**: cloudflared runs in a subprocess group outside the main service supervision. A tunnel failure does not terminate ZonaLLM, 9Router, or nginx.

### DNS configuration

- `zonallm.my.id` — A/AAAA records → Cloudflare proxy (orange cloud)
- `router.zonallm.my.id` — A/AAAA records → Cloudflare proxy (orange cloud). DNS routing is handled by Cloudflare Tunnel CNAME, not by pointing to the Altare origin directly.
- Both hostnames use Cloudflare nameservers (`josh.ns.cloudflare.com`, `zara.ns.cloudflare.com`)

### Connector-side Access JWT validation

cloudflared is configured with Access token validation at the tunnel connector. The connector verifies the JWT audience tag before forwarding requests to the origin. This ensures that even if the tunnel endpoint were somehow reached directly, unauthenticated requests would be rejected at the connector level. Native 9Router authentication (login password, API key) remains enabled as a second layer.

## Required runtime environment variables

| Variabel | Nilai | Catatan |
|---|---|---|
| `APP_URL` | `https://zonallm.my.id` | Origin HTTPS ZonaLLM |
| `BETTER_AUTH_URL` | `https://zonallm.my.id` | Sama dengan APP_URL |
| `ROUTER_HOSTNAME` | `router.zonallm.my.id` | Host dashboard tanpa https:// |
| `ADMIN_EMAILS` | Email Google terverifikasi | Dipisahkan koma |
| `GOOGLE_CLIENT_ID` | Dari Google Cloud Console | OAuth Web Client |
| `GOOGLE_CLIENT_SECRET` | Dari Google Cloud Console | OAuth Web Client |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 48` | Secret autentikasi ZonaLLM |
| `ROUTER_INITIAL_PASSWORD` | `openssl rand -hex 32` | Password login 9Router saat belum ada |
| `ROUTER_EDGE_PASSWORD` | `openssl rand -hex 32` | (Tidak dipakai lagi setelah Basic Auth dihapus) |
| `ROUTER_SECRET` | `openssl rand -hex 32` | Secret internal 9Router |
| `NINE_ROUTER_API_KEY` | Key dari 9Router | Key aktif untuk akses internal; diisi otomatis saat pertama start |
| `TUNNEL_TOKEN` | Dari Cloudflare Tunnel | Token kredensial tunnel. Kosongkan untuk menonaktifkan cloudflared |
| `R2_ACCOUNT_ID` | ID akun Cloudflare R2 | |
| `R2_BUCKET_NAME` | `zonallm-attachments` | Bucket attachment |
| `R2_ACCESS_KEY_ID` | Token R2 attachment | |
| `R2_SECRET_ACCESS_KEY` | Token R2 attachment | |
| `BACKUP_R2_BUCKET` | `zonallm-backups` | Bucket backup privat |
| `BACKUP_R2_ACCESS_KEY_ID` | Token R2 backup | |
| `BACKUP_R2_SECRET_ACCESS_KEY` | Token R2 backup | |
| `BACKUP_RETENTION` | `7` | Simpan 7 arsip terbaru |
| `BACKUP_ENABLED` | `true` | Aktifkan backup terjadwal |
| `TAVILY_API_KEY` | Dari Tavily | API key web search |
| `PAYMENTS_ENABLED` | `false` | Nonaktifkan pembayaran |
| `MIDTRANS_IS_PRODUCTION` | `false` | Sandbox Midtrans |
| `INFERENCE_CONCURRENCY` | `8` | Batas slot inferensi |
| `DOCUMENT_CONCURRENCY` | `1` | Batas indexing dokumen |

Variabel berikut diatur otomatis oleh image dan tidak perlu diisi di Altare: `NODE_ENV=production`, `DATABASE_URL`, `ZONA_LOCAL_DATABASE=1`, `NINE_ROUTER_BASE_URL=http://127.0.0.1:20128/v1`.

### Konfigurasi analytics untuk build produksi

`VITE_GA_MEASUREMENT_ID` adalah variabel publik yang disisipkan ke asset browser ketika workflow membangun image. Job image CI menggunakan `G-WRK8ND67MS`; variabel ini tidak perlu ditambahkan di Altare karena nilai runtime baru tidak dapat mengubah asset yang sudah dibangun. Ubah sumber build CI jika Measurement ID berganti.

Di lokal, biarkan `VITE_GA_MEASUREMENT_ID` tidak diatur agar development tidak mengirim data ke stream produksi. Untuk pengujian analytics lokal, gunakan Measurement ID stream pengujian di `.env.local` dan set `VITE_GA_DEBUG_MODE=true` untuk DebugView. Jangan gunakan Measurement ID produksi untuk uji lokal.

Sebelum menerima data produksi, pemilik properti GA4 perlu meninjau Web data stream untuk Measurement ID tersebut, memastikan Enhanced Measurement nonaktif sampai tiap fitur disetujui, dan memeriksa Realtime/DebugView. Implementasi mengirim page view secara manual dengan `send_page_view=false`; Google mendokumentasikan bahwa page view berbasis perubahan history tetap dapat berjalan jika Enhanced Measurement aktif.

## Credential management

- **Jangan pernah menyimpan kredensial di kode sumber, Git history, log, atau Docker image.**
- `TUNNEL_TOKEN`, `BETTER_AUTH_SECRET`, `ROUTER_SECRET`, `GOOGLE_CLIENT_SECRET`, dan semua API key disimpan hanya di Altare **Settings → Image → Variables**.
- `CLOUDFLARE_API_TOKEN` adalah kredensial manajemen sementara, bukan runtime dependency. Jangan simpan di Altare.
- Gunakan `openssl rand -base64 48` untuk `BETTER_AUTH_SECRET` dan `openssl rand -hex 32` untuk secret 9Router.
- Simpan semua secret di password manager.
- Saat merotasi key 9Router: buat key baru di dashboard, set `NINE_ROUTER_API_KEY` ke key baru, restart, verifikasi readiness, lalu cabut key lama.
- R2 token dibatasi per bucket (Object Read & Write). Bucket backup tidak memiliki Public Development URL.

## Startup dan akses pertama

Startup memvalidasi konfigurasi, mengunci folder data, dan menginisialisasi PostgreSQL pada direktori kosong. Setelah database siap, image menjalankan migrasi Drizzle yang tertunda, memberi akses DML kepada peran runtime, dan melakukan bootstrap katalog jika kosong. Berikutnya image menjalankan 9Router, ZonaLLM dan nginx. Jika `TUNNEL_TOKEN` diatur, cloudflared juga dijalankan dengan mekanisme retry. Log menampilkan `Combined container ready` setelah semua probe lulus.

Kredensial provider, data dan key 9Router berada di `/data/9router`, data PostgreSQL di `/data/postgres`, state launcher di `/data/runtime`, dan konfigurasi tunnel di `/data/runtime/tunnel`. `/data/backup-staging` hanya untuk staging sementara.

### Health checks

| Endpoint | Fungsi | Respons |
|---|---|---|
| `https://zonallm.my.id/healthz` | Liveness | `{"status":"ok"}` — 200 |
| `https://zonallm.my.id/readyz` | Readiness (termasuk DB check) | `{"status":"ok"}` — 200, 503 jika DB down |
| `GET /` | Landing page | HTML 200 |
| Internal: `/opt/deployment/health.sh postgres` | PostgreSQL probe | exit 0 jika DB responsif |
| Internal: `/opt/deployment/health.sh router` | 9Router probe | exit 0 jika `/api/health` responsif |
| Docker HEALTHCHECK | Interval 30s, start period 120s | `health.sh` (all probe) |

### Akses admin dashboard

1. Buka `https://router.zonallm.my.id/dashboard`
2. Cloudflare Access menampilkan halaman login (one-time PIN ke email terdaftar)
3. Setelah autentikasi Access, 9Router menampilkan login password
4. Masukkan password 9Router yang telah dikonfigurasi

### Verifikasi keamanan

- Permintaan tanpa autentikasi ke `https://router.zonallm.my.id/*` diarahkan ke Cloudflare Access login (HTTP 302).
- `/v1/models` pada hostname dashboard merespons 404 (diblokir oleh nginx).
- Endpoint inference (`/v1/chat/completions`) pada hostname dashboard dilindungi oleh Cloudflare Access.
- Akses langsung ke origin (Altare) dengan Host header `router.zonallm.my.id` ditolak (HTTP 404 dari nginx).
- Tidak ada kredensial runtime yang terekspos dalam respons HTTP atau log.
- `CLOUDFLARE_API_TOKEN` tidak disimpan di Altare.

## Backup dan recovery

Scheduler memeriksa setiap 15 menit dan membuat satu backup per tanggal UTC. Backup terdiri dari dump PostgreSQL konsisten (`pg_dump -Fc`) dan SQLite Online Backup untuk konfigurasi 9Router, termasuk provider, key, dan model. Seluruh tabel ZonaLLM disertakan, termasuk akun, chat, kredit, pembayaran, katalog, dan metadata attachment. R2 attachment tetap berada di bucket attachment. Backup kedua database diambil berurutan, sehingga jarak waktu antar snapshot dapat terlihat saat recovery.

Arsip privat tersedia di `zonallm/v1/YYYY-MM-DD.tar`. Arsip dibatasi 512 MiB, staging dibersihkan saat selesai, dan kegagalan dicatat dengan percobaan ulang. Periksa log `Backup uploaded for YYYY-MM-DD` dan keberadaan objek pada hari pertama. Setelah upload sukses, retensi berlaku pada arsip dengan prefix tersebut di bucket backup. Pisahkan bucket tiap deployment yang memerlukan recovery independen. [PostgreSQL pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html), [SQLite Online Backup](https://www.sqlite.org/backup.html)

Untuk recovery, catat tanggal arsip dan gunakan **data folder kosong pada lingkungan recovery terisolasi**. Hentikan traffic dan pelihara volume lama sebagai sumber recovery. Jika hanya satu slot tersedia, ekspor atau amankan volume lama melalui mekanisme operator yang sudah diverifikasi sebelum mengalokasikan volume kosong. Pilih image dengan PostgreSQL 17 dan skema kompatibel. Gunakan kredensial backup, secret router lama, dan password dashboard yang sesuai dengan snapshot. Atur Start command satu kali dengan perintah berikut.

```sh
/usr/bin/tini -- /opt/deployment/start.sh restore 2026-12-14
```

Ganti tanggal dengan objek yang akan dipulihkan. Launcher menolak restore pada folder yang sudah berisi basis data. Jika restore terputus, pertahankan folder yang gagal untuk diagnosis dan gunakan folder recovery kosong untuk mencoba ulang. Setelah log `Isolated recovery completed`, verifikasi readiness dan data yang dipulihkan. Kosongkan kembali Start command. Jika lingkungan recovery masih terisolasi, set `BACKUP_ENABLED=false` sebelum restart supaya arsip asli tetap ada. Untuk meminta backup segera dari shell yang sudah diotorisasi pada container, gunakan `/opt/deployment/backup.sh run "$(date -u +%F)"`.

## Redeploy, rollback, dan troubleshooting

### Redeploy

Ganti image ke digest baru dan pertahankan `/data`. Simpan digest lama serta backup yang terverifikasi sebelum perubahan schema. Setelah restart, cek health, akun, katalog, dan provider 9Router. Konfirmasi periode shutdown platform. Image menggunakan shutdown timeout hingga 45 detik dalam uji container.

### Rollback

Kembalikan digest lama bila schema kompatibel. Jika schema sudah bergerak melewati yang didukung image lama, verifikasi backup pre-migration pada lingkungan recovery sebelum mengalihkan traffic. Perhitungkan transaksi setelah waktu backup. Jika tunnel credential berubah, pastikan `TUNNEL_TOKEN` yang sesuai dengan konfigurasi Cloudflare Tunnel yang sedang aktif.

### Troubleshooting umum

| Gejala | Kemungkinan penyebab | Tindakan |
|---|---|---|
| `Runtime configuration validation failed` | Field template Altare belum diisi/tidak valid | Periksa nama field di log |
| `Invalid PostgreSQL 17 data directory` | Folder berisi cluster tidak sesuai | Simpan volume dan pulihkan pada volume kosong |
| `setpriv: setresgid failed: Operation not permitted` | Container jalan di user namespace Altare (normal) | Launcher otomatis menggunakan `/opt/deployment/drop-user` |
| `Gateway rejected the service key` | Key 9Router tidak aktif/berbeda | Gunakan key aktif dari konfigurasi |
| `Backup storage operation failed` | Transfer/retensi gagal | Periksa akun, ID bucket, izin token, koneksi, ruang staging |
| HTTP 421 | Hostname di luar daftar yang diizinkan | Periksa mapping hostname nginx |
| HTTP 401 pada dashboard | Cloudflare Access menghalangi (normal) | Autentikasi melalui Access terlebih dahulu |
| Dashboard tidak bisa diakses | Tunnel down atau TUNNEL_TOKEN salah | Periksa log `cloudflared exited` dan validitas token |
| Public site OK, dashboard down | Tunnel issue terisolasi (by design) | Tunnel failure tidak memengaruhi ZonaLLM publik |

### cloudflared failure isolation

cloudflared berjalan dalam subprocess group di luar supervisi service utama (`pg_pid`, `app_pid`, `router_pid`, `proxy_pid`). Jika tunnel berhenti, ZonaLLM publik, 9Router, dan nginx tetap berjalan. Log mencatat `cloudflared exited (code N), retry i/3` dan setelah retry habis `cloudflared retries exhausted; tunnel inactive`. Restart container diperlukan untuk memulai ulang tunnel dengan token yang valid.

## Known platform limitations

- **Cloudflare Zero Trust Free**: Tidak ada seat management API. Tidak ada logging akses terperinci. Tidak ada custom SAML/SCIM. Tidak ada DLP.
- **Cloudflare Tunnel**: Hanya HTTP/2 over IPv4 yang telah diverifikasi. UDP/QUIC belum diuji. Hanya satu tunnel aktif.
- **Altare Free**: Satu app slot, RAM 4 GiB, CPU 125%, disk 15 GiB. Tidak ada exec/shell akses ke container. Tidak ada metrics CPU/memori real-time.
- **cloudflared retry**: Mekanisme retry eksponensial dengan batas 3 percobaan. Jika token tidak valid, retry tidak akan berhasil dan tunnel tetap inactive.
- **9Router v0.5.35**: Tidak ada high availability. Restart required untuk perubahan konfigurasi tertentu.
- **Backup**: Tidak ada backup real-time/continuous archiving PostgreSQL. Rentan terhadap data loss sejak backup terakhir.
- **IPv6**: Tidak tersedia di Altare Singapore runtime.
- **Domain mapping**: Altare ingress harus meneruskan header `Host` asli. Jika kedua hostname menerima header Host yang sama, admin dashboard tidak dapat diakses (HTTP 421).
