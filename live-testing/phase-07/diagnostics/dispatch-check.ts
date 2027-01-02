import { resolveArtifactDispatch } from '../../../src/lib/artifacts/mentions'
const m = [{ artifactId: '10000000-0000-4000-8000-0000000000a1', versionId: '10000000-0000-4000-8000-0000000000a2', mode: 'context' as const }]
for (const content of ['Tambah bagian ringkas tentang rencana mitigasi risiko pada dokumen ini.', 'Tambah bagian tentang risiko.']) {
  console.log(JSON.stringify(resolveArtifactDispatch({ skillId: 'none', mentions: m, content })))
}
