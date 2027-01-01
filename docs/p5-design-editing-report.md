# PHASE 05 - Design Canvas Editing & Code Editor

## 1. Status dan keputusan

**PARTIAL.** Implementasi inti editing sudah terhubung ke penyimpanan artifact dan pipeline model yang sebenarnya. Tes terfokus, smoke provider, typecheck, lint, dan build berhasil. Gate test repository menyeluruh belum hijau karena kegagalan test lama dan audit keamanan baseline. Browser QA sengaja tidak dilakukan sesuai bagian 38 brief.

Basis implementasi: `b6edfba` (Phase 01-04 dan brief terbaru). Tidak ada push, deployment, atau pengerjaan Phase 06.

## 2. Prerequisite dan investigasi

- Phase 01: envelope percakapan/artifact, natural assistant text, SSE status dan credit reservation diperiksa pada `artifact-generation.ts`, `artifact-stream.ts`, generation protocol, history, dan settlement.
- Phase 02: shared artifact layout, header, tab/version selector, composer mention dispatch, query cache, artifact reads dan repository diperiksa. Workspace yang sama dipakai untuk seluruh jenis artifact.
- Phase 03: native PDF, DOCX, XLSX, storage quota, preview/download, dan security/persistence diuji melalui suite regresi native documents.
- Phase 04: canonical Design Canvas JSON, frame IDs, HTML safety, renderer iframe, toolbar, layout/viewport persistence, ZIP/HTML download dan version association diperiksa di source aktual. Suite domain, UI, generation dan persistence dijalankan. Smoke provider menghasilkan tiga frame valid sebelum revisi. Bukti ini mencakup mekanisme inti dan belum mencakup visual browser.

### Referensi Specenter

Checkout lokal `C:/Coding/Web Development/saas/specenter` dapat diakses. File yang diperiksa mencakup design-workspace, design-canvas, design-frame, frame-dialogs, editing-bridge, frame-document, content-editing, content-revision, prototype-navigation, schemas/design, design-canvas-ui dan design-editing.

- Workspace menyimpan konteks screen/frame terpilih dan versi aktif. Canvas menangani pointer, selection, serta overlay secara terpisah dari HTML kanonik.
- Editing bridge Specenter membuat iframe opaque-origin, menyiapkan CSP nonce, melakukan validasi session/screen/artifact/version serta binding window, dan mengirim informasi elemen melalui postMessage.
- Content editing memetakan target lewat identifier, path/signature dan source patch; revision/history memuat snapshot atau digest. Dialog source yang tersedia berorientasi inspeksi/copy dan bukan editor Monaco terintegrasi.
- Pola yang diadaptasi ialah selection identity, opaque-origin bridge, validasi channel, source-aware target dan version-bound edit. ZonaLLM menggunakan parse5 source offsets pada snapshot HTML, scope plain text yang lebih sempit, serta hash script aplikasi agar kompatibel dengan CSP global. Bridge yang lebih luas, prototype-navigation, property editor, workflow planning, dan mock generation Specenter berada di luar arsitektur ZonaLLM.
- Pembatasan referensi yang perlu diwaspadai ialah DOM/path drift saat base version berganti, potensi kemampuan command yang lebih luas daripada edit teks, dan runtime CSP yang berbeda. Tidak ada eksploitasi live terhadap referensi yang dilakukan.

## 3. Arsitektur dan keputusan implementasi

```text
Canonical DesignCanvasDocument (HTML per frame)
         |                                 |
Canvas --+-- Monaco draft                  +-- selected model revision
         |                                 |
Inline text bridge -> validated source mutation / scoped revision
                           |
              owned artifact + expected current version
                           |
                immutable R2 snapshot + DB version
                           |
                  Canvas / Code / Download
```

