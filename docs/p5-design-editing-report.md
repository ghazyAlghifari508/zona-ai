# PHASE 05 - Design Canvas Editing & Code Editor

## 1. Phase Status: COMPLETE

**COMPLETE.** Seluruh requirement fungsional, keamanan, persistence, clarification, retry overlay, manual/inline/code editing, unit/integration regression, security audit, dan bounded real-model smoke (`cx/gpt-6-luna`) untuk Phase 05 telah diimplementasikan dan diverifikasi pasca-edit terakhir (`641f3c7`).

Batasan cakupan sesuai mandat:
- Browser QA (`Playwright` / interaksi DOM/Monaco/iframe live) sengaja tidak dijalankan sesuai larangan eksplisit `docs/prompts/p5.md` bagian 38; seluruh item browser-dependent didokumentasikan secara jujur pada bagian 38 di bawah.
- Verifikasi real provider (`design-real-provider.test.ts`) menggunakan schema PostgreSQL terisolasi, fixture auth, dan object-storage fixture in-memory; R2 live production tidak disentuh.
- Tidak ada deployment atau pengerjaan Phase 06.

---

## 2. Phase 04 Prerequisite Verification

- Phase 01: Envelop percakapan/artifact, natural assistant text, SSE lifecycle, dan credit reservation/refund (`artifact-generation.ts`, `artifact-stream.ts`, `artifact-generation-protocol.ts`) diverifikasi tetap kompatibel.
- Phase 02: Shared artifact layout (`ArtifactCanvas.tsx`, `ArtifactHeader.tsx`), version selector, `Composer.tsx` mention dispatch, dan owner-scoped repository reads (`artifact-repository.ts`) digunakan bersama oleh seluruh jenis artifact.
- Phase 03: Native PDF/DOCX/XLSX pipeline, persistence, dan security (`native-documents-*.test.ts`) serta `document-execution.ts` reachability diverifikasi lulus penuh.
- Phase 04: Canonical `DesignCanvasDocument`, stable frame IDs, `html-safety.ts`, iframe renderer, toolbar, layout/viewport persistence, ZIP/HTML download, dan version association diverifikasi pada source aktual serta lewat suite `design-canvas-domain`, `design-canvas-ui`, `design-canvas-generation`, dan `design-canvas-persistence`.

## 3. ZonaLLM Repository Investigation Findings

- Canonical store (`DesignCanvasDocument` `schemaVersion: 1`) menyimpan `frames[]` dengan `id`, `title`, `html` self-contained, serta `position` / viewport terpisah sehingga editor dan renderer berbagi sumber tunggal yang aman.
- Baseline regression ditemukan dan dituntaskan pada:
  1. Scope ambigu/negasi/campuran di `resolveDesignRevisionScope` yang sebelumnya langsung mengembalikan validation error `400` alih-alih klarifikasi percakapan dari selected model.
  2. Retry handler (`retryArtifactGenerationCore` + `handleRetryArtifact`) yang belum memakai lifecycle `designFrameIds` overlay secara seragam dengan initial revision.
  3. Audit keamanan `security.test.ts` yang gagal pada `src/server/core/document-execution.ts` (2 baseline failures) karena modul delegated core tersebut belum tercantum dan belum dibuktikan reachability pemanggil terautentikasinya (`chat.ts`).
  4. Legacy integration tests (`compare.test.ts`, `search.test.ts`, `rag.test.ts`, `chat.test.ts`) yang bergantung pada model retired `gcli/grok-4.7` di live `model_catalog`, serta `admin-users.test.ts` yang memakai tanggal kedaluwarsa hardcoded `'2026-12-31T23:59:59.000Z'` pada sistem bertahun `2027`.
  5. Model `cx/gpt-6-luna` sempat gagal pada revisi berurutan karena trailing assistant placeholder kosong di `buildModelHistory` dan omission newline sebelum `<<<ZONALLM_END_ARTIFACT>>>`, yang keduanya kini ditangani di pipeline protokol.

## 4. Specenter Reference Investigation Findings

