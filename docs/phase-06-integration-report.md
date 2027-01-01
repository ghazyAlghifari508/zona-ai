# PHASE 06 — Integration, Hardening & Final Verification Report

Tanggal: 2027-01-01 · Branch `main` · Baseline awal `375a006` · HEAD akhir dicatat di §K.
Prompt: `docs/prompts/p6.md`. Phase ini **tidak** menambah fitur baru dan **tidak**
melakukan browser QA/Playwright live (dilarang §42 — itu Phase 07).

---

## A. Executive Summary

**Phase status: COMPLETE (untuk scope verifikasi teknis Phase 06).**

Artinya: seluruh audit statis, quality gates, integration/unit tests, security
review, dependency hardening, migration check, production build, dan bounded
real-provider smoke yang diminta Phase 06 sudah dijalankan dengan bukti.
**Bukan** berarti aplikasi sudah live-proven: seluruh interaksi visual/browser
(drag, pan/zoom feel, inline edit, IME, Monaco boot di CSP nyata, responsive,
tema) secara eksplisit ditunda ke Phase 07, dan R2 asli + checkout pembayaran
sandbox belum diuji di fase ini.

**Temuan kritis produk: tidak ada P0/P1 fungsional yang ditemukan** pada jalur
yang dapat diverifikasi tanpa browser. Audit mendalam pada area paling berisiko
(otorisasi artifact/download, isolasi HTML Design Canvas, editing bridge,
credit accounting, validasi binary dokumen, formula injection, consent
analytics, version CAS, layout persistence, lazy-loading) menunjukkan implementasi
Phase 01–05 sudah memadai dan didukung test. Karena itu tidak ada perubahan
kode produksi yang diperlukan; perubahan Phase 06 berupa:

1. Perbaikan **reliabilitas test infrastructure** (2 sumber flaky timeout).
2. **Patch dependency keamanan** (4 critical advisory ditutup).
3. **Penambahan test** smoke real-provider dokumen + skenario integrasi lintas-fitur.
4. **Dokumentasi** handoff Phase 07 + laporan ini.

**Critical findings saat audit:** 4 dependency critical (OAuth account takeover
better-auth, reflected XSS server-function TanStack Start, RCE dev-server Vite,
OAuth state magic-link) — **semua sudah ditambal** (lihat §D/§K).

**Remaining release blockers / syarat live:**

- Phase 07 browser QA pada seluruh skenario di `docs/phase-07-live-test-handoff.md`.
- Smoke R2 asli (Phase 06 memakai in-memory R2 mock untuk test).
- Env produksi lengkap + PostgreSQL TLS terverifikasi (P4 sudah verifikasi di host produksi).
- Verifikasi checkout Mayar/Midtrans jika pembayaran ikut launch.
- Keputusan atas advisory dependency residual (mayoritas build-only/unreachable, §J).

**Kesiapan teknis:** codebase dalam keadaan hijau (typecheck, lint, 1984 test,
build) dan aman untuk masuk Phase 07. **Kesiapan produksi live:** belum dapat
diklaim dari fase ini.

---

## B. Verifikasi Phase 01–05 (actual code, bukan sekadar laporan lama)