| Kebutuhan P5 | Hasil implementasi |
| --- | --- |
| Canonical source | `DesignCanvasDocument` tetap schemaVersion 1 dengan stable frame slug, HTML self-contained dan layout metadata terpisah. `applySourceEdits` dan `applyDesignRevision` memvalidasi document, aggregate bytes dan HTML safety sebelum commit. |
| Shared header, Canvas/Code | Kontrol icon-only di ArtifactHeader, accessible name, title, active state, keyboard focus. Shared workspace dan version/download/expand/close tetap digunakan. Canvas menjadi visual renderer. |
| Monaco | monaco-editor 0.52.2 dipin; runtime Vite ESM, lazy Code chunk, HTML/CSS/JS tokenization, line numbers, selection, indentation, folding, find, clipboard, bracket matching, undo/redo, HTML/CSS diagnostics melalui worker lokal. Error boundary menyediakan fallback Canvas. Worker error dilaporkan secara kontekstual. |
| Theme | Custom zona-light/zona-dark mengikuti semantic surface dan gutter ZonaLLM serta useTheme. setTheme mempertahankan model/editor. |
| Source explorer | Satu entry per frame, nama file sesuai ekspor HTML/ZIP; identitas frame ID menjadi kunci Monaco model. File selection mengubah frame selection. Tidak ada file virtual eksternal. |
| Manual HTML/CSS | Perubahan disimpan sebagai draft per frame. Save eksplisit mengirim perubahan yang tervalidasi dalam satu revision, tanpa write per keystroke atau model call. |
| Sinkronisasi | Canvas merender canonical persisted snapshot; Code menunjukkan draft atau snapshot aktif. Setelah Save/AI, version pointer dan query document berubah; source editor mengikuti versi baru. Canvas dipertahankan terpasang saat mode Code; Monaco tetap terpasang setelah dibuka untuk menjaga history. |
| Draft dan conflict | Draft in-memory dipertahankan saat pindah mode/file; Save dan Discard tersedia. Download, switch versi/tab, close panel, dan pengiriman pesan diblokir selama draft/pending save. Navigasi/refresh memakai konfirmasi kehilangan draft. Save gagal mempertahankan draft. CAS server menolak stale base. |
| Selected frame | Chip icon/nama/remove di composer. Typed `artifactId, versionId, frameId` diteruskan lewat existing artifact mention/operation. ChatThread keyed by conversation; context hanya aktif untuk artifact/version terbaru yang dipilih. |
| AI contextual editing | Profile revisi bound ke owned artifact, base version, selected frame, user instruction, scope, design metadata dan relevant HTML. Existing model resolver/stream/history/credits dipakai. Satu bounded correction apabila hasil invalid. |
| Frame scope | Backend menghitung scope dari selected frame, explicit ID/nama, all-pages wording atau instruksi add/delete. Patch JSON replace/add/delete divalidasi ketat; scope di luar izin dan ID duplikat ditolak. Frame lain tetap identik; dimensi hanya dapat berubah jika instruksi resize eksplisit. |
| Multi-frame | Patch atomic dan version tunggal. Semua replacement harus cocok dengan set ID yang diizinkan dan lolos validasi. |
| Add/delete | Satu frame baru per request dengan unique stable ID, diletakkan di kanan existing layout dengan gap; editor memfokuskan frame baru jika terlihat. Delete hanya dari perintah eksplisit, tidak boleh menghapus seluruh dokumen. Ambiguitas/negasi struktural ditolak dengan pesan klarifikasi. |
| Loading | Status SSE aktual membawa designFrameIds; affected frames memiliki status pemrosesan minimal. Last valid design tetap terlihat. |
| Inline text | Text Tool di toolbar horizontal. Pilih frame lalu klik eligible text element; plain-text contenteditable dalam iframe bridge, Enter/blur commit, Escape cancel, composition handling. Source offsets tidak mengandalkan nilai string yang bisa duplikat. |
| Bridge | Script aplikasi tetap, CSP hash spesifik, sandbox allow-scripts pada frame editing dengan opaque origin; frame biasa sandbox kosong. Event source, opaque origin, UUID channel, schema/type dan text length divalidasi. Channel diganti bila source/base version berubah. Tidak ada arbitrary command endpoint. |
| Stable element | parse5 sourceCodeLocation untuk leaf text element yang eligible; marker hanya pada display HTML. Source mutation mengganti rentang text dengan escaping ampersand/angle bracket. Canonical source, attributes, surrounding markup tetap terjaga. |
| Versions | Initial, AI, manual dan inline commit menyimpan snapshot baru. Versi lama dibaca/download dan dapat dipulihkan sebagai versi baru melalui Pulihkan. Mode/file/selection/viewport tidak membuat versi. |
| Undo/redo | Monaco native per model, cursor/view state dipertahankan saat file switch dan theme/mode. External version update dapat memulai undo history baru. Committed mutation dapat dipulihkan melalui history; global undo engine tidak ditambahkan. |
| Download | Endpoint existing owner-scoped memilih version ID aktual. Single HTML atau multi ZIP; tidak mengunduh stale draft atau menyimpan script bridge. |
| Responsive | Shared workspace desktop dan mobile; explorer horizontal compact pada breakpoint kecil. Editor dan toolbar menggunakan constrained flex layout. Validasi visual/touch memerlukan browser. |
| Resources | Lazy Monaco/Code; worker same-origin, stable editor models dan dispose saat workspace close; Canvas frames memoized, typed bound HTML dan messages. Preview berubah setelah save/AI, bukan tiap karakter. |
| Credits | Manual dan inline memakai manual finalization tanpa reservation/usage/assistant generation; AI tetap menggunakan existing reservation/refund. Credit tier/policy tidak diubah. |
| Compare | Design Canvas tetap single-model (sesuai Phase 04). Composer context menampilkan limitation di Compare dan backend menolak skill Compare. Artifact/version/frame association divalidasi. |
| Error/retry | Error UI kontekstual untuk source/worker/bridge/save. Invalid model patch tidak commit. Retry memakai persisted generation sourceArtifactId/sourceVersionId/designFrameId dan existing refund path. |
| Browser dependency | Monaco runtime rendering, caret/IME/paste, iframe focus/blur, worker CSP, keyboard, desktop/tablet/mobile visual layout dan touch masih perlu actual browser QA. Brief melarangnya pada fase ini. |