Checkout lokal `C:/Coding/Web Development/saas/specenter` diperiksa pada workspace, canvas, frame, editing-bridge, frame-document, content-editing, content-revision, dan schema/test terkait:
- Selection frame terpilih dan active version disimpan di workspace sementara overlay UI terpisah dari HTML kanonik.
- Editing bridge memakai opaque-origin iframe, CSP per-sesi, validasi session/frame/artifact/version/window, serta `postMessage` terstruktur.
- Source inspection dialog bawaan referensi tidak menggantikan editor kode penuh, dan bridge referensinya memiliki permukaan command/property yang lebih luas beserta risiko DOM path drift antar versi.

## 5. Reusable Implementation yang Diadaptasi

- Diadaptasi konsepnya ke arsitektur ZonaLLM: selection identity, opaque-origin bridge, UUID channel validation per base version/source, source-aware target edit, dan version-bound revision.
- Tidak disalin: runtime bridge luas, property editor, `prototype-navigation`, mock generation, maupun relaxed CSP. ZonaLLM memakai `parse5` source offsets untuk plain-text leaf editing, hash script tetap yang kompatibel dengan CSP ketat aplikasi, dan Monaco terintegrasi penuh.

## 6. Final Editing Architecture

```text
Canonical DesignCanvasDocument (HTML per frame)
         |                                 |
Canvas --+-- Monaco draft (per frameId)    +-- selected model revision / clarification
         |                                 |
Inline text bridge (parse5 offsets)        |
         |                                 |
         +-------> owned artifact + expectedCurrentVersionId (409 CAS)
                           |
             immutable R2 snapshot + DB artifact_versions
                           |
              Canvas / Code / Download / Pulihkan
```

Clarification path (ambiguous/negated/mixed structural requests):
`classifyDesignRevisionScope` -> `prepareDesignRevision` -> `executeDesignScopeClarification` -> selected model streams contextual question (`skillId: 'none'`, `clarification: true`, `X-Clarification: 1`) without creating `artifactVersions` or attachments -> user follow-up sends explicit revision target via `pendingDesignClarification` (`isDesignClarificationFollowUp`).

## 7. Canonical Source Document Strategy

- `DesignCanvasDocument` tetap canonical JSON `schemaVersion: 1` dengan stable frame IDs, HTML self-contained per frame, serta layout (`x`, `y`, `width`, `height`) terpisah.
- Kedua jalur mutasi (`applySourceEdits` untuk manual/inline dan `applyDesignRevision` untuk AI) memvalidasi struktur JSON, aggregate byte limits (`contracts.ts`), dan HTML safety sebelum finalization.

## 8. Canvas/Code Toggle Implementation

- Kontrol icon-only Canvas/Code ditempatkan pada shared header `ArtifactHeader.tsx` tanpa tab Preview tambahan dan tanpa navbar kedua.
- Mempunyai accessible label, active state, dan keyboard focus. Workspace yang sama melayani seluruh tipe artifact.

## 9. Monaco Integration

- `monaco-editor@0.52.2` dibundel lokal via Vite ESM dalam lazy chunk terpisah (`DesignCodeEditor.tsx`) di balik `DesignEditorBoundary.tsx` (error boundary + fallback ke Canvas).
- Worker editor, HTML, dan CSS lokal dibangun via Vite `?worker` (`worker-src 'self'`), tanpa CDN eksternal.

## 10. Adaptive Editor Theme

- Tema editor kustom `zonallm-light` dan `zonallm-dark` pada `DesignCodeEditor.tsx` disinkronkan dengan `useTheme()` milik ZonaLLM.
- Perubahan tema menerapkan `monaco.editor.setTheme` tanpa membuang model/viewState frame yang sedang dibuka.

## 11. Source File Navigation

- Explorer di sisi editor menampilkan satu file per frame dengan penamaan konsisten terhadap ekspor HTML/ZIP serta key model Monaco berdasarkan `frame.id`.
- Pemilihan file di explorer men-sync selection frame aktif tanpa menciptakan file virtual non-kanonik.

## 12. Manual Source Editing

- Perubahan kode HTML/CSS di Monaco disimpan sebagai draft in-memory per `frameId`.
- Save eksplisit mengirim patch tervalidasi ke `saveDesignSourceCore` (tanpa write per ketikan karakter dan tanpa AI call).

## 13. Canvas and Code Synchronization

