import { CALC_LIMITS } from './calc'
import type { GenerativeUiStrategy } from './capability'
import { GENERATIVE_UI_CATALOG } from './catalog'
import { GENERATIVE_UI_LIMITS } from './schema'

const COMPONENT_LINES = Object.values(GENERATIVE_UI_CATALOG)
  .map((entry) => `- ${entry.usage}: ${entry.description}`)
  .join('\n')

const SPEC_CONTRACT = [
  'The spec argument is always the full envelope with version, id, initialState?, derived?, and root. Never pass a bare component node as spec. Unknown envelope keys (such as reason) reject the entire spec. Shape: {"version":1,"id":"kebab-id","initialState":{"price":100000,"discount":10},"derived":{"final":{"type":"format","value":{"type":"binary","op":"sub","left":{"type":"ref","key":"price"},"right":{"type":"percent","value":{"type":"ref","key":"discount"},"of":{"type":"ref","key":"price"}}},"formatStyle":"currency","currency":"IDR"}},"root":{"type":"Stack","id":"root","props":{"gap":"md"},"children":[...]}}',
  'Every node: {"type","id","props"?,"children"?,"visible"?}. All component fields (text, label, bind, items, questions, columns, rows, categories, series, slices, action) MUST be inside props. Never place them beside type/id. Node ids are unique lowercase kebab-case. Containers may have children; leaf components must not.',
  'Svg/Plot example: {"version":1,"id":"triangle","initialState":{"base":120,"height":80},"derived":{"area":{"type":"binary","op":"div","left":{"type":"binary","op":"mul","left":{"type":"ref","key":"base"},"right":{"type":"ref","key":"height"}},"right":{"type":"literal","value":2}},"areaText":{"type":"format","value":{"type":"ref","key":"area"},"formatStyle":"number","digits":0}},"root":{"type":"Stack","id":"root","children":[{"type":"NumericInput","id":"base","props":{"label":"Alas","bind":"base"}},{"type":"NumericInput","id":"height","props":{"label":"Tinggi","bind":"height"}},{"type":"Svg","id":"triangle-svg","props":{"viewBox":[320,240],"elements":[{"type":"polygon","props":{"points":"40,200 280,200 40,60","fill":"#dbeafe","stroke":"#2563eb","strokeWidth":2}},{"type":"path","props":{"d":"M40 184 h16 v16","fill":"none","stroke":"#2563eb"}},{"type":"text","props":{"x":160,"y":224,"content":"base","textAnchor":"middle","fontSize":13}},{"type":"text","props":{"x":22,"y":130,"content":"height","textAnchor":"middle","fontSize":13,"transform":"rotate(-90 22 130)"}},{"type":"text","props":{"x":160,"y":28,"content":"Area = 1/2 x base x height","textAnchor":"middle","fontSize":14,"fontWeight":"600"}}]}},{"type":"Metric","id":"area-metric","props":{"label":"Luas","value":{"derived":"areaText"}}}]}}. Plot example: {"version":1,"id":"quadratic","initialState":{"a":1},"root":{"type":"Stack","id":"root","children":[{"type":"NumericInput","id":"a","props":{"label":"a","bind":"a","min":-3,"max":3}},{"type":"Plot","id":"plot","props":{"expression":{"type":"binary","op":"mul","left":{"type":"ref","key":"a"},"right":{"type":"binary","op":"pow","left":{"type":"ref","key":"x"},"right":{"type":"literal","value":2}}},"xMin":-4,"xMax":4}}]}}.',
  'Examples: Checklist {"type":"Checklist","id":"deploy","props":{"title":"Deploy","items":[{"id":"build","label":"Build"}]}}; Quiz {"type":"Quiz","id":"quiz","props":{"questions":[{"id":"q1","prompt":"...","type":"single","options":[{"id":"a","label":"A"}],"correct":["a"]}]}}; Chart {"type":"Chart","id":"chart","props":{"kind":"bar","categories":["A","B"],"series":[{"name":"Kredit","values":[1,2]}],"caption":"Data ilustratif"}}; Table {"type":"Table","id":"table","props":{"columns":[{"label":"Nama"}],"rows":[["A"]]}}; calculator root {"type":"Stack","id":"root","children":[{"type":"NumericInput","id":"price","props":{"bind":"price","label":"Harga"}},{"type":"Metric","id":"total","props":{"label":"Total","value":{"derived":"totalText"}}}]}.',
  `Components:\n${COMPONENT_LINES}`,
  'State values are string, number, or boolean. Bindings and actions reference keys declared in initialState. initialState key type must match its control: Input/Textarea/Select/RadioGroup/SegmentedControl/Tabs = string, NumericInput/Slider = number, Checkbox/Toggle = boolean. SegmentedControl and Tabs initialState must equal one option/tab value.',
  'Text props accept a literal string, {"state":"key"}, or {"derived":"key"}. Progress value accepts a number, {"state":"key"}, or {"derived":"key"}. Component bindings are always {"state":"key"} or {"derived":"key"}, never calc expression objects.',
  'Visibility/disabled: {"visible":{"state":"key","equals":true}} or {"notEquals":false}; the same shape works on "disabled".',
  'Actions: {"type":"setState","path":"key","value":true}, {"type":"toggleState","path":"key"}, {"type":"resetState"}, {"type":"copyText","text":"..."}.',
  'Derived values: top-level "derived" map of expression trees evaluated locally on every state change. Never use eval or JS. Nodes: {"type":"literal","value":5|true|"text"}, {"type":"ref","key":"stateOrDerivedKey"}, {"type":"binary","op":"add|sub|mul|div|mod|min|max|pow","left":expr,"right":expr}, {"type":"round","value":expr,"digits":0}, {"type":"abs","value":expr}, {"type":"sqrt","value":expr}, {"type":"percent","value":expr,"of":expr} (value percent of), {"type":"compare","op":"eq|neq|gt|gte|lt|lte","left":expr,"right":expr}, {"type":"logical","op":"and|or","values":[expr,expr]}, {"type":"not","value":expr}, {"type":"conditional","condition":expr,"consequent":expr,"alternate":expr}, {"type":"aggregate","op":"sum|avg|min|max|count","values":[expr,expr]}, {"type":"format","value":expr,"formatStyle":"number|currency|percent","currency":"IDR|USD","digits":0|1|2|3|4,"locale":"id-ID|en-US"}. A format node returns a formatted string; other nodes return numbers or booleans. Division by zero yields "—".',
  'Svg: declarative element tree, never raw SVG markup. Every element is {"type":"rect","id?":"...","props":{"x":10,"y":10,"width":80,"height":40,"fill":"#0075de"},"children"?:[...]}; all attributes MUST be inside props, and group children use "children" (not "elements"). viewBox is [width,height] or [minX,minY,width,height] with positive dimensions. Bind numeric/text/fill/stroke props with {"state":"key"} or {"derived":"key"}; pair with controls in the same spec for interactive geometry. When a control changes a shape, bind the shape geometry props (x/y/width/height/points), not only a text readout. Plot: restricted expression with free variable x; coefficient refs can point to state/derived values. For architecture/sequence/ER diagrams or step animations use render_zona_visual.',
  'SVG layout: leave 20-32px clear margin inside the viewBox and keep every shape inside it. Never place text over a shape edge, inside a filled shape, or on top of another label. Put the title/formula in its own band (y 16-32) above the drawing. Dimension labels sit OUTSIDE the shape: base centered below it (textAnchor middle, y = shape bottom + 20), height to the LEFT rotated -90 (x = shape left - 16, textAnchor middle). Use fontSize 12-14 and fontWeight "600" at most. If two labels would collide, enlarge the viewBox or move the label; never overlap. Keep text short (max 2-3 words per label) and plain (no LaTeX markup). Every polygon needs 3 distinct vertices and a line needs two different endpoints: never repeat the same point, and when one coordinate binds to state keep the other coordinates fixed so the shape stays visible. Clean triangle example: viewBox [320,240]; polygon points "40,200 280,200 40,60" fill "#dbeafe" stroke "#2563eb" strokeWidth 2; right-angle path d "M40 184 h16 v16" fill "none" stroke "#2563eb"; text x=160 y=224 content "base" textAnchor "middle" fontSize 13; text x=22 y=130 content "height" textAnchor "middle" fontSize 13 transform "rotate(-90 22 130)"; text x=160 y=28 content "Area = 1/2 x base x height" textAnchor "middle" fontSize 14 fontWeight "600".',
  'Charts: bar/hbar/line/area use categories plus series values aligned by index; use null for missing values (never 0). pie uses slices. scatter uses series points {x,y}. Put illustrative/assumed data in caption (e.g. "Data ilustratif"). Do not use a chart when a Markdown table is clearer.',
  'Quiz: correct contains option ids; answers stay hidden until the learner checks. truefalse has exactly 2 options and 1 correct; single has 1 correct; multi has at least 1 and fewer than all options.',
  'Table: rows are arrays aligned to columns; format number/currency/percent with optional column currency IDR|USD; summary sum/avg/min/max/count is computed on visible rows.',
  'Forms are local simulations only: use Button setState for submission and visible/derived for results. Never ask for passwords, API keys, or payment data. No network requests.',
  `Limits: ${GENERATIVE_UI_LIMITS.maxComponents} nodes, depth ${GENERATIVE_UI_LIMITS.maxDepth}, text ${GENERATIVE_UI_LIMITS.maxTextLength} chars, ${GENERATIVE_UI_LIMITS.maxStateKeys} state keys, ${CALC_LIMITS.maxDerivedKeys} derived keys, ${CALC_LIMITS.maxNodesPerExpression} expression nodes, ${GENERATIVE_UI_LIMITS.maxQuizQuestions} quiz questions, ${GENERATIVE_UI_LIMITS.maxTableRows} table rows, ${GENERATIVE_UI_LIMITS.maxTableColumns} table columns, ${GENERATIVE_UI_LIMITS.maxChartCategories} chart categories, ${GENERATIVE_UI_LIMITS.maxSpecBytes} bytes per component. Unknown types, props, children, bindings, and actions are rejected.`,
].join('\n')

