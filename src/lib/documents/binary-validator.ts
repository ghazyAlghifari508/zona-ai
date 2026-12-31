import {
  MAX_DOCUMENT_BINARY_BYTES,
  MAX_DOCUMENT_UNCOMPRESSED_ZIP_BYTES,
  MAX_DOCUMENT_ZIP_ENTRIES,
} from './limits'

export type NativeDocumentFormat = 'pdf' | 'docx' | 'xlsx'

export type BinaryValidationResult =
  | { ok: true; size: number; entryNames?: string[] }
  | { ok: false; reason: string }

const EOCD_SIGNATURE = 0x06054b50
const CENTRAL_HEADER_SIGNATURE = 0x02014b50

export function inspectZipEntries(
  buffer: Uint8Array,
):
  | { ok: true; entries: string[]; totalUncompressed: number }
  | { ok: false; reason: string } {
  if (buffer.byteLength < 22) {
    return { ok: false, reason: 'Archive is truncated' }
  }
  if (
    buffer[0] !== 0x50 ||
    buffer[1] !== 0x4b ||
    buffer[2] !== 0x03 ||
    buffer[3] !== 0x04
  ) {
    return { ok: false, reason: 'Invalid ZIP local file signature' }
  }

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  const minOffset = Math.max(0, buffer.byteLength - 65557)
  let eocdOffset = -1
  for (let offset = buffer.byteLength - 22; offset >= minOffset; offset -= 1) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) {
      eocdOffset = offset
      break
    }
  }
  if (eocdOffset < 0) {
    return { ok: false, reason: 'ZIP central directory record missing' }
  }

  const entryCount = view.getUint16(eocdOffset + 10, true)
  const cdSize = view.getUint32(eocdOffset + 12, true)
  const cdOffset = view.getUint32(eocdOffset + 16, true)

  if (entryCount === 0 || entryCount > MAX_DOCUMENT_ZIP_ENTRIES) {
    return { ok: false, reason: `Unexpected ZIP entry count: ${entryCount}` }
  }
  if (cdOffset + cdSize > eocdOffset) {
    return { ok: false, reason: 'ZIP central directory bounds invalid' }
  }

  const decoder = new TextDecoder('utf-8', { fatal: false })
  const entries: string[] = []
  let totalUncompressed = 0
  let cursor = cdOffset

  for (let i = 0; i < entryCount; i += 1) {
    if (cursor + 46 > buffer.byteLength) {
      return { ok: false, reason: 'ZIP central header truncated' }
    }
    if (view.getUint32(cursor, true) !== CENTRAL_HEADER_SIGNATURE) {
      return { ok: false, reason: 'ZIP central header signature invalid' }
    }
    const uncompressedSize = view.getUint32(cursor + 24, true)
    const nameLen = view.getUint16(cursor + 28, true)
    const extraLen = view.getUint16(cursor + 30, true)
    const commentLen = view.getUint16(cursor + 32, true)
    const nameStart = cursor + 46
    const nameEnd = nameStart + nameLen
    if (nameEnd > buffer.byteLength) {
      return { ok: false, reason: 'ZIP entry filename truncated' }
    }
    const entryName = decoder.decode(buffer.subarray(nameStart, nameEnd))
    if (
      entryName.includes('..') ||
      entryName.startsWith('/') ||
      entryName.startsWith('\\')
    ) {
      return { ok: false, reason: `Unsafe ZIP entry path: ${entryName}` }
    }
    totalUncompressed += uncompressedSize
    if (totalUncompressed > MAX_DOCUMENT_UNCOMPRESSED_ZIP_BYTES) {
      return { ok: false, reason: 'Archive uncompressed size exceeds limit' }
    }
    entries.push(entryName)
    cursor = nameEnd + extraLen + commentLen
  }

  return { ok: true, entries, totalUncompressed }
}

const PDF_FORBIDDEN_ACTION_PATTERN =
  /\/(?:JavaScript|JS|Launch|OpenAction|EmbeddedFile)\b/

export function validateGeneratedBinary(
  bytes: Uint8Array,
  format: NativeDocumentFormat,
): BinaryValidationResult {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
    return { ok: false, reason: 'Generated file is empty' }
  }
  if (bytes.byteLength > MAX_DOCUMENT_BINARY_BYTES) {
    return {
      ok: false,
      reason: `Generated file exceeds maximum size of ${MAX_DOCUMENT_BINARY_BYTES} bytes`,
    }
  }

  if (format === 'pdf') {
    const header = Buffer.from(bytes.subarray(0, 8)).toString('ascii')
    if (!header.startsWith('%PDF-')) {
      return { ok: false, reason: 'Invalid PDF file header' }
    }
    const tailLength = Math.min(bytes.byteLength, 1024)
    const tail = Buffer.from(
      bytes.subarray(bytes.byteLength - tailLength),
    ).toString('ascii')
    if (!tail.includes('%%EOF')) {
      return { ok: false, reason: 'PDF EOF trailer missing' }
    }
    const latin = Buffer.from(bytes).toString('latin1')
    if (PDF_FORBIDDEN_ACTION_PATTERN.test(latin)) {
      return {
        ok: false,
        reason: 'PDF contains disallowed active actions or embedded files',
      }
    }
    return { ok: true, size: bytes.byteLength }
  }

  const zip = inspectZipEntries(bytes)
  if (!zip.ok) return { ok: false, reason: zip.reason }
  const entrySet = new Set(zip.entries)
  if (!entrySet.has('[Content_Types].xml') || !entrySet.has('_rels/.rels')) {
    return { ok: false, reason: 'Missing required OOXML package metadata' }
  }

  for (const entry of zip.entries) {
    const lower = entry.toLowerCase()
    if (lower.includes('vbaproject.bin') || lower.includes('vbadata.xml')) {
      return { ok: false, reason: 'Macro-enabled Office files are forbidden' }
    }
  }

  if (format === 'docx') {
    if (!entrySet.has('word/document.xml')) {
      return { ok: false, reason: 'Missing word/document.xml entry' }
    }
    return { ok: true, size: bytes.byteLength, entryNames: zip.entries }
  }

  if (!entrySet.has('xl/workbook.xml')) {
    return { ok: false, reason: 'Missing xl/workbook.xml entry' }
  }
  const hasSheet = zip.entries.some(
    (entry) => entry.startsWith('xl/worksheets/') && entry.endsWith('.xml'),
  )
  if (!hasSheet) {
    return { ok: false, reason: 'Workbook contains no worksheet entries' }
  }
  for (const entry of zip.entries) {
    if (entry.toLowerCase().startsWith('xl/externallinks/')) {
      return {
        ok: false,
        reason: 'External workbook links are forbidden',
      }
    }
  }
  return { ok: true, size: bytes.byteLength, entryNames: zip.entries }
}