- Canvas selalu merender canonical snapshot terpersisted; Code menampilkan draft aktif atau snapshot kanonik terbaru.
- Canvas tetap terpasang di DOM saat mode Code dan Monaco model dipertahankan selama workspace aktif. Setelah Save atau AI commit, `currentVersionId` dan query cache diperbarui sehingga Canvas dan Code sinkron ke versi baru.

## 14. Draft dan Save Lifecycle

- Draft in-memory bertahan saat berpindah antara Canvas dan Code maupun antar file frame.
- Tersedia aksi eksplisit Save dan Discard; aksi Download, pindah versi/tab, close workspace, dan kirim pesan diblokir selama terdapat unsaved draft / pending save.
- Navigasi atau refresh dengan draft aktif memicu `useBlocker` konfirmasi. Save gagal mempertahankan draft lokal; konflik versi konkuren ditolak server dengan HTTP `409`.

## 15. Selected Frame Context

- `Composer.tsx` dan `useArtifactMentions` menampilkan chip frame terpilih (icon/label/remove) dan meneruskan `artifactId`, `versionId`, dan `frameId` secara bertipe.
- Context frame terikat per conversation dan hanya melekat pada artifact/version aktif. Saat user menjawab pertanyaan klarifikasi AI, `pendingDesignClarification` memelihara asosiasi target jika pesan mengikuti pola jawaban klarifikasi (`isDesignClarificationFollowUp`).

## 16. AI Contextual Editing

- `prepareDesignRevision` dan `createDesignRevisionProfile` (`src/lib/design/revision-profile.server.ts`) mengikat revisi ke owned artifact, `currentVersionId`, `frameId` terpilih, instruksi user, scope izin, metadata layout, serta HTML relevan (dengan system prompts terstruktur `<design-context>`).
- Pipeline tetap menggunakan selected-model resolver (`inference-model.ts`), `streamText`, history filtering untuk empty assistant placeholders, serta satu bounded correction pass bila output model gagal protocol/HTML/scope check (`artifact-generation.ts`).
- Bila instruksi ambigu secara target/struktural (mis. negasi, mixed structural request, multi-frame add, atau tanpa target jelas pada dokumen multi-frame), `executeDesignScopeClarification` meminta selected model menulis pertanyaan klarifikasi secara natural dalam percakapan biasa (`X-Clarification: 1`) tanpa membuat versi/attachment baru.

## 17. Frame-Level Revision Isolation

- `classifyDesignRevisionScope` / `resolveDesignRevisionScope` dan validator patch pada `src/lib/design/mutations.ts` memastikan hanya frame dalam `allowedFrameIds` yang dapat diubah; frame di luar izin tetap identik byte-per-byte HTML, ID, dan posisinya kecuali resize eksplisit.
- Retry AI (`retryArtifactGenerationCore` + `handleRetryArtifact`) kini berbagi logika event/overlay (`reduceDesignProcessingState`, `clearDesignProcessingIfActive`, `applyRevisionOverlayEvent`, `clearRevisionOverlay`) dengan `revisionRunTokenRef` guard sehingga hanya `designFrameIds` otoritatif dari server yang menampilkan status processing dan late event generasi lama diabaikan.

## 18. Multi-Frame Revision

- Instruksi eksplisit seluruh halaman (`all` / `semuanya` / `all of them`) atau semua target eksplisit dijalankan dalam satu patch JSON atomic yang mengganti target secara valid dan komitmen ke satu snapshot versi baru.

## 19. Frame Addition dan Deletion Behavior

- Penambahan satu frame baru per permintaan menghasilkan ID unik baru dan posisi di kanan layout existing; schema mengizinkan array aksi lain yang kosong.
- Penghapusan hanya berjalan atas target eksplisit dan dilarang menghapus semua frame dokumen (fail closed sebelum generation).
- Permintaan negatif ("jangan hapus..."), mixed add/delete, atau tambah banyak frame sekaligus dirutekan ke jalur klarifikasi model (`executeDesignScopeClarification`) agar tidak melakukan operasi destruktif secara sepihak.

## 20. Inline Text Editing