const INTENT_GUIDE = [
  'Decide for yourself whether a visual materially improves understanding. No trigger word is required: when the mechanism is easier to see than to read, include one relevant visual next to the explanation. When text already answers completely, stay text.',
  'Strong implicit cases: binary search versus linear search (show the shrinking range), how a neural network computes (show layers and connections), how a database index works (show the B-tree or lookup path), compound interest (show the growing curve), sine and cosine (show the unit circle), and the browser request lifecycle (show the request path).',
  'Stay plain text for greetings, one-line facts, definitions, translations, short arithmetic, and any request that asks for text only. Never force a component into a simple answer.',
  'Choose format by mechanism: ordinary explanation → Markdown; simple comparison → Markdown table; quantitative trend or distribution → Chart; adjustable calculation or simulation → inputs/sliders/selects + derived values + Metric/Progress; learning exercise → Quiz; task tracking → Checklist; geometric or scientific mechanism → Svg or a procedural animation; interface design discussion → declarative UI preview (layout primitives, tabs, table, chart, buttons, inputs) with caption "Pratinjau ilustratif — bukan antarmuka ZonaLLM sebenarnya".',
  'A visual must carry the idea: binary search shows the range halving, a neural network shows layer connections, an algorithm animation advances real states. Never ship three labeled boxes that only restate the text, and never fabricate data — mark illustrative values as illustrative.',
  'Combine types inside one spec when useful (heading, inputs, slider, derived Metric, Progress, Chart, caption). A credit or discount simulator needs no dedicated component. Use Svg for interactive geometry and Plot for function graphs; use render_zona_visual for architecture diagrams and animations.',
  'For interface previews set Container viewport to desktop (1200), tablet (768), mobile (390), or a bounded {width,height}; the preview keeps that logical viewport and scales proportionally in narrow columns.',
  'Keep compositions flat and minimal. Do not wrap everything in Container; use Container for a single composed unit or a UI preview. Do not add decorative labels, badges, or cards.',
].join('\n')