### Persistence dan security

Manual finalization mencatat revisionOrigin manual, menyimpan attachment immutable, digest dan version pointer. Generation ID milik sumber tetap digunakan sebagai provenance; generation run, pesan model dan usage records tidak diubah oleh edit manual. Unique index generation ID berlaku pada model-origin version. Transaction lock serta expectedCurrentVersionId memastikan request bersamaan tidak menimpa pointer yang berubah; R2 compensation existing digunakan bila commit gagal. Design read sekarang memakai byte limit khusus design.

Static display CSP selalu diinjeksi ke head yang benar melalui parser, termasuk jika HTML mengandung marker palsu dalam komentar. Trusted bridge hash diizinkan secara spesifik oleh CSP aplikasi dan iframe; worker-src hanya self. Generated script, event handler, remote resources dan reserved editing attributes tetap ditolak. Test client boundary memastikan DB/repository tidak masuk client graph.

## 4. Database migration

- `0039_design_manual_revisions.sql` menambah revision_origin dengan default model, CHECK origin, dan partial unique index model-origin. Existing rows kompatibel; manual snapshot menggunakan provenance original tanpa fake AI run.
- `0040_design_revision_scope.sql` menambah nullable design_frame_id di generation_runs untuk retry.
- Drizzle snapshots/journal diselaraskan, termasuk schema fields Phase 03/04 yang sebelumnya memiliki manual migrations.
- `bun x drizzle-kit migrate` berhasil pada PostgreSQL localhost. SQL 0039 dinormalisasi line ending sebelum commit; operasi DDL tidak berubah. Isolated schema integration dan real smoke menggunakan migration chain yang sama. Tidak ada migration atau deploy production.

## 5. Verifikasi

| Pemeriksaan | Hasil |
| --- | --- |
| Typecheck `bun x tsc --noEmit` | PASS, exit 0 |
| Lint `bun x biome check ./src` | PASS, 423 files, exit 0 |
| Production build `bun run build` | PASS, exit 0 (cmd invocation menghindari PowerShell stderr-warning status yang menyesatkan) |
| Final unit/UI/domain/editor/mention/artifact suites | 9 files, 88 passed, 0 failed |
| Design/artifact integration, revision, workspace, download, compare, schema, operation dan security | 8 files passed, 1 file failed; 73 passed, 2 baseline failures |
| Design worker regression setelah penambahan case invalid scoped revision | 1 file, 5 passed, 0 failed |
| Native PDF/DOCX/XLSX pipeline/persistence/security dan analytics consent | 6 files, 32 passed, 0 failed |
| Artifact client/server boundary rerun | 1 file, 1 passed, 0 failed (16.70 s) |
| Real provider bounded smoke final | 1 file, 1 passed, 0 failed (25.40 s) |
| Initial focused Phase 04/05 suite | 5 files, 41 passed, 0 failed |
| Full repository Vitest | Dicoba dua kali. Run awal sebelum migration lokal menunjukkan schema mismatch. Setelah migration, run menyeluruh melaporkan kegagalan security / search / rag / compare / chat dan boundary timeout; proses dihentikan setelah kegagalan teridentifikasi dan run terfokus dilanjutkan. Tidak ada total summary full-suite yang valid. |