- Text Tool pada `DesignCanvasToolbar.tsx` memungkinkan klik elemen daun (`plain-text leaf`) yang lolos analisis lokasi `parse5` (`src/lib/design/editing-bridge.ts`).
- Perubahan teks diedit lewat `contenteditable="plaintext-only"` terisolasi, mendukung `Enter`/blur commit, `Escape` cancel, serta IME composition; elemen nested/campuran memakai Code mode.

## 21. Secure Editing Bridge

- `src/lib/design/bridge-script.ts` menyuntikkan script statis hanya pada display HTML frame dalam mode inline editing (iframe `sandbox="allow-scripts"`, opaque origin), sementara iframe preview standar menggunakan `sandbox=""`.
- Validasi ketat diterapkan pada source window, opaque origin, UUID channel per base version/HTML, payload schema/type, dan batas panjang teks; `src/lib/security/response.ts` dan parser `<head>` memastikan static CSP + bridge hash aktif dan mengabaikan tag palsu dalam komentar.

## 22. Element Identification Strategy

- `editing-bridge.ts` menggunakan `parse5` (`sourceCodeLocation`) untuk mengidentifikasi elemen teks leaf yang aman dan memberi atribut marker display sementara saja.
- Mutasi sumber canonical (`applySourceEdits`) mengganti rentang offset sumber persis milik teks dengan escaping karakter HTML (`&`, `<`, `>`), bebas dari ambiguitas string duplikat dan tetap menjaga atribut serta markup sekitar.

## 23. Version History

- Setiap commit awal, revisi AI, simpan manual Monaco, edit teks inline, dan `Pulihkan` membuat snapshot immutable (`artifact_versions`) dengan metadata asal revisi (`revisionOrigin`).
- Pergantian mode Canvas/Code, pemilihan file/frame, maupun zoom/pan tidak membuat versi baru.

## 24. Undo/Redo Scope

- Undo/redo per model Monaco aktif secara native per `frameId` dan bertahan saat switch file/tema.
- Mutasi yang sudah di-commit dapat dikembalikan dengan membuat versi baru melalui tombol `Pulihkan` pada history versi, tanpa membangun global committed undo engine di luar scope.

## 25. Download Behavior

- Endpoint download owner-scoped (`artifact-download.test.ts`) mengambil versi tersimpan berdasarkan `versionId` aktual (HTML tunggal atau arsip ZIP multi-frame) tanpa mengikutsertakan script bridge inline maupun stale draft yang belum disimpan.

## 26. Responsive Compatibility

- Shared workspace beradaptasi antara layout desktop dan mobile/tablet menggunakan flex container terbatas serta explorer file horizontal ringkas pada viewport sempit.
- Verifikasi visual dan touch aktual tetap menunggu Browser QA bagian 38.

## 27. Resource Consumption dan Bundle Impact

Hasil actual `cmd /c "bun run build"`:
- Client chunk utama editor: `DesignCodeEditor-Dd-Ct4zs.js` `3,210.73 kB` (`813.16 kB` gzip) + `DesignCodeEditor-DT4X6Qh5.css` `128.32 kB` (`19.58 kB` gzip), lazy-loaded hanya saat mode Code dibuka.
- Client preview chunk: `DesignCanvasPreview-Cb9a6_4k.js` `216.19 kB` (`62.09 kB` gzip).
- Worker lokal (same-origin): `editor.worker-BaAK1IVA.js` `259.50 kB`, `html.worker-i4ABlmR0.js` `699.55 kB`, `css.worker-D61Wlo1y.js` `1,034.79 kB`.
- SSR bundle memisahkan `DesignCodeEditor-D0aGNy2i.mjs` (`5.63 kB`) dan `DesignCanvasPreview-jkklCu2w.mjs` (`57.43 kB`). Memory runtime & startup worker di browser belum diukur (bagian 38).

## 28. Security Verification

- `tests/integration/security.test.ts`: **13 passed (13)** — termasuk bukti baru (`document execution exemption is reachable only from authenticated cores`) bahwa `src/server/core/document-execution.ts` merupakan delegated core murni yang hanya dipanggil dari authenticated `src/server/core/chat.ts`.
- `tests/integration/artifact-client-boundary.test.ts`: **1 passed (1)** (`25514ms` pada run integrasi terfokus) membuktikan modul repository/database tetap di luar client route graph.
- `tests/unit/design-html-safety.test.ts`: **8 passed (8)** dan `tests/integration/native-documents-security.test.ts`: **1 passed (1)**.
- Fail-closed ownership (`403`) ditegakkan juga pada `retryArtifactWithinCapacity`, serta validasi base version (`409`) pada manual save, AI revise, clarification follow-up, dan retry.

