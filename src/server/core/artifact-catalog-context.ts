import {
  type ArtifactSummary,
  isNativeDocumentKind,
} from '../../lib/artifacts/contracts'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/artifact-catalog-context.ts is server-only')
}

export function buildArtifactCatalogContext(
  summaries: readonly ArtifactSummary[],
): string {
  if (summaries.length === 0) return ''

  const nativeDocs = summaries.filter((s) => isNativeDocumentKind(s.kind))
  const legacyArtifacts = summaries.filter((s) => !isNativeDocumentKind(s.kind))
  const sections: string[] = []

  if (nativeDocs.length > 0) {
    const docLines = nativeDocs.map(
      (s) =>
        `- "${s.title}" (format: ${s.kind.toUpperCase()}, v${s.currentVersion}, file: ${s.fileName}) [artifactId: ${s.artifactId}, versionId: ${s.currentVersionId}]`,
    )
    sections.push(
      [
        'Generated document files in this conversation:',
        ...docLines,
        'When the user asks to revise, update, or convert one of these documents, pass mode="revise" (same format, creates next version) or mode="convert" (different format, creates new file) with its artifactId and versionId. If the reference is ambiguous across multiple files, ask the user to clarify instead of guessing.',
      ].join('\n'),
    )
  }

  if (legacyArtifacts.length > 0) {
    const lines = legacyArtifacts.map(
      (s) =>
        `- "${s.title}" (${s.kind}, v${s.currentVersion}, file: ${s.fileName}) [ID: ${s.artifactId}]`,
    )
    sections.push(
      [
        'The following artifacts currently exist in this conversation:',
        ...lines,
        '',
        'If the user is asking to view, update, revise, or reference an existing artifact, instruct them to explicitly select it with @ in their prompt.',
      ].join('\n'),
    )
  }

  return sections.join('\n\n')
}
