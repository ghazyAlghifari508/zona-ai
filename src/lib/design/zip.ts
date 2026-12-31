import { type DesignCanvasDocument, sanitizeDesignFileStem } from './contracts'
import { finalizeFrameDocument } from './frame-document'

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

export type ZipEntryInput = {
  fileName: string
  data: Uint8Array
}

export function sanitizeZipEntryName(raw: string, fallback = 'file'): string {
  const leaf = raw.split('/').pop()?.split('\\').pop() ?? raw
  const cleaned = leaf
    .replace(/\.\./g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 100)
  return cleaned || fallback
}

function deduplicateEntryName(fileName: string, used: Set<string>): string {
  const lower = fileName.toLowerCase()
  if (!used.has(lower)) {
    used.add(lower)
    return fileName
  }
  const dot = fileName.lastIndexOf('.')
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName
  const ext = dot > 0 ? fileName.slice(dot) : ''
  let counter = 2
  while (counter < 1000) {
    const candidate = `${stem}-${counter}${ext}`
    if (!used.has(candidate.toLowerCase())) {
      used.add(candidate.toLowerCase())
      return candidate
    }
    counter += 1
  }
  throw new Error('Too many duplicate archive filenames')
}

export function createZipArchive(
  entries: readonly ZipEntryInput[],
): Uint8Array {
  if (entries.length === 0) {
    throw new Error('Cannot create an empty ZIP archive')
  }
  const encoder = new TextEncoder()
  const usedNames = new Set<string>()
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const safeName = deduplicateEntryName(
      sanitizeZipEntryName(entry.fileName),
      usedNames,
    )
    const nameBytes = encoder.encode(safeName)
    const data = entry.data
    const crc = computeCrc32(data)
    const size = data.byteLength

    const localHeader = new Uint8Array(30 + nameBytes.byteLength)
    const localView = new DataView(localHeader.buffer)
    localView.setUint32(0, 0x04034b50, true)
    localView.setUint16(4, 20, true)
    localView.setUint16(6, 0x0800, true)
    localView.setUint16(8, 0, true)
    localView.setUint16(10, 0, true)
    localView.setUint16(12, 0x5421, true)
    localView.setUint32(14, crc, true)
    localView.setUint32(18, size, true)
    localView.setUint32(22, size, true)
    localView.setUint16(26, nameBytes.byteLength, true)
    localView.setUint16(28, 0, true)
    localHeader.set(nameBytes, 30)

    localParts.push(localHeader, data)

    const centralHeader = new Uint8Array(46 + nameBytes.byteLength)
    const centralView = new DataView(centralHeader.buffer)
    centralView.setUint32(0, 0x02014b50, true)
    centralView.setUint16(4, 20, true)
    centralView.setUint16(6, 20, true)
    centralView.setUint16(8, 0x0800, true)
    centralView.setUint16(10, 0, true)
    centralView.setUint16(12, 0, true)
    centralView.setUint16(14, 0x5421, true)
    centralView.setUint32(16, crc, true)
    centralView.setUint32(20, size, true)
    centralView.setUint32(24, size, true)
    centralView.setUint16(28, nameBytes.byteLength, true)
    centralView.setUint16(30, 0, true)
    centralView.setUint16(32, 0, true)
    centralView.setUint16(34, 0, true)
    centralView.setUint16(36, 0, true)
    centralView.setUint32(38, 0, true)
    centralView.setUint32(42, offset, true)
    centralHeader.set(nameBytes, 46)
    centralParts.push(centralHeader)

    offset += localHeader.byteLength + size
  }

  let centralSize = 0
  for (const part of centralParts) centralSize += part.byteLength

  const eocd = new Uint8Array(22)
  const eocdView = new DataView(eocd.buffer)
  eocdView.setUint32(0, 0x06054b50, true)
  eocdView.setUint16(4, 0, true)
  eocdView.setUint16(6, 0, true)
  eocdView.setUint16(8, entries.length, true)
  eocdView.setUint16(10, entries.length, true)
  eocdView.setUint32(12, centralSize, true)
  eocdView.setUint32(16, offset, true)
  eocdView.setUint16(20, 0, true)

  const totalLength = offset + centralSize + eocd.byteLength
  const archive = new Uint8Array(totalLength)
  let cursor = 0
  for (const part of localParts) {
    archive.set(part, cursor)
    cursor += part.byteLength
  }
  for (const part of centralParts) {
    archive.set(part, cursor)
    cursor += part.byteLength
  }
  archive.set(eocd, cursor)
  return archive
}

export function buildDesignZipArchive(doc: DesignCanvasDocument): Uint8Array {
  const encoder = new TextEncoder()
  const entries: ZipEntryInput[] = doc.frames.map((frame, index) => {
    const prefix = String(index + 1).padStart(2, '0')
    const stem = sanitizeDesignFileStem(frame.id, `frame-${prefix}`)
    return {
      fileName: `${prefix}-${stem}.html`,
      data: encoder.encode(finalizeFrameDocument(frame.html)),
    }
  })
  const readmeLines = [
    `${doc.title}`,
    `Platform: ${doc.platform}`,
    `Frames: ${doc.frames.length}`,
    '',
    'Each HTML file is a self-contained static UI prototype generated by ZonaLLM.',
    'External scripts, remote fonts, and remote images are disabled by default.',
    '',
    'Files:',
    ...entries.map(
      (entry, index) =>
        `- ${entry.fileName}: ${doc.frames[index].name} (${doc.frames[index].width}x${doc.frames[index].height})`,
    ),
  ]
  entries.push({
    fileName: 'README.txt',
    data: encoder.encode(`${readmeLines.join('\n')}\n`),
  })
  return createZipArchive(entries)
}