## 29. Credit Accounting

- Manual Monaco save & inline text commit menggunakan jalur finalization manual tanpa reservasi kredit, tanpa usage record, dan tanpa generation AI baru.
- AI revision & AI clarification menggunakan policy reservasi kredit dan settlement idempotent existing; gagal validasi/scope/stream cancellation mengembalikan kredit tepat satu kali (`design-canvas-generation.test.ts`, `design-clarification-retry.test.ts`).

## 30. Compare Mode Compatibility

- Design Canvas tetap single-model sesuai keputusan Phase 04/05; backend menolak skill/design context di jalur Compare dan UI menandai keterbatasan context pada Compare.
- Fixture katalog terisolasi (`tests/integration/catalog-fixtures.ts`) menjaga seluruh 16 tes `tests/integration/compare.test.ts` lulus tanpa mengubah production `model_catalog`, harga, atau entitlement.

## 31. Daftar File yang Diubah

Keseluruhan diff Phase 05 terhadap baseline `b6edfba`:
- Core & Config: `bun.lock`, `package.json`, `src/lib/db/schema.ts`, `src/lib/db/migrations/0039_design_manual_revisions.sql`, `src/lib/db/migrations/0040_design_revision_scope.sql`, `src/lib/db/migrations/meta/0039_snapshot.json`, `src/lib/db/migrations/meta/0040_snapshot.json`, `src/lib/db/migrations/meta/_journal.json`
- Design Domain, Safety & Protocol: `src/lib/design/bridge-script.ts`, `src/lib/design/contracts.ts`, `src/lib/design/editing-bridge.ts`, `src/lib/design/frame-document.ts`, `src/lib/design/html-safety.ts`, `src/lib/design/mutations.ts`, `src/lib/design/revision-processing.ts`, `src/lib/design/revision-profile.server.ts`, `src/lib/ai/artifact-generation-protocol.ts`, `src/lib/ai/artifact-stream.ts`, `src/lib/artifacts/mentions.ts`, `src/lib/security/response.ts`, `src/lib/utils/validation.ts`
- Server Core & Functions: `src/server/core/artifact-finalization.ts`, `src/server/core/artifact-generation.ts`, `src/server/core/artifact-operations.ts`, `src/server/core/artifact-profiles.ts`, `src/server/core/artifact-repository.ts`, `src/server/core/artifact-workspace.ts`, `src/server/core/artifacts.ts`, `src/server/core/design-source.server.ts`, `src/server/core/messages.ts`, `src/server/functions/artifacts.ts`
- UI & Route Integration: `src/components/artifacts/ArtifactCanvas.tsx`, `src/components/artifacts/ArtifactHeader.tsx`, `src/components/artifacts/design/DesignCanvasPreview.tsx`, `src/components/artifacts/design/DesignCanvasToolbar.tsx`, `src/components/artifacts/design/DesignCodeEditor.tsx`, `src/components/artifacts/design/DesignEditorBoundary.tsx`, `src/components/artifacts/design/DesignFrame.tsx`, `src/components/artifacts/design/useDesignCanvasDocument.ts`, `src/components/chat/Composer.tsx`, `src/routes/chat/$conversationId.tsx`
- Tests & Docs: `tests/integration/admin-users.test.ts`, `tests/integration/catalog-fixtures.ts`, `tests/integration/chat.test.ts`, `tests/integration/compare.test.ts`, `tests/integration/design-canvas-generation.test.ts`, `tests/integration/design-canvas-persistence.test.ts`, `tests/integration/design-clarification-retry.test.ts`, `tests/integration/design-real-provider.test.ts`, `tests/integration/rag.test.ts`, `tests/integration/search.test.ts`, `tests/integration/security.test.ts`, `tests/unit/design-editing.test.ts`, `tests/unit/design-editor-workspace.test.tsx`, `docs/p5-handoff.md`, `docs/p5-design-editing-report.md`

