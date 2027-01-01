# Phase 07 — Live Testing Handoff (dari Phase 06)

Dokumen ini adalah handoff wajib Phase 06 → Phase 07 (`docs/prompts/p7.md`).
Semua item di sini berasal dari audit kode, automated tests, production build,
dan bounded real-provider smoke yang benar-benar dijalankan Phase 06. Item yang
membutuhkan browser/visual/interaksi manusia ditandai **[BROWSER-07]** dan
BELUM diklaim lulus.

Tanggal handoff: 2027-01-01 · Branch `main` · HEAD Phase 06 dicatat di
`docs/phase-06-integration-report.md`.

---

## 1. Environment yang dibutuhkan

| Komponen | Nilai / Catatan |
|---|---|
| App dev | `bun run dev` → http://localhost:3000 (jika 3000 terpakai, Vite memilih port lain — cek output) |
| App production build | `bun run build` lalu jalankan `.output/server/index.mjs` dengan env production (start script memakai `--no-env-file`, jadi env harus diekspor oleh process manager) |
| 9Router | Wajib aktif di `http://localhost:20128/v1` dengan `NINE_ROUTER_API_KEY` valid. Phase 06 memverifikasi `GET /v1/models` = 200 |
| PostgreSQL | `DATABASE_URL` aktif; Phase 06 memverifikasi **41 migrasi (0000–0040)** sudah applied dan `drizzle-kit check` = fine. Extension `vector` + `pgcrypto` wajib |
| R2 | `R2_*` terkonfigurasi. Smoke test Phase 06 memakai in-memory R2 mock, jadi **R2 asli belum diuji live** — ini item Phase 07 |
| Tavily | `TAVILY_API_KEY` untuk skenario web search |
| Google OAuth | `GOOGLE_CLIENT_ID/SECRET` + `BETTER_AUTH_URL` origin yang sama dengan `APP_URL` |
| Analytics | `VITE_GA_MEASUREMENT_ID` opsional; tanpa itu GA tidak pernah dimuat |
| Kredit | Akun test butuh kredit cukup (minimal ~100) untuk semua generasi |

Jalankan `bun install` jika `bun.lock` berubah (Phase 06 melakukan update
dependency terarah — lihat report §K).

## 2. Akun test

- **Tidak ada akun browser yang di-seed.** Semua user di integration test
  (`artifact-user-*`, `pipe-user-1`, `p5-real-smoke`, `p6-doc-smoke`) adalah
  user database fiktif yang dibuat/dibersihkan test harness dan tidak bisa login
  via Google.
- Phase 07 membutuhkan:
  1. **Akun Google nyata** (akun owner) untuk login normal.
  2. **Akun Google kedua** (identitas berbeda) untuk uji cross-user
     (Buka artifact user A di browser/context user B — harus 404/403, bukan
     data). Gunakan browser profile terpisah, bukan mengubah database.
- Jangan mengubah saldo kredit atau entitlement di database untuk melewati
  batasan; jika kredit habis, isi lewat alur yang sah atau akun yang memang
  diberi kredit.

## 3. Model

- Registry **dinamis** dari database (`model_catalog` + `model_settings`),
  bukan hardcoded. Saat audit: 40 model + 2 alias (menurut D2), dengan
  sejumlah model inactive.
- Satu-satunya model yang **diverifikasi real-provider end-to-end oleh Phase 06**
  adalah:
  - `cor-prod/deepseek-v4-1-flash-1017` — tampil sebagai **DeepSeek V4.1 Flash 1017**, aktif.
- Model lain (Nemotron, Laguna, dll.) **belum di-smoke live di Phase 06**;
  jangan mengklaim kompatibilitas penuh. Phase 07 sebaiknya mengambil 1 model
  frontier-class dan 1 model ringan jika kredit memungkinkan, dan mencatat
  capability matrix aktual (tools / structured output / vision).
- Model premium terkunci oleh entitlement (`ERR-022`, aksi `upgrade-plan`)
  sesuai paket; ini perilaku yang benar, bukan bug.

## 4. Skill & routing yang aktif

Semua aktif (`src/lib/chat/skill-availability.ts`):

| Skill | ID internal | Artifact kind | Compare |
|---|---|---|---|
| Tanpa skill (chat normal) | `none` | — | Ya |
| Checklist | `checklist` | `checklist` | Ya |
| Plan (label UI "Plan"; ID tetap `prd-plan`, kind `prd` untuk kompatibilitas legacy) | `prd-plan` | `prd` | **Tidak** (single only) |
| Agent Skill | `agent-skill` | `agent-skill` | **Tidak** |
| Design Canvas | `design-canvas` | `design-canvas` | **Tidak** |