| Phase | Klaim laporan lama | Verifikasi Phase 06 |
|---|---|---|
| **01 — Skill Recovery & Artifact Workspace** | Plan rename, Checklist, Agent Skill, lifecycle, shared workspace, revisi | **TERVERIFIKASI.** Registry `src/lib/chat/skills.ts`: 4 skill + `none`; label `Plan` dengan id internal `prd-plan` & kind `prd` dipertahankan (legacy aman). Workspace state reducer, header tunggal, versioning, dan artifact core ditelusuri + dites. Live smoke Plan/Checklist/Skill lulus. |
| **02 — Analytics Consent & Chat UX** | Consent non-blocking bottom-right, persist, privacy | **TERVERIFIKASI.** `AnalyticsConsentManager` + `useConsentPlacement` (anchor composer + visualViewport + ResizeObserver), GA hanya init saat `granted`, path disanitasi ke template rute, event tanpa payload konten, `disableAnalytics` membersihkan cookie `_ga`. |
| **03 — Native File Generation** | PDF/DOCX/XLSX binary asli, preview, revisi, storage | **TERVERIFIKASI.** Generator terkontrol (pdfkit/docx/exceljs), `binary-validator` (magic bytes, struktur OOXML, larangan makro/action PDF), `formula-safety` (allowlist fungsi + anti DDE/UNC/injection). Live smoke 3 format lulus dengan file yang dapat diekstrak/dibaca. |
| **04 — Design Canvas Foundation** | Skill, HTML/CSS AI, multi-frame, pan/zoom, arrange, isolasi, persist, download | **TERVERIFIKASI (domain + live generation).** `html-safety.ts` allowlist ketat, CSP frame lockdown, sandbox iframe, ZIP builder aman, layout persistence tanpa versi baru. Live generate 3 frame lulus. Interaksi pointer/visual tetap Phase 07. |
| **05 — Design Editing & Code Editor** | Toggle icon-only, Monaco, sinkronisasi, revisi kontekstual, inline edit, bridge, revisi frame, history | **TERVERIFIKASI (kode + test + live revision).** Header contract sesuai; Monaco lazy chunk + worker + tema; CAS 409; bridge schema/channel; revisi frame dengan equality frame lain **terbukti live**; inline-edit bridge ditelusuri. Pengalaman ketik/IME/Monaco boot nyata tetap Phase 07. |

Temuan laporan lama yang masih berlaku sebagai hutang: browser QA P2/P5, sandbox
checkout pembayaran, model SubQ (upstream 402), dan advisory dependency —
semua dicatat ulang di handoff.

---

## C. Feature Verification Matrix

Legenda: ✅ verified (kode+test/live) · 🟡 verified statis/unit, browser pending · 🔴 gagal · ⛔ blocked.

| Fitur | Implementasi | Unit | Integration | Real provider | Browser | Readiness |
|---|---|---|---|---|---|---|
| Normal chat / streaming / markdown | ✅ | ✅ | ✅ | ✅ (P5 smoke + model ping) | ⏳ Phase 07 | ✅ untuk Phase 07 |
| Skill registry & availability | ✅ | ✅ `skills.test` | ✅ | — | ⏳ | ✅ |
| Plan (general-purpose) | ✅ prompt anti-template | ✅ `prd-artifact` | ✅ `artifact` + Scenario A | ✅ live | ⏳ render/download UI | ✅ |
| Checklist (state, progress, revisi) | ✅ | ✅ `checklist*` | ✅ Scenario A | ✅ live | ⏳ centang di browser | ✅ |
| Agent Skill (SKILL.md) | ✅ | ✅ validasi | ✅ `artifact` | ✅ live | ⏳ | ✅ |
| PDF generation | ✅ | ✅ generator/validator | ✅ pipeline + security | ✅ **live binary** | ⏳ buka di viewer | ✅ |
| DOCX generation | ✅ | ✅ | ✅ pipeline | ✅ **live binary** | ⏳ | ✅ |
| XLSX generation + formula safety | ✅ | ✅ formula-safety | ✅ pipeline | ✅ **live binary** | ⏳ | ✅ |
| Intent routing file tanpa skill | ✅ | ✅ intent | ✅ pipeline (`skillId:'none'`) | ✅ live prompt NL | ⏳ | ✅ |
| Shared artifact workspace | ✅ | ✅ workspace-state | ✅ workspace/artifact | — | ⏳ transisi artifact | ✅ logika |
| Version history / CAS / restore | ✅ | ✅ | ✅ revision (409, immutable) | ✅ live design v1–v4 | ⏳ UI selector | ✅ |
| Download & authorization | ✅ | — | ✅ download + cross-user | — | ⏳ unduh nyata | ✅ |
| Design Canvas generation | ✅ | ✅ domain/safety | ✅ persistence/generation | ✅ **live 3 frame** | ⏳ | ✅ |
| Design revisi kontekstual | ✅ | ✅ editing/protocol | ✅ revision + clarification | ✅ **live (frame equality)** | ⏳ chip/UX | ✅ |
| Inline text editing | ✅ bridge + parse5 | ✅ `design-editing` | — | — | ⏳ **wajib Phase 07** | 🟡 |
| Monaco Code mode | ✅ lazy + worker + tema | ✅ editor workspace | — | — | ⏳ **wajib Phase 07** | 🟡 |
| Canvas/Code toggle & header | ✅ | ✅ `design-editor-workspace` | — | — | ⏳ | ✅ logika |
| Compare mode (chat + checklist) | ✅ | ✅ compare/credits | ✅ artifact-compare (4 model, partial failure) | — | ⏳ | ✅ logika |
| Credit accounting | ✅ reserve/refund idempoten | ✅ credits(-compare) | ✅ live potong kredit | ✅ live | — | ✅ |
| Analytics consent | ✅ | ✅ analytics + manager + state | ✅ | — | ⏳ posisi mobile | ✅ |
| AuthZ / cross-user isolation | ✅ SQL ownership | ✅ security | ✅ download/workspace/mentions | — | ⏳ dua akun | ✅ |
| HTML/iframe/bridge security | ✅ | ✅ html-safety + protocol | ✅ security | — | ⏳ CSP/DevTools | ✅ desain |
| Responsive / tema | ✅ kelas responsif + token | ✅ theme + layout tests | — | — | ⏳ **Phase 07** | 🟡 |