## 32. Database Migration Impact

- `0039_design_manual_revisions.sql`: menambah kolom `revision_origin` (default `'model'`, `CHECK` constraint, dan partial unique index model-origin pada `generation_id`) secara backward compatible bagi versi lama.
- `0040_design_revision_scope.sql`: menambah `design_frame_id` nullable pada `generation_runs` untuk retry scope.
- Snapshot Drizzle diselaraskan dan telah diuji pada schema PostgreSQL terisolasi di seluruh integration tests; tidak ada migrasi atau seed ke database production.

## 33. Automated Test Results beserta Jumlah Test

Seluruh run dijalankan setelah commit kode terakhir (`641f3c7`):

| Pemeriksaan | Scope | Hasil |
| --- | --- | --- |
| Design Unit/UI/Domain/Protocol/Safety (6 files) | `design-editing` (12), `design-editor-workspace` (4), `design-canvas-ui` (14), `design-html-safety` (8), `design-canvas-domain` (12), `design-contracts-protocol` (10) | **6 files passed, 60 passed (60)**, `40.97s` |
| Design & Artifact Integration (6 files) | `design-canvas-generation` (5), `design-canvas-persistence` (7), `design-clarification-retry` (3), `artifact-revision` (7), `artifact-download` (3), `artifact-client-boundary` (1 at `25514ms`) | **6 files passed, 26 passed (26)**, `29.25s` |
| Security & Legacy Regression Integration (5 files) | `security` (13), `compare` (16), `search` (7), `rag` (11), `chat` (17) | **5 files passed, 64 passed (64)**, `22.89s` |
| Native-Document & Analytics Consent Regression (6 files) | `native-documents-*` dan analytics consent suites | **6 files passed, 32 passed (32)**, `33.71s` |
| Full Repository Vitest (`bun x vitest run`) | Seluruh 249 test files | **240 passed \| 8 skipped \| 1 failed (249)** files; **1981 passed \| 79 skipped \| 1 failed (2061)** tests; `1033.22s` |

Catatan full-suite `bun x vitest run`:
- Satu-satunya failure di full-suite paralel adalah `tests/integration/artifact-client-boundary.test.ts` yang menyentuh batas `30000ms` akibat kontensi transform Vite saat ratusan suite berjalan paralel; pada run integrasi terfokus di tabel atas, suite yang sama lulus bersih dalam `25514ms` tanpa mengubah kode atau melonggarkan timeout/assertion.
- 8 file `skipped` adalah suite yang memang environment-gated: `design-real-provider.test.ts` (`P5_REAL_MODEL`), serta `admin-audit-search.test.ts` (9), `admin-audit-transactions.test.ts` (8), `admin-models.test.ts` (19), `model-catalog-db.test.ts` (15), `response-rating-history.test.ts` (3), `response-rating-schema.test.ts` (7), dan `response-rating.test.ts` (16) yang bergantung pada opt-in flag / `TEST_DATABASE_URL` khusus, ditambah 1 test live opsional di `artifact.test.ts` (`ZONA_ARTIFACT_LIVE_SMOKE_MODEL`).

## 34. Real Model Revision Verification Results

Diverifikasi pasca-edit kode terakhir (`641f3c7`) melalui `$env:P5_REAL_MODEL='cx/gpt-6-luna'; bun x vitest run tests/integration/design-real-provider.test.ts`:
- Hasil: **1 passed (1)** (`52225ms` test, `65.53s` run duration) memakai schema terisolasi PostgreSQL + auth fixture + object-storage in-memory.
- Cakupan skenario nyata terhadap `cx/gpt-6-luna` via 9Router:
  1. Generate 3 frame awal -> `v1`.
  2. Single-frame revise target `menu` menjadi dark-blue -> `v2`; frame lain tetap identik.
  3. Explicit `all pages` revise ke pale green -> `v3`.
  4. Add single frame `Profile` -> `v4`; 3 frame sebelumnya tetap terjaga, posisi frame baru berada di luar bounds frame lama.
  5. Invalid `frameId: 'missing'` ditolak `HTTP 400` sebelum generation tanpa mengubah `v4`.
  6. Ambiguous revision prompt memicu `X-Clarification: 1` conversational clarification oleh `cx/gpt-6-luna`, menyimpan pesan asisten biasa, dan menjaga `currentVersionId` tetap pada `v4`.

