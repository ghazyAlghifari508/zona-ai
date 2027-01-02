import { renderToStaticMarkup } from 'react-dom/server'
import { ArtifactMentionChips } from '../../../src/components/artifacts/ArtifactMentionChips'

const base = {
  artifactId: '10000000-0000-4000-8000-000000000001',
  versionId: '20000000-0000-4000-8000-000000000001',
  position: 0,
  title: 'Laporan',
  version: 1,
  fileName: 'a.pdf',
  modelDisplayName: 'DeepSeek',
}
const strip = (h: string) => h.replace(/<[^>]+>/g, '|')
const nat = strip(renderToStaticMarkup(<ArtifactMentionChips mentions={[{ ...base, kind: 'pdf', mode: 'context' }]} onRemove={() => {}} onModeChange={() => {}} />))
const design = strip(renderToStaticMarkup(<ArtifactMentionChips mentions={[{ ...base, kind: 'design-canvas', mode: 'context' }]} onRemove={() => {}} onModeChange={() => {}} />))
console.log(JSON.stringify({ nativeText: nat, nativeOffersRevisi: nat.includes('Revisi'), designText: design, designOffersToggle: design.includes('Referensi') }))