---

## D. Bugs Discovered and Fixed

Tidak ada bug fungsional produk P0/P1 yang tereproduksi pada lapisan otomatis.
Dua masalah reliability test dan satu set kerentanan dependency ditemukan &
diperbaiki:

### D1. Flaky timeout `artifact-client-boundary` (reliability gate)
- **Severity:** P2 (menghasilkan false-red pada full suite, bukan bug produk).
- **Expected:** test boundary import Vite selesai dalam timeout yang wajar.
- **Actual:** gagal `Test timed out in 30000ms` saat full-suite paralel; focused run lulus 22.18s.
- **Root cause:** test me-boot Vite dev server + transform graph; durasi inheren 21–35s dan melampaui 30s saat mesin terbebani.
- **Fix:** timeout test 30s → 120s (`tests/integration/artifact-client-boundary.test.ts`). Assertion boundary **tidak diubah**.
- **Verifikasi:** focused PASS; full run final file ini PASS. Commit `1d15e25`.

### D2. Flaky `design-editor-workspace` (Testing Library timeout)
- **Severity:** P2 (false-red di bawah full-suite load).
- **Actual:** `preserves source draft...` gagal pada 1301ms saat full run yang di-kill; isolated file 4/4 lulus 26.4s.
- **Root cause:** `findByRole`/`waitFor` default `asyncUtilTimeout` 1000ms; initial fetch + render di bawah beban penuh bisa lebih lama.
- **Fix:** `configure({ asyncUtilTimeout: 5_000 })` di `tests/setup.ts` — toleransi waktu, **bukan** pelonggaran assertion.
- **Verifikasi:** file 4/4 PASS; full run final 0 failed. Commit `27ab790`.

### D3. Kerentanan dependency (security hardening)
- **Severity awal:** 4 critical.
- **Fix & verifikasi:** lihat §K. `bun audit` turun **100 → 70 advisories, critical 4 → 0**.
- Tidak ada kode aplikasi yang diubah untuk ini; typecheck + full suite + build dijalankan ulang setelah upgrade.

### D4. Test coverage gap yang ditutup
- `tests/integration/native-documents-live.test.ts` (baru): smoke real-provider PDF/DOCX/XLSX lewat `sendMessageCore` dengan DB schema terisolasi + R2 in-memory, env-gated `P6_DOC_LIVE_MODEL`. Commit `b00341e`.
- Scenario A lintas-fitur di `tests/integration/artifact.test.ts`: Plan create → revisi v2 → Checklist dalam conversation sama → daftar artifact (2, versionCount 2/1) → byte v1≠v2 → progress checklist. Commit `2659139`.
- Scenario C di `tests/integration/native-documents-persistence.test.ts`: XLSX v1 (1 sheet) → revisi v2 (tambah sheet Rekap) → 2 versi + attachment berbeda → sourceSpec historis/lates → kedua binary tetap tersimpan & tervalidasi → struktur workbook benar. Commit `ae0015f`.
- Scenario B (Plan→PDF→DOCX) dan E/F/G dipetakan ke test eksisting di §M/handoff: konversi DOCX→PDF fork + revisi dokumen (`native-documents-persistence`), PDF/DOCX pipeline + compare (`native-documents-pipeline`), isolasi conversation (`conversation-cache-isolation`, `artifact-workspace`, `artifact-context`), failure/retry/cancel (`artifact-revision`, `native-documents-pipeline`, `compare-terminal`), dan compare 4-model + partial failure (`artifact-compare`).