- **Native file (PDF/DOCX/XLSX) tidak memakai skill selector**: intent natural
  bahasa pengguna memicu tool `generate_document` (native tool calling) atau
  fallback fence ` ```zona-document ` untuk model tanpa tools.
- Artifact skill **tidak boleh** dikirim lewat `sendMessageCore` chat biasa;
  routing yang benar adalah `generateArtifactCore(s)`. Test membuktikan chat
  core menolak skill artifact dengan 400.
- Legacy artifact PRD (kind `prd`, judul/filename lama) harus tetap bisa dibuka.

## 5. Rute aktual untuk diuji

Aplikasi (file-based routes):

- `/` — landing/marketing
- `/pricing`
- `/faq`, `/bantuan`, `/privasi`
- `/auth/sign-in`, `/auth/sign-up`, `/auth/complete`
- `/chat` — chat baru
- `/chat/$conversationId` — workspace chat + artifact panel
- `/settings` — termasuk Analytics consent controls
- `/feedback`
- `/payment/$orderId` — hasil checkout
- `/banned`
- `/admin`, `/admin/models`, `/admin/users`, `/admin/credits`,
  `/admin/payments`, `/admin/feedback`, `/admin/audit-log` (butuh admin)
- `/healthz`, `/readyz`
- API artifact:
  - `GET /api/artifacts/$artifactId/versions/$versionId` (JSON/sandbox;
    `?download=1` untuk unduh; Design multi-frame → ZIP, single-frame → HTML)
  - `GET /api/artifacts/$artifactId/versions/$versionId/preview`
  - `GET /api/attachments/$attachmentId` (`?download=1`)
  - `POST /api/files/upload`, `/api/feedback/upload`, `/api/feedback/attachment`
  - Webhook pembayaran `/api/payments/mayar/webhook`,
    `/api/payments/midtrans/webhook`

## 6. Yang sudah terbukti otomatis (bukan berarti lolos browser)

Phase 06 menjalankan smoke **real provider** berikut dengan
`cor-prod/deepseek-v4-1-flash-1017` (bukti log di
`.superpowers/sdd/p6/*.log` — folder scratch git-ignored):

- Plan + Checklist + Agent Skill dalam satu run live (`ZONA_ARTIFACT_LIVE_SMOKE_MODEL`),
  40.6s: artifact tersimpan, assistant text natural, sha256 cocok, kredit terpotong.
- Design Canvas: 3 frame → revisi 1 frame (frame lain **identik persis**) →
  revisi semua → tambah frame → frameId invalid 400 → clarification path, 28.5s.
- PDF + DOCX + XLSX lewat chat pipeline (`P6_DOC_LIVE_MODEL`), 46.0s:
  binary lolos `validateGeneratedBinary`, teks PDF/DOCX terekstrak,
  worksheet XLSX valid, kredit terpotong.

Yang **belum** dan **wajib browser di Phase 07** dirinci di §7–§11.

## 7. Skenario browser wajib — chat, skill, artifact

### 7.1 Chat normal & regresi
- [ ] Chat teks biasa streaming, Markdown, code block + copy, tabel, KaTeX,
  Mermaid, citation/source, web search (dengan Tavily), file attachment.
- [ ] Composer tidak tertutup teks chat; tidak ada overflow horizontal;
  mobile keyboard tidak menutup composer.
- [ ] New chat, switch conversation, history reload, rename/delete conversation.
- [ ] Model selector + gating premium (akun free melihat lock/upgrade).
- [ ] Compare mode 2 model: dua kolom, status terpisah, tidak ada konten tercampur.

### 7.2 Plan
- [ ] Minta **5 jenis** intent: implementasi software, business plan, study
  plan, roadmap, product requirements. Pastikan struktur mengikuti intent
  (tidak selalu PRD kaku).
- [ ] Buka workspace Plan: judul benar, Markdown render, version selector,
  copy, download `.md`, expand, close.
- [ ] Minta revisi → versi baru muncul; versi lama tetap bisa dipilih/diunduh;
  refresh mempertahankan versi.
- [ ] Buka artifact PRD legacy (jika ada data lama) — harus render.

### 7.3 Checklist
- [ ] Generate checklist multi-bagian; item berasal dari model (bukan template statis).
- [ ] Centang/uncentang; progress bar/teks mengikuti jumlah centang aktual.
- [ ] Refresh & buka ulang workspace: centang **tidak hilang**
  (persistence localStorage per artifact+version).
- [ ] Revisi checklist: id yang sama tetap terjaga; centang yang masih relevan
  tidak hilang tanpa alasan; unduh merepresentasikan isi terkini.

### 7.4 Agent Skill
- [ ] Generate SKILL.md (mis. "skill code review"): frontmatter YAML valid,
  satu H1, ≥3 section substantif, tombol unduh menghasilkan `SKILL.md` asli.
- [ ] Revisi skill berhasil; versi tersimpan.
- [ ] Jika model mengeluarkan output invalid, perhatikan: sistem melakukan
  satu kali bounded correction atau menampilkan error terminal yang jelas —
  **bukan** dokumen skill hardcoded.

### 7.5 File native PDF/DOCX/XLSX
- [ ] "Buatkan laporan ini dalam PDF" dari percakapan biasa (tanpa memilih skill).
- [ ] "Buat surat dalam Word", "Buat spreadsheet pengeluaran".
- [ ] Unduh dan buka di reader asli (bukan sekadar ekstensi): PDF punya teks
  & layout; DOCX terbuka di Word/LibreOffice; XLSX terbuka di Excel/LibreOffice
  dengan sheet & angka.
- [ ] Revisi: "tambah sheet rekap" / "ubah laporan tadi jadi Word"
  (mode convert/fork); versi baru + histori; unduh versi historis dan latest.
- [ ] Preview dalam workspace (PDF/DOCX/XLSX) muncul; tidak ada fake download.
- [ ] Intent hanya bertanya "apa itu PDF?" **tidak** memicu pembuatan file.

### 7.6 Shared artifact workspace
- [ ] Buka Plan → Checklist → PDF → Design → kembali Plan: tidak ada konten stale,
  tidak ada header/sidebar ganda, judul & versi sesuai artifact.
- [ ] Resize panel, expand/collapse, close (artifact tidak terhapus),
  reopen (tidak regenerasi).
- [ ] Mobile: workspace menjadi full-screen/sheet yang bisa ditutup.

## 8. Skenario browser wajib — Design Canvas (fokus terbesar)

### 8.1 Generasi & kanvas
- [ ] Generate website 1 frame, website multi-frame, mobile 1 frame,
  mobile multi-frame. Jumlah & nama frame sesuai intent.
- [ ] Frame tidak overlap; initial viewport tidak mengecilkan desain jadi thumbnail.
- [ ] Pan (tool + Space-drag), zoom in/out, persentase, Fit, Arrange.
- [ ] Drag frame: **tidak melompat** saat drag mulai; posisi tersimpan
  (reload mempertahankan layout); tidak ada write DB per gerakan pointer
  (throttle/rate-limit layout).
- [ ] Zoom/pan/select **tidak** me-reload iframe dan tidak membuat versi baru.

### 8.2 Header & toggle (kontrak UI yang sudah disetujui)
- [ ] Header tunggal: judul · toggle icon-only Canvas/Code · `vN` selector ·
  download · expand · close. **Tidak ada tab/button Preview**, tidak ada navbar kedua.
- [ ] Toggle Canvas/Code icon-only dengan tooltip + aria-pressed.
- [ ] Toolbar: `[Select][Pan][Text][Arrange] | [−] 75% [+] [Fit]`, ikon kecuali persentase;
  tetap horizontal saat generasi berlangsung.

### 8.3 Monaco / Code mode **[BROWSER-07]**
- [ ] Monaco hanya dimuat saat masuk Code mode (cek Network: chunk
  `DesignCodeEditor-*.js` + worker `editor/html/css`).
- [ ] Syntax highlight HTML/CSS, line numbers, folding, search, undo/redo, copy.
- [ ] Tema mengikuti light/dark aplikasi; ganti tema tidak menghapus draft.
- [ ] Edit source → Save (tombol Simpan, bukan per ketikan) → Canvas sinkron.
- [ ] Draft kotor: toggle/close/switch artifact memicu guard; draft tidak hilang
  saat pindah frame/mode; download dimatikan saat draft kotor.
- [ ] Jika worker/Monaco gagal (bisa disimulasikan DevTools), Canvas & chat tetap jalan.

### 8.4 Inline text editing **[BROWSER-07]**
- [ ] Aktifkan Text tool → klik teks → edit plain text → Enter/commit, Esc/batal.
- [ ] Edit satu elemen dengan teks kembar **tidak** mengubah elemen lain.
- [ ] IME (jika relevan) tidak memecah komposisi; tidak ada AI call untuk edit manual;
  tidak ada versi per ketikan (satu versi saat commit).

### 8.5 Revisi AI kontekstual
- [ ] Design dengan frame Home/Menu/Checkout; pilih Menu (chip konteks muncul
  di composer, bisa dihapus); minta ubah Menu.
- [ ] Hanya Menu berubah; Home & Checkout identik (bisa bandingkan via Code/history).
- [ ] Revisi seluruh desain, tambah frame; revisi tanpa frame terpilih yang ambigu
  memicu **klarifikasi** (bukan menebak).
- [ ] Compare mode menolak Design Canvas dengan jelas (single-only).

### 8.6 Keamanan iframe **[BROWSER-07]**
- [ ] DevTools: iframe display punya `sandbox=""`; mode edit `sandbox="allow-scripts"`
  **tanpa** `allow-same-origin`.
- [ ] CSP frame: `default-src 'none'; script-src 'none'` (display) — tidak ada
  request jaringan dari dalam frame, tidak bisa baca cookie/storage induk,
  tidak bisa navigasi top-level, popup, atau submit form.
- [ ] Bridge hanya menerima pesan dengan `event.source` iframe yang benar,
  origin `null`, channel UUID sama, dan payload sesuai schema.
- [ ] Coba tempel HTML berisi `<script>`/`onerror`/`javascript:` lewat Code mode:
  validator menolak/menyanitasi; aplikasi induk tidak mengeksekusi script tersebut.

## 9. Compare mode

- [ ] Compare 2 model untuk chat biasa dan Checklist (satu-satunya artifact
  yang mengizinkan compare).
- [ ] Identitas model, pesan, status loading/error, artifact, versi, dan kredit
  terpisah; satu model gagal tidak menghapus hasil model lain.
- [ ] Buka artifact dari kolom A lalu artifact kolom B; revisi artifact yang
  sedang aktif tidak salah target.
- [ ] Batas jumlah model compare (maks 4) dan aturan kredit compare berlaku.

## 10. Analytics consent

- [ ] Notifikasi muncul bottom-right, **tanpa backdrop**, tidak menutupi composer
  (posisi mengikuti anchor composer + visualViewport) dan tidak mengganggu workspace.
- [ ] Unset → GA tidak dimuat (cek Network tidak ada `gtag/js`).
- [ ] Tolak → GA tidak aktif; Izinkan → GA termuat; Dismiss (×) **bukan** consent.
- [ ] Refresh: pilihan persist; notifikasi tidak muncul lagi setelah choice/dismiss session.
- [ ] Settings: tarik persetujuan (Tolak/tarik) → `ga-disable`, cookie `_ga*` dibersihkan.
- [ ] Mobile: notifikasi mengikuti safe area/keyboard dan tidak overflow.

## 11. Responsif, tema, performa, error

- [ ] Viewport: 375×812 (mobile), 768×1024 (tablet), 1440×900 (desktop).
  Tidak ada horizontal overflow, composer tidak ter-clip, workspace mobile usable.
- [ ] Light/dark: chat, composer, kartu artifact, workspace, semua renderer,
  dot grid, toolbar, Monaco, source explorer, tooltip, toast, consent.
- [ ] Network/console: tidak ada error/console error merah saat flow utama;
  peringatan worker/Monaco dicatat.
- [ ] Error path: hentikan paksa provider (mis. model salah/timeout) → status
  error terminal yang jelas, loading berhenti, Retry tidak membuat artifact/ganda
  atau kredit ganda; artifact valid terakhir tetap ada.
- [ ] Perhatikan performa: Monaco & renderer artifact hanya dimuat saat dibuka
  (bukti chunk lazy sudah ada di build); tidak ada spinner ganda/progres palsu.

## 12. Bukti yang wajib dikumpulkan Phase 07

Untuk setiap skenario: screenshot (sebelum/sesudah bila relevan), catatan
langkah, model yang dipakai, ID conversation/artifact (bukan rahasia),
console/network error, dan untuk file: file unduhan asli + hasil buka di reader.
Catat bug dengan format: fitur · reproduksi · expected · actual · severity
(P0–P3) · file/komponen terkait · bukti.

## 13. Batasan yang sudah diketahui dari Phase 06

1. **Browser interaction belum diverifikasi** (drag, pan/zoom feel, inline edit,
   IME, Monaco boot di bawah CSP nyata, responsive visual, tema) — semua ini
   sengaja ditunda ke Phase 07 oleh `p6.md` §42.
2. **R2 asli belum diuji**; smoke memakai in-memory mock. Unduhan via route
   tetap teruji integrasi dengan R2 mock + authorization.
3. **Pembayaran sandbox/production** (Mayar/Midtrans) di luar Phase 06;
   webhook punya tests idempoten tapi checkout nyata adalah ranah terpisah.
4. **Hanya DeepSeek 1017** yang di-smoke real-provider untuk artifact.
5. **Advisory dependency residual** (lihat report §J/K): mayoritas dev/build-only
   atau transitive yang tidak reachable (tar, esbuild, source-map-js, semver,
   js-yaml, parse5 nested, undici, unzipper, uuid, es-toolkit via mermaid,
   katex low). Critical runtime advisories sudah ditambal Phase 06.
6. **Full-suite di Windows** rentan timeout worker saat mesin sibuk; Phase 06
   menaikkan timeout boot boundary dan Testing Library async timeout.
   Jalankan suite saat mesin tidak menjalankan dev server/beban berat.
7. Tidak ada deployment, push, atau perubahan infra yang dilakukan Phase 06.
