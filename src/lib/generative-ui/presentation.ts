import type {
  GenerativeUiNode,
  GenerativeUiPreviewViewport,
  GenerativeUiSpec,
} from './schema'
import type { SvgNode } from './svg'
import type { VisualizationSpec } from './visual-schema'

export type PresentationMode = 'inline' | 'compact' | 'expanded'

export type PreviewViewportPreset = 'desktop' | 'tablet' | 'mobile'

export type ResolvedPreviewViewport = {
  kind: PreviewViewportPreset | 'custom'
  width: number
  height?: number
}

export const PREVIEW_VIEWPORT_DIMENSIONS: Record<
  PreviewViewportPreset,
  { width: number; height?: number }
> = {
  desktop: { width: 1200 },
  tablet: { width: 768 },
  mobile: { width: 390 },
}

export const PREVIEW_VIEWPORT_LIMITS = {
  minWidth: 240,
  maxWidth: 1920,
  minHeight: 200,
  maxHeight: 4000,
  interactiveScale: 0.55,
} as const

export function resolvePreviewViewport(
  viewport: GenerativeUiPreviewViewport,
): ResolvedPreviewViewport {
  if (typeof viewport === 'string') {
    const preset = PREVIEW_VIEWPORT_DIMENSIONS[viewport]
    return { kind: viewport, width: preset.width, height: preset.height }
  }
  return { kind: 'custom', width: viewport.width, height: viewport.height }
}

export type PresentationPolicy = {
  mode: 'inline' | 'compact'
  threshold: number
  canExpand: boolean
  zoomable: boolean
  viewportSelectable: boolean
  title: string
  complexity: number
}

type UiAnalysis = {
  types: Set<string>
  count: number
  inputs: number
  hasViewport: boolean
  viewportWidth: number
  derivedCount: number
}

function analyzeUiSpec(spec: GenerativeUiSpec): UiAnalysis {
  const analysis: UiAnalysis = {
    types: new Set(),
    count: 0,
    inputs: 0,
    hasViewport: false,
    viewportWidth: 0,
    derivedCount: Object.keys(spec.derived ?? {}).length,
  }
  const visit = (node: GenerativeUiNode): void => {
    analysis.count += 1
    analysis.types.add(node.type)
    if (
      node.type === 'NumericInput' ||
      node.type === 'Slider' ||
      node.type === 'Select' ||
      node.type === 'RadioGroup' ||
      node.type === 'SegmentedControl' ||
      node.type === 'Input' ||
      node.type === 'Textarea'
    ) {
      analysis.inputs += 1
    }
    if (node.type === 'Container' && node.props?.viewport) {
      analysis.hasViewport = true
      analysis.viewportWidth = resolvePreviewViewport(node.props.viewport).width
    }
    for (const child of node.children ?? []) visit(child)
  }
  visit(spec.root)
  return analysis
}

function countSvgElements(nodes: readonly SvgNode[]): number {
  let count = 0
  const visit = (items: readonly SvgNode[]): void => {
    for (const item of items) {
      count += 1
      if (item.children) visit(item.children)
    }
  }
  visit(nodes)
  return count
}

function uiPolicy(spec: GenerativeUiSpec, width: number): PresentationPolicy {
  const analysis = analyzeUiSpec(spec)
  const { types } = analysis
  const hasChart = types.has('Chart')
  const hasTable = types.has('Table')
  const hasQuiz = types.has('Quiz')
  const hasSvg = types.has('Svg')
  const hasPlot = types.has('Plot')
  const threshold = analysis.hasViewport
    ? 720
    : hasChart
      ? 480
      : hasTable || hasQuiz
        ? 520
        : hasSvg || hasPlot
          ? 560
          : analysis.inputs >= 2
            ? 560
            : 520
  const compact = width > 0 && width < threshold
  const canExpand =
    analysis.hasViewport ||
    hasQuiz ||
    hasChart ||
    hasTable ||
    hasSvg ||
    hasPlot ||
    analysis.count > 20 ||
    analysis.inputs >= 2 ||
    analysis.derivedCount > 0
  return {
    mode: compact ? 'compact' : 'inline',
    threshold,
    canExpand,
    zoomable: hasSvg,
    viewportSelectable: analysis.hasViewport,
    title: spec.id,
    complexity: analysis.count,
  }
}

function visualPolicy(
  spec: VisualizationSpec,
  width: number,
): PresentationPolicy {
  if (spec.kind === 'diagram') {
    const complexity = spec.diagram.nodes.length + spec.diagram.edges.length
    return {
      mode: width > 0 && width < 640 ? 'compact' : 'inline',
      threshold: 640,
      canExpand: true,
      zoomable: true,
      viewportSelectable: false,
      title: spec.title ?? spec.id,
      complexity,
    }
  }
  if (spec.kind === 'animation') {
    const complexity =
      countSvgElements(spec.animation.svg.elements) +
      spec.animation.steps.length
    return {
      mode: width > 0 && width < 560 ? 'compact' : 'inline',
      threshold: 560,
      canExpand: true,
      zoomable: false,
      viewportSelectable: false,
      title: spec.title ?? spec.id,
      complexity,
    }
  }
  const complexity = countSvgElements(spec.svg.elements)
  const threshold = complexity > 40 ? 560 : 420
  const compact = width > 0 && width < threshold
  return {
    mode: compact ? 'compact' : 'inline',
    threshold,
    canExpand: complexity > 12 || compact,
    zoomable: true,
    viewportSelectable: false,
    title: spec.title ?? spec.id,
    complexity,
  }
}

export function getPresentationPolicy(args: {
  kind: 'ui'
  spec: GenerativeUiSpec
  width: number
}): PresentationPolicy
export function getPresentationPolicy(args: {
  kind: 'visual'
  spec: VisualizationSpec
  width: number
}): PresentationPolicy
export function getPresentationPolicy({
  kind,
  spec,
  width,
}: {
  kind: 'ui' | 'visual'
  spec: GenerativeUiSpec | VisualizationSpec
  width: number
}): PresentationPolicy {
  if (kind === 'ui' && 'root' in spec) return uiPolicy(spec, width)
  if (kind === 'visual' && 'kind' in spec) return visualPolicy(spec, width)
  return {
    mode: 'inline',
    threshold: 520,
    canExpand: false,
    zoomable: false,
    viewportSelectable: false,
    title: 'visualization',
    complexity: 0,
  }
}