---

## E. Security Report

- **Authentication:** `getAuthSession(request)` dipanggil di setiap core/route; `checkUserNotBanned` pada mutasi. Tidak ada aksi artifact yang hanya mengandalkan visibilitas klien.
- **Authorization / IDOR:** query artifact/version/attachment di-join ke `conversations.userId` dan difilter `artifacts.userId`/`attachments.userId` (artifact-repository). Test `artifact-workspace` ("rejects another user and mismatched cross-conversation pairs"), `artifact-download` ("denies other users"), dan `artifact-mentions` (cross-user/cross-conversation) membuktikan penolakan.
- **Download security:** route versi & attachment memvalidasi UUID, ownership, status ready; header `X-Content-Type-Options: nosniff`, `Cache-Control: private`, filename di-sanitize + RFC5987; design download memakai CSP `sandbox`; ZIP design hanya berisi frame HTML + README dengan nama entry yang di-sanitize (`..`/path separator dibuang, dedup).
- **HTML isolation:** model HTML dianggap untrusted. `validateDesignFrameHtml` memakai allowlist tag/atribut, melarang `on*`, `srcdoc`, `formaction`, `target`, URL eksternal (href hanya fragment `#`, img hanya data URL bounded), CSS berbahaya (`@import`, `expression`, `javascript:`, `behavior`, `-moz-binding`, `@font-face`), plus batas elemen/depth/ukuran.
- **Iframe:** display `sandbox=""` (script mati); edit `sandbox="allow-scripts"` tanpa `allow-same-origin` (origin opaque). CSP frame `default-src 'none'; script-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'`.
- **Editing bridge:** skrip bridge trusted (bukan dari model); `readBridgeMessage` menuntut `event.source === iframe.contentWindow`, `event.origin === 'null'`, channel UUID sama, dan zod strict schema (elementId numerik, teks ≤12k). Payload hanya `{type, channel, elementId, text}`.
- **File generation:** tidak ada eksekusi kode model; spec JSON divalidasi zod; binary divalidasi magic-byte/OOXML; formula XLSX memakai allowlist fungsi dan menolak DDE/UNC/URL/prefix `+`/`@`.
- **Analytics privacy:** GA dimuat hanya setelah consent `granted`; default consent denied; `ad_*` denied; path percakapan disanitasi menjadi `/chat/:conversationId`; event hanya nama tetap tanpa isi chat/artifact; withdrawal membersihkan cookie `_ga`.
- **Rate limiting:** chat/compare/upload/search + bucket khusus artifact (`prd`, `agent-skill`, `design-canvas`, layout 60/menit) dan design-source 20/menit.
- **Residual:** pengujian dua akun nyata di browser & CSP/bridge DevTools adalah item Phase 07; R2 signed URL/kebijakan bucket asli belum diaudit live; advisory dependency residual §J.

---

## F. AI Generation Report

- **Natural assistant responses:** tidak ditemukan respons percakapan hardcoded di jalur AI. Satu-satunya string statis adalah **status fungsional** `ArtifactProgress` (Menyiapkan/Memvalidasi/Menyimpan/Gagal/Dibatalkan) yang memang merepresentasikan state dan komponennya `return null` pada phase `completed`. Satu-satunya `content` statis di server adalah **correction prompt** `role:'user'` untuk memperbaiki JSON/skill yang invalid — bukan pesan assistant.
- **Streaming lifecycle:** parser envelope memisahkan assistant text dari payload artifact; event `artifact-status/-created/-done/-error`; settlement dokumen native memperlakukan artifact yang sudah commit sebagai selesai; retry/cancel/refund tercakup test.
- **Correction bounded:** maksimal satu kali correction (dokumen & skill), dengan batas byte output; correction gagal → terminal `failed`, tidak ada loop tak terbatas.
- **Model routing:** model dipakai apa adanya via 9Router; entitlement premium ditegakkan (`assertModelEntitlement`, ERR-022); tidak ada penggantian model diam-diam.
- **Provider compatibility:** hanya `cor-prod/deepseek-v4-1-flash-1017` yang diuji live Phase 06. Model ini terbukti: envelope artifact Plan/Checklist/Skill, design multi-frame + revisi + klarifikasi, dan native document tool-calling. **Tidak** ada klaim semua model kompatibel.
- **Failure & credits:** reserve-then-settle/refund; idempoten per `generationRunId`; compare memakai batch reservation + deteksi partial charge 409; insufficient credits → ERR-019 tanpa artifact.

