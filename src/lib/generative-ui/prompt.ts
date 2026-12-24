import type { GenerativeUiStrategy } from './capability'
import { GENERATIVE_UI_CATALOG } from './catalog'
import { GENERATIVE_UI_LIMITS } from './schema'

const COMPONENT_LINES = Object.values(GENERATIVE_UI_CATALOG)
  .map((entry) => `- ${entry.usage}: ${entry.description}`)
  .join('\n')

const SPEC_CONTRACT = [
  'Shape: {"version":1,"id":"kebab-id","initialState":{"checked":false,"name":""},"root":{"type":"Stack","id":"root","props":{"gap":"md"},"children":[{"type":"Text","id":"intro","props":{"text":"..."}}]}}',
  'Every node: {"type","id","props"?,"children"?,"visible"?}. Node ids are unique lowercase kebab-case. Containers may have children; leaf components must not.',
  `Components:\n${COMPONENT_LINES}`,
  'State values are string, number, or boolean. Bindings and actions reference state keys declared in initialState.',
  'Text bindings: {"text":{"state":"key"}} on Text, Heading, Caption, and Label.',
  'Visibility: {"visible":{"state":"key","equals":true}} or {"visible":{"state":"key","notEquals":false}}.',
  'Actions: {"type":"setState","path":"key","value":true}, {"type":"toggleState","path":"key"}, {"type":"resetState"}, {"type":"copyText","text":"..."}.',
  'Checkbox requires a boolean state key. Input requires a string state key and stores the raw text.',
  `Limits: ${GENERATIVE_UI_LIMITS.maxComponents} nodes, depth ${GENERATIVE_UI_LIMITS.maxDepth}, text ${GENERATIVE_UI_LIMITS.maxTextLength} characters, ${GENERATIVE_UI_LIMITS.maxStateKeys} state keys, ${GENERATIVE_UI_LIMITS.maxSpecBytes} bytes per component. Unknown types, props, children, bindings, and actions are rejected.`,
].join('\n')

export const GENERATIVE_UI_TOOL_DESCRIPTION = [
  'Render one interactive ZonaLLM UI component at the current position in the response. Call at most twice per response, then continue with Markdown.',
  SPEC_CONTRACT,
  'Keep compositions flat and minimal. Do not wrap everything in Container. Do not add decorative labels, badges, or cards.',
].join('\n')

const TOOL_GUIDE = [
  '# Generative UI (optional)',
  'Use the render_zona_ui tool only when a visual or interactive component materially helps: an interactive explanation, a small simulator, a checklist, a form, or content the user must manipulate. Ordinary answers stay plain Markdown. Never force UI into every answer.',
  'Call the tool at the exact position where the component belongs, between Markdown paragraphs. You may call it at most twice in one response. After each tool result, continue writing Markdown when a closing explanation helps.',
  'Never write the component spec as text, JSON, or a code block in the response. Only the tool call carries it.',
].join('\n')

const TEXT_GUIDE = [
  '# Generative UI (optional)',
  'Add a visual or interactive component only when it materially helps: an interactive explanation, a small simulator, a checklist, a form, or content the user must manipulate. Ordinary answers stay as prose. Never force UI into every answer.',
  'You may include at most two components in one response. Place each one where it belongs between Markdown paragraphs, with explanatory text before and after.',
  'Emit exactly one fenced block with the info string `zona-ui` containing a single JSON object. The block must be valid JSON with no comments and no trailing commas. Never show the JSON anywhere else and never use a plain json code block for UI.',
  '',
  SPEC_CONTRACT,
  'Keep compositions flat and minimal. Do not wrap everything in Container. Do not add decorative labels, badges, or cards.',
].join('\n')

export function buildGenerativeUiGuide(
  strategy: GenerativeUiStrategy,
): string | null {
  if (strategy === 'native-tools') return TOOL_GUIDE
  if (strategy === 'structured-text') return TEXT_GUIDE
  return null
}
