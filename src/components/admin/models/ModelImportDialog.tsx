import {
  Alert01Icon,
  Loading03Icon,
  Upload04Icon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useRef, useState } from 'react'
import { AdminButton } from '@/components/admin/AdminButton'
import {
  AdminDialogContent,
  AdminDialogDescription,
  AdminDialogTitle,
} from '@/components/admin/AdminDialog'
import { AdminNotice } from '@/components/admin/AdminNotice'
import {
  Dialog,
  DialogClose,
  DialogFooter,
  DialogHeader,
} from '@/components/ui/dialog'
import { ProviderIcon } from '@/components/ui/ProviderIcons'
import {
  MAX_MODEL_IMPORT_BYTES,
  type ModelImportApplyResult,
  type ModelImportMode,
  type ModelImportPreview,
} from '@/lib/models/model-transfer'
import { cn } from '@/lib/utils'
import { serverErrorMessage } from '@/lib/utils/errors'
import {
  applyModelImportFn,
  previewModelImportFn,
} from '@/server/functions/admin-models'

function actionLabel(action: ModelImportPreview['records'][number]['action']) {
  switch (action) {
    case 'create':
      return 'Baru'
    case 'update':
      return 'Berubah'
    case 'unchanged':
      return 'Tidak berubah'
  }
}

function availabilityLabel(
  availability: ModelImportPreview['records'][number]['availability'],
) {
  switch (availability) {
    case 'available':
      return 'Tersedia di 9Router'
    case 'absent':
      return 'Tidak ada di katalog tujuan'
    case 'unknown':
      return 'Belum terverifikasi'
  }
}