---

## G. Artifact Report

- **Plan:** Markdown bebas-struktur sesuai intent (prompt eksplisit melarang memaksa kerangka PRD); judul dari H1; filename `Plan-*.md`; revisi membuat versi baru, versi lama immutable; legacy kind `prd` tetap didukung.
- **Checklist:** JSON model → Markdown kanonik dengan marker id stabil; id duplikat didedup; progress murni dari centang; state centang di `localStorage` per `(artifactId, versionId)` dengan migrasi legacy & copy state antar-revisi.
- **Agent Skill:** frontmatter YAML (name slug + description), 1 H1, ≥3 H2 substantif, body ≥600 char, cap 64KB, normalisasi fence; output `SKILL.md`.
- **PDF/DOCX/XLSX:** binary asli (live-verified magic bytes + ekstraksi teks/worksheet), MIME & ekstensi benar, preview lazy, download terotorisasi, revisi/convert/fork dengan source_spec.
- **Design Canvas:** dokumen JSON `schemaVersion:1` dengan frame id stabil; meta frame (id/nama/dimensi/posisi) di `designMeta`; HTML tervalidasi; download single HTML / multi ZIP.
- **Version history:** `artifact_versions` immutable + `revisionOrigin`; CAS `expectedCurrentVersionId` (409); layout pan/zoom/arrange **tidak** membuat versi (hanya kolom `layoutState`); manual save & AI revision membuat versi; restore didukung.
- **Persistence:** R2 untuk binary + DB metadata/versi; hash sha256 diverifikasi saat baca; integritas mismatch → fail closed.

---

## H. UI/UX Consistency Report

- Satu `ArtifactHeader` untuk semua jenis: judul + model, toggle Canvas/Code icon-only (aria-pressed + tooltip), version select, copy (non-binary), download (dimatikan saat draft kotor), expand, close.
- Toolbar Design sesuai kontrak `[Select][Pan][Text][Arrange] | [−] % [+] [Fit]`, horizontal, tanpa card wrapper per aksi.
- Konsisten token ZonaLLM (hairline border, radius, Notion Blue untuk aksi/aktif), tanpa shadow berlebih/neon/glassmorphism.
- Loading memakai status fungsional yang sama; tidak ada persentase palsu; skeleton hanya saat konten belum ada.
- Consent card bottom-right tidak memblokir composer (pengukur anchor) dan adaptif mobile.
- **Belum diverifikasi:** keselarasan visual pixel, overflow mobile nyata, feel drag/zoom, dan tema pada Monaco/iframe — Phase 07.

---

## I. Performance Report

- **Code splitting (bukti build):** `DesignCanvasPreview` chunk ~211 KB; `DesignCodeEditor` ~3.1 MB (Monaco) terpisah dan hanya di-load di Code mode; worker Monaco `editor` 260 KB / `html` 700 KB / `css` 1.0 MB; previewer PDF/DOCX/XLSX masing-masing chunk lazy kecil; mermaid/katex/echarts ter-pisah.
- **Normal chat tidak memuat Monaco atau renderer artifact** (semua `lazy()`).
- **Resource guards:** batas byte HTML per-frame/total, jumlah frame/elemen/kedalaman, ukuran dokumen & ZIP, concurrency inference 6 / document 1, timeout generasi, rate limit layout & source.
- Tidak ada browser/headless render di server, tidak ada write DB per pointer/keystroke (drag di-throttle + rate limit; save source eksplisit).
- **Tidak ada benchmark RAM/CPU/latency baru** yang dikarang; pengukuran resource produksi diserahkan ke Phase 07/ops. Catatan: full Vitest di Windows butuh mesin tidak terbebani (worker timeout saat load).

---

