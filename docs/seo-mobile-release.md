# SEO-01 dan hotfix mobile ZonaLLM

## SEO

Audit menemukan dua favicon berbeda berdasarkan tema, metadata global yang sama
untuk semua route, serta belum adanya canonical, sitemap, robots.txt, JSON-LD,
dan Open Graph. Homepage sudah bisa diakses pengunjung tanpa login melalui SSR.
Formulir feedback, route autentikasi, chat, akun, admin, pembayaran, API, dan
halaman error tidak masuk inventaris halaman publik yang layak diindeks.

| Route | Judul | Deskripsi |
| --- | --- | --- |
| / | ZonaLLM — Chat AI & Platform Multi-Model Indonesia | Akses berbagai model AI dalam satu platform. Bandingkan jawaban AI, lakukan riset dengan pencarian web, coding, dan eksplorasi visualisasi interaktif bersama ZonaLLM. |
| /pricing | Harga & Paket — ZonaLLM | Kenali paket Free, Pro, dan Ultra, kredit, serta akses model AI yang tersedia di ZonaLLM. |
| /faq | FAQ — ZonaLLM | Temukan jawaban mengenai model AI, kredit, paket, dan cara menggunakan ZonaLLM. |
| /bantuan | Bantuan — ZonaLLM | Temukan panduan penggunaan ZonaLLM dan bantuan untuk mengatasi kendala penggunaan aplikasi. |

- Canonical HTTPS memakai origin https://zonallm.my.id dan path masing-masing,
  tanpa parameter tracking. Homepage memakai trailing slash root.
- Sitemap tersedia di https://zonallm.my.id/sitemap.xml dan hanya berisi empat
  URL di atas. Inventaris tersentralisasi dan tidak menggunakan lastmod buatan.
- Robots tersedia di https://zonallm.my.id/robots.txt. Produksi mengizinkan
  crawler membaca halaman dan aset, sehingga crawler dapat melihat noindex
  pada halaman yang dikecualikan. Lingkungan lokal memakai disallow dan
  X-Robots-Tag noindex untuk respons aplikasi.
- Metadata SSR setiap halaman publik memiliki title, description, canonical,
  Open Graph, Twitter Card dan robots. Homepage memiliki WebSite serta
  WebApplication JSON-LD dari data produk statis.
- Favicon menggunakan simbol asli public/assets/zonaai-logo.png tanpa
  mengganti logo aplikasi. Favicon PNG dan ICO mempertahankan
  transparansi, warna, dan proporsi simbol. Browser dengan tema gelap
  menggunakan varian logo putih resmi. Parameter v=2 memperbarui cache
  favicon yang sebelumnya memiliki latar putih.
  - https://zonallm.my.id/favicon-96.png?v=2 (96 × 96)
  - https://zonallm.my.id/favicon-dark-96.png (96 × 96)
  - https://zonallm.my.id/favicon.ico (16, 32, 48, 64, 96)
  - https://zonallm.my.id/apple-touch-icon.png (180 × 180)
  - https://zonallm.my.id/social-preview.png (1200 × 630)
- Metadata publik tidak memuat data sesi pengguna. Autentikasi dan header
  keamanan produksi tetap berlaku.
- Sebelum rilis, probe HTTP menunjukkan origin HTTPS merespons 200 dengan
  Cache-Control private, no-store dan CF-Cache-Status DYNAMIC. HTTP juga
  merespons 200. Penyelarasan redirect HTTP ke HTTPS dapat dikelola oleh
  pemilik zona Cloudflare dengan Always Use HTTPS, setelah meninjau
  pengaruhnya pada hostname lain. Canonical sudah memakai HTTPS.

Referensi Google Search Central