export function ModelImportDialog({
  open,
  onOpenChange,
  onApplied,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onApplied: (result: ModelImportApplyResult) => void | Promise<void>
}) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [content, setContent] = useState('')
  const [preview, setPreview] = useState<ModelImportPreview | null>(null)
  const [mode, setMode] = useState<ModelImportMode>('add_missing')
  const [allowDisabledFallback, setAllowDisabledFallback] = useState(false)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busy = loadingPreview || applying
  const invalidRecords = preview?.invalidRecords ?? []
  const conflicts = preview?.conflicts ?? []
  const hasBlockingRecords =
    (preview?.counts.invalid ?? 0) > 0 || (preview?.counts.conflict ?? 0) > 0

  const reset = () => {
    setFileName(null)
    setContent('')
    setPreview(null)
    setMode('add_missing')
    setAllowDisabledFallback(false)
    setLoadingPreview(false)
    setApplying(false)
    setError(null)
  }

  const handleOpenChange = (next: boolean) => {
    if (!next && busy) return
    if (!next) reset()
    onOpenChange(next)
  }

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    setPreview(null)
    setFileName(file.name)
    if (file.size > MAX_MODEL_IMPORT_BYTES) {
      setContent('')
      setError('Ukuran file konfigurasi melebihi batas 512 KB.')
      return
    }
    let text: string
    try {
      text = await file.text()
    } catch {
      setError('File konfigurasi tidak dapat dibaca.')
      return
    }
    setContent(text)
    setLoadingPreview(true)
    try {
      const result = await previewModelImportFn({ data: { content: text } })
      setPreview(result)
    } catch (previewError) {
      setError(
        serverErrorMessage(
          previewError,
          'Pratinjau impor gagal dimuat. Periksa file konfigurasi.',
        ),
      )
    } finally {
      setLoadingPreview(false)
    }
  }

  const handleApply = async () => {
    if (!preview || !content || hasBlockingRecords) return
    setApplying(true)
    setError(null)
    try {
      const result = await applyModelImportFn({
        data: { content, mode, allowDisabledFallback },
      })
      await onApplied(result)
      reset()
      onOpenChange(false)
    } catch (applyError) {
      setError(
        serverErrorMessage(
          applyError,
          'Impor konfigurasi gagal diterapkan. Tidak ada perubahan yang disimpan.',
        ),
      )
    } finally {
      setApplying(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <AdminDialogContent className="w-[min(720px,calc(100vw-1.5rem))] max-w-none max-h-[calc(100dvh-2rem)] gap-0 overflow-hidden p-0 focus:outline-none">
        <div className="flex min-h-0 flex-col">
          <div className="border-b border-admin-border px-6 py-5">
            <DialogHeader>
              <AdminDialogTitle>Impor konfigurasi model</AdminDialogTitle>
              <AdminDialogDescription>
                Pilih file JSON yang diekspor dari ZonaLLM. Semua konfigurasi
                divalidasi di server sebelum diterapkan.
              </AdminDialogDescription>
            </DialogHeader>
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5 text-[13px]">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              data-testid="model-import-file"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                void handleFile(file)
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <AdminButton
                variant={preview ? 'secondary' : 'primary'}
                size="sm"
                disabled={busy}
                data-testid="model-import-pick-file"
                onClick={() => fileInputRef.current?.click()}
              >
                {loadingPreview ? (
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    size={14}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <HugeiconsIcon
                    icon={Upload04Icon}
                    size={14}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
                {loadingPreview
                  ? 'Membaca konfigurasi...'
                  : preview
                    ? 'Pilih file lain'
                    : 'Pilih file konfigurasi'}
              </AdminButton>
              {fileName && (
                <span className="min-w-0 truncate text-[12px] text-admin-muted">
                  {fileName}
                </span>
              )}
            </div>

            {!preview && !loadingPreview && (
              <p className="text-[12px] leading-relaxed text-admin-muted">
                Format yang didukung: dokumen{' '}
                <span className="font-mono">zonallm-models</span> versi 1,
                maksimum 512 KB dan 500 model. Impor tidak menghapus model yang
                tidak ada di file.
              </p>
            )}

            {error && (
              <AdminNotice
                tone="error"
                role="alert"
                testId="model-import-error"
              >
                {error}
              </AdminNotice>
            )}

            {preview && (
              <>
                <div
                  data-testid="model-import-summary"
                  className="space-y-1 rounded-md border border-admin-border bg-admin-sidebar px-3 py-2.5"
                >
                  <p className="font-medium text-admin-text">
                    {preview.counts.total} model · {preview.counts.create} baru
                    · {preview.counts.update} berubah ·{' '}
                    {preview.counts.unchanged} tidak berubah
                  </p>
                  <p className="text-[12px] text-admin-muted">
                    Diekspor {preview.exportedAt}
                  </p>
                  {preview.discovery.status === 'unavailable' && (
                    <p
                      data-testid="model-import-discovery-warning"
                      className="flex items-start gap-1.5 text-[12px] leading-snug text-graphite"
                    >
                      <HugeiconsIcon
                        icon={Alert01Icon}
                        size={14}
                        strokeWidth={1.75}
                        className="mt-0.5 shrink-0 text-marigold"
                        aria-hidden="true"
                      />
                      <span>
                        {preview.discovery.message ??
                          'Katalog 9Router tujuan tidak dapat diverifikasi.'}
                      </span>
                    </p>
                  )}
                  {preview.counts.blockedActivation > 0 && (
                    <p className="text-[12px] leading-snug text-graphite">
                      {preview.counts.blockedActivation} model aktif di file
                      tidak tersedia atau belum terverifikasi di katalog tujuan.
                    </p>
                  )}
                  {(preview.counts.invalid ?? 0) > 0 && (
                    <p
                      data-testid="model-import-invalid-warning"
                      className="text-[12px] leading-snug text-coral"
                    >
                      {preview.counts.invalid} record tidak valid. Perbaiki file
                      sebelum menerapkan impor.
                    </p>
                  )}
                  {(preview.counts.conflict ?? 0) > 0 && (
                    <p
                      data-testid="model-import-conflict-warning"
                      className="text-[12px] leading-snug text-coral"
                    >
                      {preview.counts.conflict} record berkonflik karena ID
                      model duplikat.
                    </p>
                  )}
                </div>

                {invalidRecords.length > 0 && (
                  <div
                    data-testid="model-import-invalid-records"
                    className="overflow-hidden rounded-md border border-admin-border"
                  >
                    <p className="border-b border-admin-border bg-admin-sidebar px-3 py-2 text-[12px] font-medium text-coral">
                      Record tidak valid
                    </p>
                    <ul className="max-h-40 divide-y divide-admin-border overflow-y-auto">
                      {invalidRecords.map((record) => (
                        <li
                          key={`invalid-${record.index}`}
                          className="px-3 py-2 text-[11.5px] leading-snug text-admin-muted"
                        >
                          <span className="font-medium text-admin-text">
                            Baris {record.index}
                          </span>
                          {record.upstreamModelId
                            ? ` · ${record.upstreamModelId}`
                            : ''}{' '}
                          — {record.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {conflicts.length > 0 && (
                  <div
                    data-testid="model-import-conflicts"
                    className="overflow-hidden rounded-md border border-admin-border"
                  >
                    <p className="border-b border-admin-border bg-admin-sidebar px-3 py-2 text-[12px] font-medium text-coral">
                      Konflik ID model
                    </p>
                    <ul className="max-h-40 divide-y divide-admin-border overflow-y-auto">
                      {conflicts.map((conflict) => (
                        <li
                          key={conflict.upstreamModelId}
                          className="px-3 py-2 text-[11.5px] leading-snug text-admin-muted"
                        >
                          <span className="font-medium text-admin-text">
                            {conflict.upstreamModelId}
                          </span>{' '}
                          — baris {conflict.indices.join(', ')}:{' '}
                          {conflict.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="overflow-hidden rounded-md border border-admin-border">
                  <ul
                    data-testid="model-import-records"
                    className="max-h-64 divide-y divide-admin-border overflow-y-auto"
                  >
                    {preview.records.map((record) => (
                      <li
                        key={record.upstreamModelId}
                        className="flex items-start gap-2.5 px-3 py-2.5"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-admin-border bg-admin-surface">
                          <ProviderIcon
                            provider={record.provider}
                            vendor={record.vendor}
                            iconKey={record.iconKey}
                            size={15}
                          />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="truncate text-[12.5px] font-medium text-admin-text">
                              {record.displayName}
                            </span>
                            <span className="text-[11px] text-admin-muted">
                              {actionLabel(record.action)}
                            </span>
                            <span
                              className={cn(
                                'text-[11px]',
                                record.availability === 'available'
                                  ? 'text-success'
                                  : 'text-coral',
                              )}
                            >
                              {availabilityLabel(record.availability)}
                            </span>
                          </div>
                          <p
                            className="truncate font-mono text-[11px] text-admin-muted"
                            title={record.upstreamModelId}
                          >
                            {record.upstreamModelId}
                          </p>
                          {record.changes.length > 0 && (
                            <p
                              className="truncate text-[11px] text-admin-muted"
                              title={record.changes.join(', ')}
                            >
                              Perubahan: {record.changes.join(', ')}
                            </p>
                          )}
                          {record.willSaveDisabled && (
                            <p className="text-[11px] leading-snug text-admin-muted">
                              Tidak akan diaktifkan di lingkungan tujuan.
                              {record.availabilityMessage
                                ? ` ${record.availabilityMessage}`
                                : ''}
                            </p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>

                <fieldset className="space-y-2">
                  <legend className="text-[12.5px] font-semibold text-admin-text">
                    Mode impor
                  </legend>
                  <label className="flex cursor-pointer items-start gap-2.5 text-[12.5px] text-admin-text">
                    <input
                      type="radio"
                      name="import-mode"
                      data-testid="model-import-mode-add-missing"
                      checked={mode === 'add_missing'}
                      onChange={() => setMode('add_missing')}
                      className="mt-0.5 h-3.5 w-3.5 accent-admin-text"
                    />
                    <span>
                      <span className="block font-medium">
                        Tambah model yang belum ada
                      </span>
                      <span className="block text-[11.5px] text-admin-muted">
                        Konfigurasi model yang sudah terdaftar tidak diubah.
                      </span>
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-start gap-2.5 text-[12.5px] text-admin-text">
                    <input
                      type="radio"
                      name="import-mode"
                      data-testid="model-import-mode-add-update"
                      checked={mode === 'add_and_update'}
                      onChange={() => setMode('add_and_update')}
                      className="mt-0.5 h-3.5 w-3.5 accent-admin-text"
                    />
                    <span>
                      <span className="block font-medium">
                        Tambah dan perbarui model
                      </span>
                      <span className="block text-[11.5px] text-admin-muted">
                        Model yang cocok diperbarui; model yang tidak ada di
                        file tidak dihapus.
                      </span>
                    </span>
                  </label>
                </fieldset>

                {preview.counts.blockedActivation > 0 && (
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-admin-border bg-admin-sidebar px-3 py-2.5 text-[12px] text-admin-text">
                    <input
                      type="checkbox"
                      data-testid="model-import-allow-disabled"
                      checked={allowDisabledFallback}
                      onChange={(event) =>
                        setAllowDisabledFallback(event.target.checked)
                      }
                      className="mt-0.5 h-4 w-4 accent-admin-text"
                    />
                    <span>
                      Simpan model yang tidak tersedia atau belum terverifikasi
                      sebagai nonaktif. Tanpa opsi ini, catatan tersebut
                      dilewati.
                    </span>
                  </label>
                )}
              </>
            )}
          </div>

          <div className="border-t border-admin-border px-6 py-4">
            <DialogFooter className="gap-2">
              <DialogClose asChild>
                <AdminButton
                  variant="secondary"
                  disabled={busy}
                  data-testid="model-import-cancel"
                >
                  Batal
                </AdminButton>
              </DialogClose>
              <AdminButton
                variant="primary"
                data-testid="model-import-apply"
                disabled={busy || !preview || hasBlockingRecords}
                title={
                  hasBlockingRecords
                    ? 'Perbaiki record tidak valid atau konflik sebelum menerapkan impor.'
                    : undefined
                }
                onClick={() => void handleApply()}
              >
                {applying && (
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    size={14}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                )}
                Terapkan impor
              </AdminButton>
            </DialogFooter>
          </div>
        </div>
      </AdminDialogContent>
    </Dialog>
  )
}