## J. Quality Gate Results

| Gate | Command | Hasil |
|---|---|---|
| Typecheck | `bun x tsc --noEmit` | **PASS**, 0 error (setelah semua perubahan) |
| Lint | `bun x biome check ./src` | **PASS**, 424 file, no fixes |
| Baseline awal | `bun x vitest run` (dep lama, vitest 4.1.11) | 249 file: **1981 passed / 79 skipped / 1 failed**, 1619.77s |
| Full suite setelah perbaikan dep+infra | `bun x vitest run` (vitest 4.1.12) | 250 file: **241 passed / 9 skipped**; test **1982 passed / 82 skipped / 0 failed**, 1265.45s (`full-suite-final2.log`) |
| Full suite + Scenario A | `bun x vitest run` | 250 file: **241 passed / 9 skipped**; test **1983 passed / 82 skipped / 0 failed**, 1079.86s (`full-suite-final3.log`) |
| Scenario C (setelah run di atas) | `vitest run native-documents-persistence` | file **2 passed** (chain revisi XLSX + retensi binary); tsc+biome bersih |
| Full suite konfirmasi akhir (mencakup Scenario C) | `bun x vitest run` | 250 file: **241 passed / 9 skipped**; test **1984 passed / 82 skipped / 0 failed**, 1241.19s (`full-suite-final5.log`) |
| Production build | `bun run build` | **PASS** (vite client+server, extract-worker 3.15 MB, copy font DejaVu) |
| Migration check | `bun x drizzle-kit check` | **"Everything's fine"**; 41 migrasi (0000–0040) ter-apply di DB dev |
| Dependency audit | `bun audit` | **70 advisories (0 critical, 38 high, 24 mod, 8 low)** dari 100 (4 critical) |
| Boot smoke produksi | `NODE_ENV=production bun .output/server/index.mjs` | `/healthz` **200** `{"status":"ok"}`; `/` **200** 40.632 B; `/readyz` **503** (TLS verify-full vs PG lokal non-TLS — limitasi env lokal) |
| Real provider | 9Router `localhost:20128` | `/v1/models` 200; model `cor-prod/deepseek-v4-1-flash-1017` |

**Catatan exit code:** harness melaporkan exit 1 pada beberapa perintah karena
PowerShell menangkap output stderr (warning jsdom "Not implemented", banner bun);
ringkasan Vitest sendiri menunjukkan 0 failed.

**Residual dependency advisories (tidak di-upgrade mayor):** `tar`, `esbuild`,
`source-map-js`, `semver`, `js-yaml` (build/dev-only via toolchain); `undici`
(fitur WebSocket/cache/TLS tertentu yang tidak dipakai); `unzipper` (Zip Slip
butuh ekstraksi filesystem — aplikasi hanya baca entry in-memory); `uuid`
(bounds check tidak terpakai); nested `parse5` v7 (jsdom/hast lama; parse5
direct sudah 8.1.1); `es-toolkit` via mermaid (butuh mermaid 13 mayor);
`katex` low (butuh 0.18/0.19 + cek rehype-katex). Keputusan: dicatat sebagai
hutang/accepted untuk hardening terjadwal, bukan blocker fungsional Phase 06.

---

## K. Repository Changes

**Commits Phase 06 (urut):**

1. `1d15e25` `test(artifacts): give vite server boot boundary test a load-safe timeout`
2. `b00341e` `test(documents): add env-gated real-provider PDF/DOCX/XLSX smoke`
3. `b225ffb` `chore(deps): patch better-auth 1.7.32, zod 4.6.7, mammoth 1.13.1 security advisories`
4. `4d2a189` `chore(deps): patch tanstack start 1.168.61 and align router 1.170.42 for server-fn XSS advisory`
5. `3b19319` `chore(deps): patch vite 8.2.6 and vitest 4.1.12 dev advisories`
6. `881c4e7` `chore(deps): override dompurify to 3.5.3 for mermaid transitive advisory`
7. `27ab790` `test: raise testing-library async timeout for loaded full-suite runs`
8. `2659139` `test(artifacts): add cross-feature planning workflow scenario A`
9. `feeba64` `docs(phase06): add Phase 07 live testing handoff`
10. `ae0015f` `test(documents): add spreadsheet revision and historical binary retention scenario C`
11. docs: laporan Phase 06 (file ini).