- [Favicon](https://developers.google.com/search/docs/appearance/favicon-in-search)
- [Site names](https://developers.google.com/search/docs/appearance/site-names)
- [Canonical URLs](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls)
- [Sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)
- [Robots dan noindex](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag)

## Google Search Console

1. Buka https://search.google.com/search-console/.
2. Pilih Add property, kemudian Domain.
3. Masukkan zonallm.my.id tanpa protokol atau path.
4. Salin TXT record yang ditampilkan oleh Google.
5. Buka Cloudflare Dashboard, pilih zonallm.my.id, lalu DNS → Records →
   Add record. Pilih TXT, isi Name dengan @ atau hostname yang diberikan
   Google, isi Content dengan token asli, TTL Auto, kemudian Save.
6. Kembali ke Search Console dan klik Verify. Jika propagasi belum selesai,
   coba Verify kembali setelah TXT dapat di-resolve.
7. Pilih Sitemaps dan kirim https://zonallm.my.id/sitemap.xml.
8. Gunakan URL Inspection untuk https://zonallm.my.id/.
9. Request indexing untuk homepage dan halaman publik yang penting.
10. Pantau Page indexing, status sitemap, dan tampilan hasil pencarian.

DNS TXT asli dan akses Search Console milik pemilik domain diperlukan.
Google menentukan waktu indeks, peringkat, nama situs, dan tampilan favicon.

## Hotfix mobile

- Composer menggunakan grid dua baris ketika ruang kontrol sempit. Model
  mendapat baris penuh, skill dan kontrol tambahan di kiri, send/stop di kanan.
  Pada area yang cukup lebar, kontrol kembali menjadi satu baris.
- Area isi composer bisa menggulir ketika prompt, lampiran, atau peringatan
  panjang. ResizeObserver yang sudah ada tetap menghitung tinggi aktual
  composer untuk clearance pesan. Viewport pesan dan composer berakhir pada
  batas grid yang sama, dengan safe area di luar batas clipping.
- ModelSelector menggunakan satu state katalog, pilihan dan Compare Mode.
  Mobile memakai modal bottom sheet dengan focus trap, header, aksi Selesai,
  search dan daftar yang bisa digulir sendiri. Desktop tetap memakai popover.
- Compare Grid menetapkan satu kolom pada container sempit dan dua kolom
  berukuran minimum 520 px pada area yang cukup lebar. Urutan model dan
  state respons tetap menggunakan struktur generation yang sudah ada.
- Header berada di luar area pesan yang scrollable. VisualViewport memperbarui
  tinggi dan offset area workspace saat keyboard atau viewport berubah.
  Sidebar, popover, dialog, viewer visualisasi dan canvas menyesuaikan ruang.
- Markdown tetap menggunakan overflow pada komponen tabel, kode dan math.
  Gambar, judul panjang dan visual interaktif dibatasi oleh viewport konten.
  Zoom dan state visualisasi dipertahankan.
- Target responsif 320, 360, 375, 390, 414, 768 dan 1024 px ditangani lewat
  container/media queries dan ukuran dinamis. Verifikasi visual manual untuk
  ukuran ini tidak termasuk scope kedua brief.

## Rilis dan rollback

Workflow CI yang ada menjalankan typecheck, lint, unit test pilihan, build,
smoke test container, dan publish image AMD64 ke GHCR dengan label source SHA.
Gunakan digest image dari job image, lalu perbarui hanya reference image app
zonallm dengan altr docker set. Data persisten /data, environment variables,
port, konfigurasi router, dan Cloudflare Access tidak perlu diubah.

Digest produksi sebelum pekerjaan ini

`sha256:e317aa9c2486b1e3ab7162a25b1591c8564ade7b08d08554e6c13c956a1656e5`

Rollback ke image sebelumnya jika readiness gagal. Perubahan ini tidak
menambahkan migration database.

```powershell
altr docker set zonallm --image ghcr.io/ghazyalghifari508/zona-ai@sha256:e317aa9c2486b1e3ab7162a25b1591c8564ade7b08d08554e6c13c956a1656e5
altr docker info zonallm
```

Gunakan healthz, readyz, release digest Altare dan respons HTTP publik untuk
konfirmasi rilis. Verifikasi kepemilikan Search Console dan indeks Google
merupakan aksi dan outcome eksternal yang terpisah.
