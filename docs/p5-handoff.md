# Phase 05 - Design Canvas Editing Handoff

## Tujuan agent penerus

Lanjutkan Phase 05 yang berstatus **PARTIAL** sampai seluruh mekanisme editing dan acceptance criteria di brief terpenuhi. Gunakan `docs/prompts/p5.md` sebagai sumber requirement utama, `AGENTS.md` untuk aturan engineering, `DESIGN.md` untuk UI, dan `docs/p5-design-editing-report.md` untuk hasil investigasi, daftar file, arsitektur, serta bukti verifikasi sebelumnya.

Jangan mengulang implementasi inti P5 jika sudah benar. Perbaiki gap yang nyata, tambahkan deterministic regression tests, verifikasi hasil, lalu update completion report berdasarkan evidence baru. Phase 06 tetap di luar scope. Browser QA mengikuti larangan eksplisit bagian 38 brief P5 sampai pemilik proyek memberikan instruksi baru. Handoff ini sendiri dibuat atas permintaan pemilik proyek dengan otorisasi commit dan push perubahan yang sudah ada; pekerjaan penerus tidak memperoleh otorisasi deployment.

## Checkpoint yang diterima

Branch `main`, baseline sebelum P5 `b6edfba`, checkpoint implementasi dan laporan `9555f18`.

| Commit | Isi |
| --- | --- |
| `3ee3233` | Dependency Monaco 0.52.2 dan HTML parser |
| `08bd3b1` | Manual version persistence, schema, scoped AI revisions dan tests |
| `e46700c` | Monaco workspace, context composer, isolated inline editing dan UI tests |
| `9555f18` | Completion report dengan status PARTIAL |

Canonical document tetap `DesignCanvasDocument` berisi HTML self-contained per frame, stable ID, dan layout metadata terpisah. Canvas dan Code memakai shared artifact workspace. Manual editing memakai Save/Discard eksplisit, version snapshot immutable, dan optimistic concurrency pada currentVersionId. Source revision dan inline edits divalidasi sebelum finalization. AI revision memakai selected-model resolver, artifact stream, existing reservation/refund, serta patch yang tervalidasi dalam scope. Design Canvas tetap single-model sesuai fase sebelumnya.

Smoke GPT-4.1 melalui 9Router membuat tiga frame, merevisi satu target tanpa mengubah frame lainnya, merevisi semua frame, menambah frame baru dan menolak frame ID tidak valid. Ini membuktikan jalur model, generation, dan persistence SQL terisolasi dengan object-storage fixture in-memory. Production R2, visual runtime, dan interaksi browser belum terverifikasi.

## Pekerjaan prioritas 1 - Selesaikan functional gap

### A. Klarifikasi scope ambigu dari model

**Status GAP.** Backend saat ini memakai `resolveDesignRevisionScope`, kemudian mengubah error menjadi AppError 400 ketika scope ambigu. User mendapatkan actionable validation error, tetapi belum conversational clarification dari model seperti yang diminta brief.

Peta source:

- `src/lib/design/mutations.ts` - resolution, patch schema dan scope enforcement.
- `src/lib/design/revision-profile.server.ts` - membangun profile yang terikat artifact/version dan HTML.
- `src/server/core/artifact-generation.ts` - orchestration, preflight, model call, SSE, credit dan finalization.
- `src/server/core/artifact-operations.ts`, `src/lib/ai/artifact-stream.ts`, `src/lib/utils/validation.ts` - contract operasi dan stream.
- `src/routes/chat/$conversationId.tsx` - dispatch, assistant stream integration, selected-frame context.

Acceptance:

- Permintaan yang scope-nya ambigu dan memerlukan klarifikasi menghasilkan pertanyaan kontekstual yang benar-benar ditulis selected model melalui existing chat/generation infrastructure.
- Tidak ada revision commitment, attachment atau artifact version baru sebelum target jelas. Jangan memperluas scope atau melakukan operasi destruktif hanya karena model mengusulkannya.
- Tetap lakukan validasi ownership, current base, scope dan authorization pada server. Gunakan existing credit policy untuk model call dan settlement yang idempotent. Pertanyaan klarifikasi harus tetap menjadi percakapan biasa, tanpa fake success/artifact atau terminal state palsu.
- Bedakan scope ambigu yang perlu pertanyaan dari invalid ID, unauthorized artifact atau stale version yang memang harus fail closed.
- User dapat menjawab klarifikasi dan melanjutkan revisi dengan association artifact/frame/version yang benar.
- Tambahkan regression test untuk ambiguous, negated/mixed structural intent, explicit target, follow-up, unchanged revision pointer dan credit semantics.
- Audit batas parser bahasa Indonesia/Inggris dan requirement actual brief. Satu-frame addition sudah terdukung; mixed add/delete dan multi-frame addition dalam satu request saat ini terbatas. Implementasikan kemampuan tambahan hanya bila diperlukan acceptance criteria P5 dan dapat dijaga atomicity/security-nya.

