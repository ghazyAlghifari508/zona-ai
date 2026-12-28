import type { GenerativeUiStrategy } from './capability'
import { SVG_LIMITS } from './svg'
import { VISUALIZATION_LIMITS } from './visual-schema'

const SVG_CONTRACT = [
  'SVG kind: {"version":1,"id":"kebab-id","kind":"svg","title":"...","svg":{"viewBox":[width,height],"elements":[...]}}. viewBox is [width,height] or [minX,minY,width,height]; both dimensions must be positive (never [0,height]).',
  'Every SVG element is {"type":"rect","id?":"...","props":{"x":10,"y":10,"width":80,"height":40,"fill":"#0075de"},"children"?:[...]}. All attributes (x, y, width, height, fill, stroke, content, ...) MUST be inside props, never beside type/id. Group children use "children", never "elements".',
  'SVG elements: g, rect, circle, ellipse, line, polyline, polygon, path, text, tspan, defs, clipPath, marker, linearGradient, radialGradient, stop. No svg element wrapper; the root is the spec viewBox.',
  'SVG props: id, x, y, width, height, cx, cy, r, rx, ry, x1, y1, x2, y2, dx, dy, points, d, content, fill, stroke, strokeWidth, opacity, fillOpacity, strokeOpacity, strokeLinecap, strokeLinejoin, fillRule, textAnchor, dominantBaseline, fontSize, fontWeight, transform {translate,rotate,scale}, rotation, rotateOrigin, clipPath, markerStart, markerEnd, markerWidth, markerHeight, refX, refY, orient, gradientUnits, offset, stopColor, stopOpacity. Use hex colors or currentColor. No style, class, href, script, image, foreignObject, filters, or animation elements.',
  'The transform object accepts only translate, rotate, and scale. rotation and rotateOrigin are separate top-level props; never put rotateOrigin inside transform. For a rotated label use rotation: -90 with rotateOrigin: [x, y], or a string like "rotate(-90 x y)".',
  'Internal refs use url(#id) or #id and must point to an id in the same spec. Marker/clipPath ids are namespaced automatically.',
].join('\n')

const DIAGRAM_CONTRACT = [
  'Diagram kind: {"version":1,"id":"kebab-id","kind":"diagram","title":"...","diagram":{"type":"flow|sequence|er","direction":"TB|LR","nodes":[{"id","label","detail?","shape?","tone?","fields?"}],"edges":[{"from","to","label?","lineStyle?":"solid|dashed","arrow?":"end|both|none","variant?":"sync|async|return"}],"caption?"}}.',
  'Use flow for architecture/workflows/state machines/decision trees, sequence for request lifecycles, er for database entities. Sequence diagrams MUST include variant: sync|async|return on every edge. Node shapes: box, diamond, pill, circle, cylinder, entity. Tones: neutral, blue, coral, marigold, success, warning, danger. Do not write Mermaid syntax.',
].join('\n')

const ANIMATION_CONTRACT = [
  'Animation kind: {"version":1,"id":"kebab-id","kind":"animation","title":"...","animation":{"svg":{...same SVG document...},"steps":[{"id","label?","active":["elementId"],"overrides":{"elementId":{"opacity","fill","stroke","strokeWidth","x","y","scale"}}}],"durationMs":200-8000,"autoPlay":false,"caption?"}}.',
  'Animate a meaningful sequence (binary search, sorting, traversal, state transition). Element ids must exist in the SVG. Keep steps few and labels short. No scripts, no decorative motion.',
].join('\n')

const CONTRACT = [
  'The spec argument is always the full envelope with version, id, kind, title?, and the matching svg/diagram/animation payload. Never pass a bare payload or raw SVG markup. Unknown envelope keys (such as reason) reject the entire spec.',
  SVG_CONTRACT,
  DIAGRAM_CONTRACT,
  ANIMATION_CONTRACT,
  'For interactive SVG (sliders/inputs changing geometry), use the Svg component in the Generative UI spec instead; this tool is for standalone visualizations.',
  `Limits: ${VISUALIZATION_LIMITS.maxSpecBytes} bytes, ${SVG_LIMITS.maxElements} SVG elements, depth ${SVG_LIMITS.maxDepth}, ${SVG_LIMITS.maxPathLength} path chars, ${VISUALIZATION_LIMITS.maxDiagramNodes} diagram nodes, ${VISUALIZATION_LIMITS.maxDiagramEdges} edges, ${VISUALIZATION_LIMITS.maxAnimationSteps} animation steps.`,
].join('\n')

export const VISUALIZATION_TOOL_DESCRIPTION = [
  'Render one advanced visualization at the current position: a declarative SVG illustration, a structured technical diagram, or a bounded step animation. Call at most twice per response.',
  CONTRACT,
].join('\n')

const GUIDE = [
  '# Advanced visualizations (optional)',
  'Use render_zona_visual when the subject needs more than Markdown, a G3 component, or a standard chart — architecture, sequence/ER diagrams, geometry, scientific illustrations, algorithm animations, or a custom illustration — even if the user never asked for a visualization. Never force a visualization into an ordinary answer.',
  'The composition must show the mechanism, not decorate it: a binary search animation should shrink the search range step by step, a neural network diagram should connect layers, a geometry SVG should bind real dimensions. Avoid generic labeled boxes and fabricated data; mark illustrative values in the caption.',
  'Choose the simplest mechanism: explanation → Markdown; comparison → Markdown table; adjustable calculation → G3 controls; quantitative data → Chart; technical architecture/sequence/ER → diagram; custom geometric/scientific illustration → SVG; algorithm/lifecycle progression → animation; interface concept → G3 declarative preview.',
  'SVG layout: keep 20-32px margin inside the viewBox, never overlap labels or draw text over shape edges, and put captions in their own band above or below the drawing.',
  'Place each visualization exactly where it belongs between Markdown paragraphs. Do not repeat a component or spec id. Never emit raw SVG, Mermaid, HTML, or JSON in the response.',
].join('\n')

const TEXT_GUIDE = [
  '# Advanced visualizations (optional)',
  'Use advanced visualizations only when the subject needs more than Markdown, a G3 component, or a standard chart. Emit exactly one fenced block with the info string `zona-visual` containing the full JSON envelope. Never show raw SVG, Mermaid, HTML, or JSON in the response.',
  CONTRACT,
].join('\n')

export function buildVisualizationGuide(
  strategy: GenerativeUiStrategy,
): string | null {
  if (strategy === 'native-tools') return GUIDE
  if (strategy === 'structured-text') return TEXT_GUIDE
  return null
}