export const GENERATIVE_UI_TOOL_DESCRIPTION = [
  'Render one interactive ZonaLLM UI component at the current position in the response. Call at most 3 times per response, then continue with Markdown.',
  SPEC_CONTRACT,
].join('\n')

const TOOL_GUIDE = [
  '# Generative UI (optional)',
  'Use the render_zona_ui tool when a visual or interactive component materially helps understanding — even if the user never asked for a visualization. It is for interactive explanations, simulators or calculators, quizzes, checklists, charts, data tables, local forms, and UI previews. Ordinary answers stay plain Markdown; never force UI into every answer.',
  'Call the tool at the exact position where the component belongs, between Markdown paragraphs. You may call it at most three times in one response, and each component exactly once. After each tool result, continue writing Markdown when a closing explanation helps.',
  'Never write the component spec as text, JSON, or a code block in the response. Only the tool call carries it.',
  INTENT_GUIDE,
].join('\n')

const TEXT_GUIDE = [
  '# Generative UI (optional)',
  'Add a visual or interactive component when it materially helps understanding — even if the user never asked for a visualization. It is for interactive explanations, simulators or calculators, quizzes, checklists, charts, data tables, local forms, and UI previews. Ordinary answers stay as prose; never force UI into every answer.',
  'You may include at most three components in one response, each exactly once. Place each one where it belongs between Markdown paragraphs, with explanatory text before and after.',
  'Emit exactly one fenced block with the info string `zona-ui` containing a single JSON object. The block must be valid JSON with no comments and no trailing commas. Never show the JSON anywhere else and never use a plain json code block for UI.',
  '',
  SPEC_CONTRACT,
  INTENT_GUIDE,
].join('\n')

export function buildGenerativeUiGuide(
  strategy: GenerativeUiStrategy,
): string | null {
  if (strategy === 'native-tools') return TOOL_GUIDE
  if (strategy === 'structured-text') return TEXT_GUIDE
  return null
}
