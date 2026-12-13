# ZonaLLM D2

## Database dan administrator

Jalankan dari direktori aplikasi dengan `DATABASE_URL` database tujuan. Untuk produksi, PostgreSQL harus mendukung `vector` dan `pgcrypto`. Role migrasi harus bisa memasang kedua ekstensi atau operator perlu memasangnya terlebih dahulu. Aplikasi memverifikasi sertifikat dan nama host koneksi TLS PostgreSQL saat `NODE_ENV=production`.

```bash
bun run db:migrate
bun run db:bootstrap
```

Bootstrap menggunakan snapshot katalog pengembangan berisi 40 model dan 2 alias. Snapshot mencakup status model, capability, skor, biaya, dan konfigurasi routing. Bootstrap mengisi katalog kosong dalam satu transaksi dan melewati katalog yang sudah terisi. Perubahan admin pada katalog yang sudah terisi tetap berlaku. Untuk mengambil snapshot baru sebelum deployment, arahkan `DATABASE_URL` ke database sumber dan jalankan `bun run db:catalog:export -- path-ke-snapshot.json`. Ekspor membaca konfigurasi model melalui transaksi read-only. Skema mengecualikan data pengguna, kredensial, catatan evaluasi internal, dan referensi ke bukti lokal. Tinjau deskripsi dan metadata publik sebelum memasukkan snapshot ke Git. Untuk memakai snapshot pilihan, jalankan `bun run db:bootstrap -- path-ke-snapshot.json`.

Daftarkan email Google administrator awal di `ADMIN_EMAILS` sebelum login pertama. Better Auth menetapkan role admin saat membuat akun Google baru dengan email terverifikasi yang cocok. Admin yang sudah ada tetap menggunakan role yang tersimpan.

## Runtime dan batas kapasitas

Jalankan `bun run build` untuk membuat bundle Nitro dan worker ekstraksi, lalu `bun run start` dari root aplikasi. Set `NODE_ENV=production` dan gunakan origin HTTPS yang sama untuk `APP_URL` dan `BETTER_AUTH_URL`. Nilai dan kunci lainnya mengikuti `.env.example`. Gunakan `GET /healthz` untuk liveness dan `GET /readyz` untuk readiness. Readiness menjalankan `SELECT 1` dengan batas 1,5 detik dan memberi HTTP 503 bila database belum dapat diakses.

| Variabel | Default | Perilaku |
| --- | --- | --- |
| `INFERENCE_CONCURRENCY` | 6 | Batas slot per proses. Setiap model Compare memakai satu slot. Revisi Compare dengan beberapa target menjalankan model dalam satu target bersama-sama dan melanjutkan ke target berikutnya saat selesai. |
| `GENERATION_TIMEOUT_MS` | 180000 | Batas durasi satu permintaan generation termasuk stream. |
| `DOCUMENT_CONCURRENCY` | 1 | Batas job indexing dokumen aktif per proses. |
| `DOCUMENT_TIMEOUT_MS` | 60000 | Batas ekstraksi dan embedding satu dokumen. Lease yang kedaluwarsa dapat dipulihkan saat daftar lampiran dibaca atau pengguna mencoba ulang. |
| `EMBEDDING_BASE_URL`, `EMBEDDING_API_KEY`, `EMBEDDING_MODEL` | Gateway 9Router, model `text-embedding-3-small` | Provider harus mengembalikan satu vektor 1.536 dimensi per input. Provider terpisah memerlukan kunci sendiri di produksi. |

Kalibrasi limit di D6 dengan ukuran dokumen dan pola penggunaan yang mewakili soft launch. CSP mengizinkan gaya inline untuk Mermaid dan komponen UI, serta memakai nonce per respons untuk skrip SSR. Snap memakai origin yang sesuai dengan mode merchant saat checkout aktif.

## Pembayaran dan kontrak produk

`PAYMENTS_ENABLED=false` menutup checkout. Pertahankan `MIDTRANS_SERVER_KEY`, `MIDTRANS_SIGNATURE_SECRET_KEY`, dan `MIDTRANS_IS_PRODUCTION` untuk lingkungan merchant yang sama selama transaksi lama masih bisa diselesaikan. `MIDTRANS_CLIENT_KEY` hanya diperlukan untuk membuka checkout. Daftarkan `POST /api/payments/midtrans/webhook` sebagai URL notifikasi merchant di D5. Handler memeriksa tanda tangan notifikasi dengan Signature Secret Key lalu memeriksa status melalui GET Status. Webhook dan polling memakai settlement database yang sama. [Kontrak notifikasi Midtrans](https://docs.midtrans.com/docs/https-notification-webhooks) · [Midtrans Access Keys](https://docs.midtrans.com/docs/access-keys)

- Akun baru mendapat 100 kredit sekali saat dibuat. Belum ada pengisian ulang bulanan otomatis.
- Pro memberi 2.000 kredit dengan Rp49.000 atau 24.000 kredit dengan Rp470.000. Ultra memberi 10.000 kredit dengan Rp149.000 atau 120.000 kredit dengan Rp1.430.000. Seluruh kredit diberikan saat satu pembelian selesai. Belum ada tagihan berulang atau kedaluwarsa paket dan kredit.
- Compare tersedia hingga empat model untuk semua akun sesuai saldo kredit. Label paket diambil dari pembelian terakhir. Backend belum memiliki entitlement prioritas menurut paket.
- Sebelum paid launch, konfirmasi kontrak penjualan sebagai paket kredit sekali bayar atau tentukan lingkup subscription. Tetapkan penanganan refund dan chargeback, termasuk kredit yang sudah terpakai. Selesaikan konfigurasi merchant, uji transaksi sandbox dan notifikasi, lalu aktifkan checkout secara eksplisit.

Soft launch masih memerlukan deployment Altare dan 9Router, konfigurasi domain, database dan Google OAuth produksi, serta Browser QA, verifikasi provider, dan uji beban di D6.
