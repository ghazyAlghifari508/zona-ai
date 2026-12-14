# Deploy ZonaLLM ke Altare

ZonaLLM, 9Router, serta PostgreSQL berada dalam satu Docker App Linux AMD64. GitHub Actions membangun dan menguji image sebelum menerbitkannya ke GHCR. Altare menarik image siap pakai dan menangani HTTPS. [Altare Docker Apps](https://docs.altare.gg/apps/docker)

## Image dan pengaturan Altare

Gunakan reference **Image** di bawah. Rilis D4 terbit dengan tag `sha-09380cded55f8135b5ae6ed8fb84d2405e0c748f` dan ukuran image terukur **308.509.140 byte** (294,2 MiB). GitHub Actions menguji start, migrasi, restart, redeploy, recovery, dan proxy sebelum publikasi. [Hasil CI rilis D4](https://github.com/ghazyAlghifari508/zona-ai/actions/runs/49280246992), [GHCR ZonaLLM](https://github.com/ghazyAlghifari508/zona-ai/pkgs/container/zona-ai)

Untuk rilis berikutnya, ambil **Deploy by digest** dari Summary job **image**. Workflow berjalan saat commit masuk ke `main`. Rilis juga bisa dipicu dari **CI → Run workflow → main → Run workflow**.

| Field Altare | Nilai |
|---|---|
| App type | Docker image |
| Image | `ghcr.io/ghazyalghifari508/zona-ai@sha256:192b870ee31f2c459b61ed573086a2449eb6b65115248cc96293b1d64e90793e` |
| Port | `3000`, primary HTTPS |
| Data folder | `/data` |
| Start command | Kosongkan supaya image menjalankan default `/usr/bin/tini -- /opt/deployment/start.sh` |
| Update automatically | Off |
| Resource | Satu app slot, RAM 4 GiB, CPU 125%, disk 15 GiB |
| Private registry | On. Untuk package saat ini, masukkan username GitHub `ghazyAlghifari508` dan classic PAT dengan `read:packages` serta akses package |

Sisakan ruang untuk dua image yang sudah diekstrak, data PostgreSQL dan 9Router, dan sedikitnya 2 GiB untuk staging backup. CI menolak image yang melebihi 2 GiB dalam pengukuran `docker image inspect`. Altare memperhitungkan ruang ekstraksi saat instalasi. [Penyimpanan Docker Apps](https://docs.altare.gg/apps/docker), [Autentikasi GHCR](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry)

Image membawa Bun 1.3.14, Nitro 3.0.260610-beta, Node 22.23.0, 9Router 0.5.35, PostgreSQL 17.12, pgvector 1.0.0, nginx 1.22.1, dan tini 0.19.0. PostgreSQL, ZonaLLM, 9Router, ingress, dan upload backup berjalan dengan UID terpisah.

## Domain, OAuth, dan variabel

1. Siapkan hostname HTTPS untuk ZonaLLM, misalnya `app.example.com`, dan satu hostname untuk dashboard, misalnya `router.app.example.com`. Pada **Network → Domains**, hubungkan kedua hostname ke primary port `3000`. Ikuti record DNS dan instruksi sertifikat yang diberikan console. Alternatif tanpa domain kustom adalah dua nama HTTPS `go.altare.global` yang menunjuk ke port yang sama. Dokumentasi Altare mendukung beberapa hostname HTTPS per port, termasuk WebSocket. Konfirmasi penerusan `Host` pada deployment dengan probe di bawah. [Altare Domains](https://docs.altare.gg/networking/domains), [Altare Ports and Domains](https://docs.altare.gg/platform/connecting)
2. Di Google OAuth Web Client, tambahkan callback `https://app.example.com/api/auth/callback/google`, dengan hostname ZonaLLM yang dipilih. Masukkan akun Google admin yang telah diverifikasi ke `ADMIN_EMAILS` sebelum login pertamanya.
3. Buat dua bucket Cloudflare R2 pada akun yang sama. Buat token **Object Read & Write** terpisah yang masing-masing dibatasi hanya ke bucket attachment atau backup. Di bucket backup, matikan Public Development URL dan hapus custom domain publik. Simpan attachment secara privat dan gunakan alur akses ZonaLLM. [Token R2](https://developers.cloudflare.com/r2/api/tokens/)
4. Isi **Settings → Image → Variables** dari [template runtime](../../deploy/runtime.env.example). Buat `BETTER_AUTH_SECRET` dengan `openssl rand -base64 48` dan masing-masing dari tiga secret 9Router dengan `openssl rand -hex 32`. Simpan nilai tersebut di password manager.

| Variabel | Nilai |
|---|---|
| `APP_URL`, `BETTER_AUTH_URL` | Origin HTTPS ZonaLLM yang sama |
| `ROUTER_HOSTNAME` | Host dashboard tanpa `https://`, path, atau port |
| `ADMIN_EMAILS` | Email Google terverifikasi, dipisahkan koma |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | OAuth Web Client |
| `BETTER_AUTH_SECRET` | Secret autentikasi ZonaLLM |
| `ROUTER_INITIAL_PASSWORD` | Password login 9Router saat belum ada password tersimpan |
| `ROUTER_EDGE_PASSWORD` | Password HTTP Basic untuk pengguna `admin` pada hostname dashboard |
| `ROUTER_SECRET` | Secret internal 9Router yang stabil saat redeploy |
| `R2_ACCOUNT_ID` | ID akun Cloudflare R2 |
| `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Bucket dan token attachment |
| `BACKUP_R2_BUCKET`, `BACKUP_R2_ACCESS_KEY_ID`, `BACKUP_R2_SECRET_ACCESS_KEY` | Bucket privat dan token backup |
| `TAVILY_API_KEY` | API key Tavily |
| `PAYMENTS_ENABLED`, `MIDTRANS_IS_PRODUCTION` | `false` untuk konfigurasi awal |

`BACKUP_RETENTION=7` menyimpan tujuh arsip terbaru. `BACKUP_ENABLED=false` dapat dipakai sementara pada lingkungan pengujian. Langfuse dan endpoint embedding terpisah bersifat opsional. Untuk endpoint terpisah, isi `EMBEDDING_BASE_URL`, `EMBEDDING_API_KEY`, dan `EMBEDDING_MODEL` yang menghasilkan 1536 dimensi. Pembayaran memerlukan konfigurasi merchant live dan verifikasi pembayaran tersendiri.

Image mengatur `NODE_ENV`, host dan port internal, path data, `DATABASE_URL`, `ZONA_LOCAL_DATABASE`, dan `NINE_ROUTER_BASE_URL=http://127.0.0.1:20128/v1`. PostgreSQL menerima SCRAM untuk peran aplikasi pada `127.0.0.1:5432`. ZonaLLM menggunakan pool 10 koneksi. PostgreSQL dibatasi ke 20 koneksi, shared buffers 256 MB, work memory 4 MB, dan maintenance memory 64 MB. Nilai awal `DOCUMENT_CONCURRENCY=1` dan `INFERENCE_CONCURRENCY=8`. Naikkan batas inferensi setelah mengukur penggunaan dan kuota provider.

## Startup dan akses pertama

Startup memvalidasi konfigurasi, mengunci folder data, dan menginisialisasi PostgreSQL pada direktori kosong. Setelah database siap, image menjalankan migrasi Drizzle yang tertunda, memberi akses DML kepada peran runtime, dan melakukan bootstrap katalog jika kosong. Berikutnya image menjalankan 9Router, ZonaLLM dan nginx. Log menampilkan `Combined container ready` setelah semua probe lulus. Kredensial provider, data dan key 9Router berada di `/data/9router`, data PostgreSQL di `/data/postgres`, dan state launcher di `/data/runtime`. `/data/backup-staging` hanya untuk staging sementara.

- Buka `https://<host-zonallm>/healthz`, `/readyz` dan landing page. Ketiganya harus merespons HTTP 200. Probe internal terpisah tersedia melalui `/opt/deployment/health.sh postgres` dan `/opt/deployment/health.sh router`.
- Buka `https://<host-dashboard>/dashboard`. Masukkan HTTP Basic `admin` dan `ROUTER_EDGE_PASSWORD`, lalu password 9Router. Dari browser baru, permintaan dashboard harus mendapat tantangan HTTP 401. `/v1/models` pada hostname dashboard harus merespons 404. Jika kedua domain dibalas HTTP 421, cek mapping dan konfirmasi bahwa Altare meneruskan hostname publik pada header `Host`. Minta konfirmasi dukungan Altare sebelum membuka akses dashboard jika kedua hostname dipetakan ke nilai header yang sama.
- Pertahankan **Require Login** dan **Require API Key** aktif. Image membuat key bernama `ZonaLLM managed` untuk akses internal. Saat merotasi key, buat key baru di 9Router, set `NINE_ROUTER_API_KEY` ke key aktif tersebut, tunggu restart dan readiness, lalu cabut key lama. Password yang dibuat melalui dashboard tetap tersimpan di basis data 9Router. Simpan password terkini untuk recovery.
- Autentikasi provider dari dashboard, lalu cocokkan model yang aktif dengan ID dalam **ZonaLLM → Admin Models**. Katalog awal dan biaya tetap berasal dari snapshot ZonaLLM. Alias provider dan model aktual harus tersedia setelah koneksi dibuat. Untuk embedding bawaan, hubungkan provider yang melayani `text-embedding-3-small` (1536 dimensi), atau atur ID embedding yang sesuai. Uji chat dan unggah dokumen kecil setelah konfigurasi provider. OAuth Google ZonaLLM memakai URL callback di atas. Flow OAuth provider 9Router bergantung pada provider dan metode login yang didukung upstream. [9Router 0.5.35](https://github.com/decolua/9router/releases/tag/v0.5.35)

## Backup dan recovery

Scheduler memeriksa setiap 15 menit dan membuat satu backup per tanggal UTC. Backup terdiri dari dump PostgreSQL konsisten (`pg_dump -Fc`) dan SQLite Online Backup untuk konfigurasi 9Router, termasuk provider, key, dan model. Seluruh tabel ZonaLLM disertakan, termasuk akun, chat, kredit, pembayaran, katalog, dan metadata attachment. R2 attachment tetap berada di bucket attachment. Backup kedua database diambil berurutan, sehingga jarak waktu antar snapshot dapat terlihat saat recovery.

Arsip privat tersedia di `zonallm/v1/YYYY-MM-DD.tar`. Arsip dibatasi 512 MiB, staging dibersihkan saat selesai, dan kegagalan dicatat dengan percobaan ulang. Periksa log `Backup uploaded for YYYY-MM-DD` dan keberadaan objek pada hari pertama. Setelah upload sukses, retensi berlaku pada arsip dengan prefix tersebut di bucket backup. Pisahkan bucket tiap deployment yang memerlukan recovery independen. [PostgreSQL pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html), [SQLite Online Backup](https://www.sqlite.org/backup.html)

Untuk recovery, catat tanggal arsip dan gunakan **data folder kosong pada lingkungan recovery terisolasi**. Hentikan traffic dan pelihara volume lama sebagai sumber recovery. Jika hanya satu slot tersedia, ekspor atau amankan volume lama melalui mekanisme operator yang sudah diverifikasi sebelum mengalokasikan volume kosong. Pilih image dengan PostgreSQL 17 dan skema kompatibel. Gunakan kredensial backup, secret router lama, dan password dashboard yang sesuai dengan snapshot. Atur Start command satu kali dengan perintah berikut.

```sh
/usr/bin/tini -- /opt/deployment/start.sh restore 2026-12-14
```

Ganti tanggal dengan objek yang akan dipulihkan. Launcher menolak restore pada folder yang sudah berisi basis data. Jika restore terputus, pertahankan folder yang gagal untuk diagnosis dan gunakan folder recovery kosong untuk mencoba ulang. Setelah log `Isolated recovery completed`, verifikasi readiness dan data yang dipulihkan. Kosongkan kembali Start command. Jika lingkungan recovery masih terisolasi, set `BACKUP_ENABLED=false` sebelum restart supaya arsip asli tetap ada. Untuk meminta backup segera dari shell yang sudah diotorisasi pada container, gunakan `/opt/deployment/backup.sh run "$(date -u +%F)"`.

## Redeploy, rollback, dan troubleshooting

- **Redeploy** dengan mengganti image ke digest baru dan mempertahankan `/data`. Simpan digest lama serta backup yang terverifikasi sebelum perubahan schema. Setelah restart, cek health, akun, katalog, dan provider 9Router. Konfirmasi periode shutdown platform. Image menggunakan shutdown timeout hingga 45 detik dalam uji container.
- **Rollback** dengan mengembalikan digest lama bila schema kompatibel. Jika schema sudah bergerak melewati yang didukung image lama, verifikasi backup pre-migration pada lingkungan recovery sebelum mengalihkan traffic. Perhitungkan transaksi setelah waktu backup.
- **Runtime configuration validation failed** berarti ada field template yang belum diisi atau tidak valid. Periksa nama field di log. **Invalid PostgreSQL 17 data directory** berarti folder berisi cluster yang tidak sesuai atau inisialisasi sebelumnya terputus. Simpan volume dan pulihkan pada volume kosong.
- **`setpriv: setresgid failed: Operation not permitted` berarti container jalan di user namespace Altare** yang hanya memetakan uid dalam `0` ke uid host server. Launcher mengganti `setpriv` dengan helper `/opt/deployment/drop-user` (`deploy/drop-user.c`, memakai `setgid`/`setuid` lalu `execvp`) untuk semua layanan; mode `exec` menjaga PID dan sinyal shutdown langsung ke Postgres, aplikasi, 9Router, dan nginx. Autentikasi socket lokal PostgreSQL memakai `trust` khusus user basis data `postgres` saja (`local all all reject` setelahnya), karena peer credential pada socket di `/data` selalu terbaca sebagai uid host `1000` sehingga `peer` tidak pernah cocok di Altare. Direktori socket tetap `0700` milik `postgres`, jadi hanya proses OS user `postgres` yang bisa mencapai socket; peran aplikasi tetap memakai SCRAM lewat TCP `127.0.0.1:5432`.
- **Gateway rejected the service key** berarti key di 9Router sudah tidak aktif atau berbeda. Gunakan key aktif dari konfigurasi yang sesuai. Koneksi provider dan kuota bermasalah setelah readiness diperiksa dari dashboard 9Router.
- **Backup storage operation failed** berarti proses transfer atau retensi gagal. Periksa akun, ID bucket, izin token, koneksi, dan ruang staging. Backup dan restore CI memakai data sekali pakai dan fixture S3. Cloudflare R2 produksi diverifikasi setelah kredensial bucket diisi.
- **HTTP 421** berarti hostname di luar daftar yang diizinkan. **HTTP 401** pada dashboard tanpa Basic auth adalah kondisi normal. Gunakan hostname HTTPS yang dipetakan sebagai alamat admin. Jika kedua hostname HTTPS Altare atau dua domain kustom tidak mempertahankan Host, dukungan ingress Altare menjadi blocker akses admin.