Angka di tabel adalah hasil per invocation, beberapa suite dijalankan ulang sehingga angka tersebut tidak dijumlahkan menjadi unique test count.

### Baseline failures

- Dua security audit failures berasal dari `src/server/core/document-execution.ts` (auth-boundary scan). Reproduksi filter audit terhadap `git show b6edfba` dan source saat ini menghasilkan offender yang sama. Module Phase 03 tersebut tidak diubah. Security suite masih melaporkan dua kegagalan sehingga gate repository belum hijau.
- Compare test lama menggunakan `gcli/grok-4.7` bersama `cx/gpt-6.2-sol`. Query katalog database lokal mengonfirmasi Grok berstatus retired/inactive, GPT berstatus premium. Phase 05 tidak mengubah entitlement atau registry. Run menyeluruh juga melaporkan search/rag/chat failures; penyebab setiap kasus belum seluruhnya diisolasi, jadi statusnya belum dianggap baseline definitif.
- Client boundary timed out ketika full suite dan Vite optimizer ramai. Rerun terisolasi lulus tanpa mengubah assertion/test timeout.
- Browser QA, Playwright E2E, Chrome DevTools live interaction tidak dijalankan karena brief bagian 38.

### Real model smoke

Model dipilih dari registry aktif lokal, `gh/gpt-4.1`; `/v1/models` merespons HTTP 200. Test opt-in di `design-real-provider.test.ts` menggunakan actual generateArtifactsCore, stream provider 9Router, credit reservation, SQL schema terisolasi dan object-storage fixture in-memory. Auth test fixture digunakan untuk identitas test; pipeline/persistence version tidak diberi injected fake success.

| Scenario | Hasil |
| --- | --- |
| A initial tiga frame + single frame revision | PASS. Version 1 lalu 2. HTML target berubah; dua unaffected frames termasuk ID dan position setara. |
| B all pages | PASS. Version 3; seluruh HTML berubah, IDs dan positions tetap. |
| C add Profile | PASS. Version 4; tiga frame sebelumnya identik, frame baru unik, ditempatkan di luar bounds existing. |
| D invalid scope/recovery | PASS untuk request frame ID yang tidak ada (HTTP 400 sebelum generation, version 4 tetap aktif). Mocked worker regression secara terpisah memverifikasi invalid model patch + correction ditolak, base immutable, refund persis satu. |

Percobaan real pertama berhasil A/B tetapi gagal C karena output patch yang benar memuat replace array kosong sedangkan schema awal mensyaratkan minimal satu. Schema revision diperbaiki dengan mengizinkan empty arrays untuk action yang tidak digunakan, tanpa mengubah validasi manual edit atau scope. Rerun dan final smoke berhasil. Live R2 provider dan actual browser interaction belum diuji.

### Bundle / worker

Production build mengeluarkan chunk DesignCanvasPreview dan DesignCodeEditor terpisah serta editor, HTML dan CSS worker lokal; Monaco runtime hanya diimport melalui lazy Code component. Ukuran terakhir build sekitar 216 kB Canvas JS (62 kB gzip), 3.21 MB Monaco JS (813 kB gzip), 128 kB editor CSS (20 kB gzip); editor worker 259.5 kB, HTML worker 699.55 kB, CSS worker 1.03 MB raw. Worker dibuat dengan Vite ?worker. SSR menyertakan library Monaco di output disk (sekitar 5.95 MB); Code mode awal tidak dilakukan di SSR. Tidak ada CDN. Runtime memory, actual worker startup, dan frame interaction performance belum diukur di browser.

## 6. Files dan commits

### Atomic implementation commits

- `3ee3233` chore(design): add bundled Monaco and HTML parser dependencies.
- `08bd3b1` feat(design): persist manual versions and validate scoped AI revisions.
- `e46700c` feat(design): integrate Monaco workspace and isolated inline editing.