**File berubah:**

- `tests/integration/artifact-client-boundary.test.ts` (timeout)
- `tests/integration/native-documents-live.test.ts` (baru, 272 baris)
- `tests/integration/artifact.test.ts` (+208 Scenario A)
- `tests/integration/native-documents-persistence.test.ts` (+Scenario C + import)
- `tests/setup.ts` (Testing Library timeout)
- `package.json`, `bun.lock` (dependency + override dompurify)
- `docs/phase-07-live-test-handoff.md` (baru)
- `docs/phase-06-integration-report.md` (file ini)

**Dependency versions:** better-auth `1.7.2→1.7.32`; zod `4.4.3→4.6.7`;
mammoth `1.12.2→1.13.1`; @tanstack/react-start `1.168.49→1.168.61`;
@tanstack/react-router `1.170.32→1.170.42`; vite `8.2.2→8.2.6`;
vitest `4.1.11→4.1.12`; override `dompurify→3.5.3`.

**Migrasi database:** TIDAK ada migrasi baru Phase 06 (skema 0037–0040 dari fase
sebelumnya sudah lengkap; total 41).

**Kode produksi `src/`:** tidak ada perubahan — audit tidak menemukan defect
produk dalam scope verifikasi non-browser.

---

## L. Production Readiness

**Langkah deploy yang dibutuhkan (berdasarkan arsitektur aktual):**

1. `bun install` (lockfile berubah) lalu `bun run build`.
2. Jalankan migrasi `bun run db:migrate` terhadap PostgreSQL produksi (butuh extension `vector` + `pgcrypto`, TLS).
3. Sediakan env produksi lengkap (skema `src/lib/env.server.ts`): `NODE_ENV=production`, `APP_URL` & `BETTER_AUTH_URL` origin HTTPS yang sama, `BETTER_AUTH_SECRET` acak (bukan placeholder), `ADMIN_EMAILS`, `DATABASE_URL` TLS, `NINE_ROUTER_*`, `R2_*`, `TAVILY_API_KEY`, dan kunci pembayaran bila aktif (Midtrans production butuh `MIDTRANS_SIGNATURE_SECRET_KEY`).
4. Sajikan `.output/server/index.mjs` (start script memakai `--no-env-file`; process manager harus menyuntik env), reverse proxy meneruskan SSE tanpa buffering dan timeout panjang.
5. Pastikan asset worker Monaco/PDF ter-serve dari `.output/public/assets`.
6. Verifikasi `/healthz` (statis) dan `/readyz` (DB) di host.

**Skill availability recommendation:** Plan, Checklist, Agent Skill, PDF/DOCX/XLSX,
dan Design Canvas **boleh diaktifkan** untuk Phase 07 karena generation,
persistence, authorization, validasi, dan error handling-nya terbukti.
**Catatan:** kualitas interaksi browser (terutama Design Canvas drag/inline-edit
dan Monaco) belum ditandai final sampai Phase 07.

**Rollback:** semua perubahan Phase 06 additive/test/dependency; rollback kode
ke `375a006` + `bun install` ulang lockfile lama. Tidak ada migrasi destruktif
dan tidak ada perubahan skema.

**Bukan blocker teknis Phase 07, tapi blocker launch publik:** browser QA,
R2 asli, env/TLS produksi, pembayaran, dan keputusan advisory residual.

---

## M. Phase 07 Handoff (ringkasan)

Dokumen lengkap: **`docs/phase-07-live-test-handoff.md`** — berisi rute aktual,
akun yang dibutuhkan, model terverifikasi, skill & routing, daftar skenario
browser (chat, Plan, Checklist, Agent Skill, PDF/DOCX/XLSX, workspace, Design
Canvas, Monaco, inline edit, revisi kontekstual, compare, consent, responsive,
tema, error), skenario keamanan DevTools, viewport, bukti yang wajib
dikumpulkan, dan batasan yang diketahui.

Phase 06 **tidak** menjalankan browser automation dan **tidak** membuat
screenshot/bukti visual; item browser-dependent ditandai jujur sebagai
pending Phase 07. Tidak ada deployment, push, atau perubahan konfigurasi
infra yang dilakukan.