## 35. Typecheck, Lint, dan Production Build Results

Seluruhnya diverifikasi setelah commit kode terakhir (`641f3c7`):
- `bun x tsc --noEmit`: **PASS**, exit 0 (`0` TypeScript errors).
- `bun x biome check ./src`: **PASS**, `Checked 424 files in 3s. No fixes applied.`, exit 0.
- `cmd /c "bun run build"`: **PASS**, exit 0 (`client ✓ built in 32.22s`, `SSR ✓ built in 12.49s`, `Nitro ✓ built in 20.16s`).

## 36. Atomic Commit Hashes

Rangkaian commit berurutan di branch `main` (setelah baseline `b6edfba`):
- `3ee3233` `chore(design): add bundled Monaco and HTML parser dependencies`
- `08bd3b1` `feat(design): persist manual versions and validate scoped AI revisions`
- `e46700c` `feat(design): integrate Monaco workspace and isolated inline editing`
- `9555f18` `docs(design): report Phase 05 implementation and verification`
- `0e1212f` `docs(design): hand off remaining Phase 05 work`
- `90441ed` `feat(design): add model-backed ambiguous scope clarification`
- `69d84bb` `fix(design): sync scoped frame processing and clarification state across retry`
- `cec2241` `test(security): prove authenticated caller reachability for document-execution`
- `eb5d875` `test(integration): isolate legacy catalog tests from live model registry`
- `a4607ef` `test(admin): use dynamic future expiry in banUser tests`
- `837efd8` `fix(design): filter empty history placeholders and harden revision protocol recovery`
- `641f3c7` `fix(design): avoid backtick regex literal in artifact generation prefix guard`
- Commit laporan akhir ini dibuat langsung setelah `641f3c7` (lihat `git log -n 1`).

## 37. Remaining Issues dan Blockers

- Tidak ada blocker fungsional atau keamanan yang tersisa pada cakupan Phase 05 server/unit/integration/real-provider smoke.
- Catatan environment non-fungsional: `tests/integration/artifact-client-boundary.test.ts` membutuhkan waktu ~`25.5s` saat run integrasi terfokus dan menyentuh `30000ms` ketika seluruh 249 test files berjalan paralel secara bersamaan.
- Live Cloudflare R2 production bucket tidak diuji secara langsung pada integration fixtures (menggunakan in-memory object-storage fixture).

## 38. Browser-Dependent Verification yang Masih Diperlukan

Sesuai larangan Browser QA di bagian 38 brief P5, hal-hal berikut belum diverifikasi secara visual/runtime di browser dan wajib diuji saat fase QA browser yang terpisah:
- Boot Monaco Editor & web worker (`editor.worker`, `html.worker`, `css.worker`) di bawah CSP header aktual di browser.
- Switch mode Canvas/Code dan pergantian file explorer tanpa kehilangan in-memory draft maupun posisi viewport/kursor.
- Adaptive theme visual rendering (`light` / `dark`) pada Monaco & Canvas serta responsivitas desktop, tablet, dan mobile (`touch`).
- Interaksi keyboard, clipboard (`Ctrl+C`/`Ctrl+V`), dan native undo/redo per frame di browser nyata.
- Text tool (`contenteditable="plaintext-only"`): focus, caret placement, IME composition, Enter/blur commit, Escape cancel, dan touch target di dalam opaque-origin iframe.
- Frame drag, pan/zoom canvas, visual repaint aktual setelah manual save/AI revise/retry, konfirmasi `useBlocker` saat navigasi/refresh, serta preview & download file historis melalui UI browser.

## 39. Readiness untuk Phase 06

**SIAP untuk transisi ke Phase 06 / otorisasi Browser QA terpisah.** Seluruh mekanisme inti Phase 05, scope clarification berbasis model, retry overlay, manual/inline/Monaco persistence, security boundary, credit settlement, dan regression gates telah lolos secara otomatis tanpa mengubah model retired atau menonaktifkan proteksi keamanan. Tidak ada pengerjaan Phase 06 maupun deployment pada pekerjaan ini.