Daftar file perubahan implementasi dari git:

- `bun.lock`
- `package.json`
- `src/components/artifacts/ArtifactCanvas.tsx`
- `src/components/artifacts/ArtifactHeader.tsx`
- `src/components/artifacts/design/DesignCanvasPreview.tsx`
- `src/components/artifacts/design/DesignCanvasToolbar.tsx`
- `src/components/artifacts/design/DesignCodeEditor.tsx`
- `src/components/artifacts/design/DesignEditorBoundary.tsx`
- `src/components/artifacts/design/DesignFrame.tsx`
- `src/components/artifacts/design/useDesignCanvasDocument.ts`
- `src/components/chat/Composer.tsx`
- `src/lib/ai/artifact-stream.ts`
- `src/lib/artifacts/mentions.ts`
- `src/lib/db/migrations/0039_design_manual_revisions.sql`
- `src/lib/db/migrations/0040_design_revision_scope.sql`
- `src/lib/db/migrations/meta/0039_snapshot.json`
- `src/lib/db/migrations/meta/0040_snapshot.json`
- `src/lib/db/migrations/meta/_journal.json`
- `src/lib/db/schema.ts`
- `src/lib/design/bridge-script.ts`
- `src/lib/design/contracts.ts`
- `src/lib/design/editing-bridge.ts`
- `src/lib/design/frame-document.ts`
- `src/lib/design/html-safety.ts`
- `src/lib/design/mutations.ts`
- `src/lib/design/revision-profile.server.ts`
- `src/lib/security/response.ts`
- `src/lib/utils/validation.ts`
- `src/routes/chat/$conversationId.tsx`
- `src/server/core/artifact-finalization.ts`
- `src/server/core/artifact-generation.ts`
- `src/server/core/artifact-operations.ts`
- `src/server/core/artifact-profiles.ts`
- `src/server/core/artifact-repository.ts`
- `src/server/core/artifact-workspace.ts`
- `src/server/core/artifacts.ts`
- `src/server/core/design-source.server.ts`
- `src/server/core/messages.ts`
- `src/server/functions/artifacts.ts`
- `tests/integration/design-canvas-generation.test.ts`
- `tests/integration/design-canvas-persistence.test.ts`
- `tests/integration/design-real-provider.test.ts`
- `tests/unit/design-editing.test.ts`
- `tests/unit/design-editor-workspace.test.tsx`

## 7. Remaining requirements dan Phase 06 readiness

- Scope parser saat ini mendukung perintah eksplisit bahasa Indonesia/Inggris dan nama frame. Permintaan yang ambigu/negasi operasi struktural menghasilkan actionable validation error; conversational clarification dari model belum menjadi jalur tersendiri. Interpretasi bahasa bebas yang lebih luas, mixed add/delete dalam satu request dan penambahan beberapa frame dalam satu request belum didukung.
- Inline text saat ini berfokus pada plain-text leaf HTML element yang sudah memiliki source location. Elemen campuran/nested, text node yang tidak memiliki mapping aman, dan property editing lanjutan memerlukan Code mode. Scope ini menjaga surrounding markup dan security. Actual caret, IME, blur behavior dan touch harus diuji di browser.
- Draft tidak dipersist lintas refresh: user harus Save/Discard atau secara eksplisit mengonfirmasi meninggalkan workspace. Restore versi historis membuat snapshot terbaru; global committed undo/redo khusus tidak tersedia.
- Frame-level processing overlay terhubung ke SSE initial revision. Retry memakai sumber dan scope generation yang tersimpan serta progress assistant existing; overlay retry khusus belum diverifikasi.
- Gate menyeluruh masih belum hijau dan full-suite summary belum tersedia. Existing baseline auth-audit failure dan test konfigurasi katalog model lama perlu dituntaskan atau diisolasi; kegagalan search/rag/chat yang tersisa perlu diagnosis lebih lanjut. Actual browser-dependent checks tetap pending sesuai instruksi.
- Readiness Phase 06 belum dinyatakan penuh. Feature core dapat diteruskan ke browser QA dan blocker regression di atas harus diketahui sebelum sign-off COMPLETE. Tidak ada implementasi Phase 06 atau production release pada pekerjaan ini.