### B. Frame processing state pada retry AI

**Status GAP / UNVERIFIED.** Backend retry sudah menyimpan dan menggunakan sourceArtifactId/sourceVersionId/designFrameId, scope profile, credit/refund path. Initial revision memakai designFrameIds SSE untuk affected-frame overlay. Retry handler belum menggunakan state overlay tersebut secara eksplisit.

Peta source:

- `src/server/core/artifacts.ts` - `retryArtifactGenerationCore`.
- `src/server/core/artifact-generation.ts` - eventScope dan profile.designRevisionFrameIds.
- `src/lib/ai/artifact-stream.ts` - optional designFrameIds dalam SSE.
- `src/routes/chat/$conversationId.tsx` - `handleSendArtifactRevise`, `handleRetryArtifact`, `editingFrames/setEditingFrames`.
- `src/components/artifacts/design/DesignCanvasPreview.tsx`, `DesignFrame.tsx` - affected-frame state.

Acceptance:

- Retry menampilkan processing state pada artifact dan frame yang benar, memakai authoritative event scope dari server.
- Unrelated frames tetap terlihat dan tidak ikut processing. Sumber retry tetap merujuk base version/target gagal sebelumnya; stale base ditolak.
- Bersihkan state pada success, error, cancelled, malformed/closed stream dan finally; late events tidak boleh menimpa generation baru.
- Gunakan shared event handling agar initial revision dan retry konsisten. Tambahkan lifecycle tests yang memeriksa state dan identity, termasuk kasus gagal/cancel/race.

### C. Audit sisa batas implementasi

- Inline edit mendukung plain-text leaf element dengan parse5 source mapping. Mixed/nested content yang tidak memiliki mapping aman menggunakan Code mode. Verifikasi scope ini terhadap requirement eksplisit P5; jika perlu perluas hanya dengan bounded source mutation dan tanpa melemahkan iframe/CSP.
- Code draft tersimpan in-memory lintas mode dan file. Refresh/leave memakai konfirmasi; Save/Discard tersedia. Pastikan acceptance brief terpenuhi dan konflik revision tetap fail closed.
- Monaco native undo/redo tersedia per model; committed revision dapat dipulihkan sebagai versi baru. Audit aturan undo/redo scope sesuai brief, tanpa menambahkan global engine yang tidak dibutuhkan.

## Pekerjaan prioritas 2 - Tutup quality gate dan diagnosis regression

### A. Security audit baseline

`tests/integration/security.test.ts` memiliki dua failure yang menunjuk `src/server/core/document-execution.ts` dari Phase 03:

- all server function files call getAuthSession or delegate to server core
- server cores perform auth + ownership (getAuthSession present)

Filter audit direproduksi untuk `b6edfba` dan checkout P5; offender sama. Audit actual call graph dan trust boundaries file tersebut. Bila terdapat access-control bug, fix production path. Bila pure/delegated module diklasifikasikan salah, perbaiki struktur/kontrak audit dengan bukti authenticated caller. Jangan melemahkan assertion, membuat whitelist asal, menambahkan auth call palsu, atau menghapus test untuk mendapatkan green check.

Pertahankan sandbox opaque origin, trusted bridge CSP hash, worker-src self, source-window/channel/version validation, byte limits, HTML safety, owner-scoped R2 read dan immutable snapshots.

### B. Test catalog dan full-suite regression

Full suite setelah local migration melaporkan:

| File | Failure yang tercatat |
| --- | ---: |
| `tests/integration/security.test.ts` | 2/12 |
| `tests/integration/search.test.ts` | 4/7 |
| `tests/integration/rag.test.ts` | 1/11 |
| `tests/integration/compare.test.ts` | 10/16 |
| `tests/integration/chat.test.ts` | 1/17 |
| `tests/integration/artifact-client-boundary.test.ts` | timeout 1/1, rerun terisolasi lulus |

Catalog lokal saat verifikasi: `gcli/grok-4.7` retired/inactive, sedangkan `cx/gpt-6.2-sol` active/premium. Beberapa Compare tests mengasumsikan pasangan ini dapat digunakan. Test configuration lama harus diisolasi dari live catalog dengan fixture catalog/entitlements yang benar-benar merepresentasikan kontrak test. Jangan mengaktifkan kembali model retired, mengubah production model registry, pricing atau entitlement untuk membuat tes lulus.

Pisahkan penyebab fixture problem, runtime regression dan pre-existing failure menggunakan baseline yang sama. Search/RAG/Chat belum didiagnosis per assertion; jangan menandai semuanya baseline tanpa evidence. Full-suite kedua dihentikan ketika kegagalan teridentifikasi dan tidak memiliki complete summary. Jalankan hingga selesai setelah root-cause fix dan laporkan seluruh hasil.

## Pekerjaan prioritas 3 - Verifikasi ulang dan sign-off

Hasil checkpoint sebelumnya:

| Pemeriksaan | Hasil |
| --- | --- |
| Typecheck, lint (423 files), production build | PASS, exit 0 |
| Unit/UI/domain/editor/mention/artifact | 88 passed / 9 files |
| Design/artifact integration dan security | 73 passed, 2 baseline failures / 9 files |
| Design worker regression | 5 passed / 1 file |
| Native PDF/DOCX/XLSX dan Analytics consent | 32 passed / 6 files |
| Artifact client/server boundary rerun | 1 passed / 1 file |
| Real provider final smoke | 1 passed / 1 file, actual GPT-4.1 9Router |
| Full Vitest | PARTIAL, incomplete summary |

Counts merupakan hasil sesungguhnya per invocation dan sebagian suite overlap. Test real provider memakai auth fixture, PostgreSQL schema terisolasi dan object-storage fixture; tidak ada klaim live R2/production.

Jalankan minimal:

```powershell
bun x tsc --noEmit
bun x biome check ./src
bun x vitest run tests/unit/design-editing.test.ts tests/unit/design-editor-workspace.test.tsx tests/unit/design-canvas-ui.test.tsx tests/unit/design-html-safety.test.ts tests/unit/design-canvas-domain.test.ts tests/unit/design-contracts-protocol.test.ts
bun x vitest run tests/integration/design-canvas-generation.test.ts tests/integration/design-canvas-persistence.test.ts tests/integration/artifact-revision.test.ts tests/integration/artifact-download.test.ts tests/integration/artifact-client-boundary.test.ts
bun x vitest run tests/integration/security.test.ts tests/integration/compare.test.ts tests/integration/search.test.ts tests/integration/rag.test.ts tests/integration/chat.test.ts
bun x vitest run
bun run build
```

Ulangi native-document dan Analytics regression suites jika menyentuh jalur bersama. Untuk live model smoke yang bounded, gunakan model aktif yang telah diverifikasi melalui registry lokal (checkpoint sebelumnya `gh/gpt-4.1`) dan environment test yang terisolasi:

```powershell
$env:P5_REAL_MODEL='gh/gpt-4.1'
bun x vitest run tests/integration/design-real-provider.test.ts
Remove-Item Env:P5_REAL_MODEL
```

Gunakan pilihan model yang berlaku saat rerun dan catat hasil actual. Jika credentials/provider tidak tersedia, laporkan blocker terukur. Jangan menyamakan fixture dengan live model atau hasil browser. Pastikan log proses penuh dan exit code nyata; PowerShell stderr warnings dapat menyesatkan status command jika redirection tidak ditangani.

Migration `0039_design_manual_revisions.sql` dan `0040_design_revision_scope.sql` sudah diterapkan pada PostgreSQL localhost sebelumnya. Periksa migration status environment yang digunakan. Jangan migrate atau seed production; gunakan isolated database/schema untuk integration tests. DDL manual origin dan retry scope harus tetap backward compatible.

### Browser verification yang deferred

Bagian 38 P5 mengecualikan Browser QA. Catat kebutuhan berikut untuk fase/otorisasi browser QA yang terpisah: Monaco load/worker CSP, mode/file switch tanpa draft loss, light/dark, mobile/tablet, keyboard/clipboard/undo, text-tool focus/caret/IME/blur/touch, frame drag/pan/zoom, actual visual update setelah save/retry, refresh dan history/download. Jangan mengklaim PASS dari component test saja.

## Evidence lokal dan Definition of Done

Report yang sudah committed adalah `docs/p5-design-editing-report.md`. Log lengkap dari sesi sebelumnya dipindah ke direktori lokal `C:/Users/alghi/AppData/Local/Temp/zonallm-p5-verification-20270101-072751` (seperti `p5-unit-final.log`, `p5-integration-final.log`, `p5-real-final.log`, `p5-regression.log`, `p5-build-verified.log`, `p5-vitest-final.log`). Direktori temporary tersebut mungkin tidak tersedia pada agent di mesin lain; rerun test yang relevan dan simpan evidence baru. Jangan commit log yang mengandung credentials, session data atau private source.

Agent penerus menyelesaikan P5 dengan:

1. Menutup functional gaps dan memeriksa setiap requirement di brief asli.
2. Menjalankan automated gates sampai complete summary tersedia, menyelesaikan regression baru serta menjelaskan baseline/environment issues dengan bukti.
3. Memastikan model-backed AI clarification, scoped retry, persistence, security, credit accounting, version history, manual editing dan unchanged unrelated frames tetap benar.
4. Membuat atomic verified commits dan memperbarui completion report (termasuk 39 item yang diwajibkan brief, daftar file, checks, evidence, migration impact, commit IDs, remaining blockers).
5. Menyatakan COMPLETE hanya jika Definition of Done terpenuhi. Jika ada gate/blocker yang belum terselesaikan, status tetap PARTIAL/BLOCKED dengan sebab spesifik. Dokumentasikan browser-dependent verification secara jujur sesuai scope P5.
