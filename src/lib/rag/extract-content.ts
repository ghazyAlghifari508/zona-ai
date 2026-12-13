export async function extractDocumentContent(
  bytes: Uint8Array,
  mimeType: string,
): Promise<string> {
  if (mimeType === 'application/pdf') {
    const { extractText } = await import('unpdf')
    const { text } = await extractText(bytes, { mergePages: true })
    return text.trim()
  }
  if (
    mimeType ===
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const { extractRawText } = await import('mammoth')
    return (await extractRawText({ buffer: Buffer.from(bytes) })).value.trim()
  }
  return Buffer.from(bytes).toString('utf8').trim()
}
