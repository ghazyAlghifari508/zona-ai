import type { DiagramEdge, DiagramNode, DiagramProps } from './visual-schema'

export type DiagramTone = NonNullable<DiagramNode['tone']>

export const DIAGRAM_TONE: Record<
  DiagramTone,
  { fill: string; stroke: string; text: string }
> = {
  neutral: {
    fill: 'var(--pure-white)',
    stroke: 'var(--hairline-strong)',
    text: 'var(--ink)',
  },
  blue: {
    fill: 'var(--sky-tint)',
    stroke: 'var(--notion-blue)',
    text: 'var(--ink)',
  },
  coral: {
    fill: 'var(--danger-soft)',
    stroke: 'var(--coral)',
    text: 'var(--ink)',
  },
  marigold: {
    fill: 'var(--warning-soft)',
    stroke: 'var(--marigold)',
    text: 'var(--ink)',
  },
  success: {
    fill: 'var(--success-soft)',
    stroke: 'var(--success)',
    text: 'var(--ink)',
  },
  warning: {
    fill: 'var(--warning-soft)',
    stroke: 'var(--warning-strong)',
    text: 'var(--ink)',
  },
  danger: {
    fill: 'var(--danger-soft)',
    stroke: 'var(--coral)',
    text: 'var(--ink)',
  },
}

export type PositionedDiagramNode = {
  node: DiagramNode
  x: number
  y: number
  width: number
  height: number
}

export type RoutedDiagramEdge = {
  edge: DiagramEdge
  path: string
  labelX: number
  labelY: number
  dashed: boolean
  arrowStart: boolean
  arrowEnd: boolean
}

export type DiagramLayout = {
  kind: DiagramProps['type']
  width: number
  height: number
  nodes: PositionedDiagramNode[]
  edges: RoutedDiagramEdge[]
}

const PAD = 28
const GAP_X = 56
const GAP_Y = 48
const NODE_HEIGHT = 56
const NODE_WIDTH = 160

export function wrapDiagramLabel(label: string, maxChars: number): string[] {
  const words = label.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    if (current.length === 0) {
      current = word.slice(0, maxChars)
      continue
    }
    if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`
    } else {
      lines.push(current)
      current = word.slice(0, maxChars)
    }
  }
  if (current.length > 0) lines.push(current)
  return lines.length > 0 ? lines.slice(0, 3) : ['']
}

function nodeSize(node: DiagramNode): { width: number; height: number } {
  if (node.shape === 'diamond') return { width: 148, height: 84 }
  if (node.shape === 'circle') return { width: 84, height: 84 }
  if (node.shape === 'pill') return { width: NODE_WIDTH, height: 44 }
  if (node.shape === 'entity' || node.fields !== undefined) {
    return {
      width: 210,
      height: 34 + Math.max(node.fields?.length ?? 0, 1) * 20 + 12,
    }
  }
  if (node.shape === 'cylinder') return { width: NODE_WIDTH, height: 66 }
  return { width: NODE_WIDTH, height: NODE_HEIGHT }
}

export function computeFlowLayers(
  nodes: readonly DiagramNode[],
  edges: readonly DiagramEdge[],
): Map<string, number> {
  const layers = new Map<string, number>()
  for (const node of nodes) layers.set(node.id, 0)
  const validEdges = edges.filter(
    (edge) =>
      layers.has(edge.from) && layers.has(edge.to) && edge.from !== edge.to,
  )
  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false
    for (const edge of validEdges) {
      const fromLayer = layers.get(edge.from) ?? 0
      const toLayer = layers.get(edge.to) ?? 0
      if (toLayer < fromLayer + 1 && fromLayer + 1 < nodes.length) {
        layers.set(edge.to, fromLayer + 1)
        changed = true
      }
    }
    if (!changed) break
  }
  return layers
}

function cubicEdge(
  from: PositionedDiagramNode,
  to: PositionedDiagramNode,
  horizontal: boolean,
): { path: string; labelX: number; labelY: number } {
  const fromX = from.x + from.width / 2
  const fromY = from.y + from.height / 2
  const toX = to.x + to.width / 2
  const toY = to.y + to.height / 2
  if (from.node.id === to.node.id) {
    const loopX = fromX + from.width / 2 + 12
    const loopY = from.y - 18
    return {
      path: `M ${fromX} ${from.y} C ${loopX} ${loopY} ${loopX} ${loopY} ${fromX + from.width / 4} ${from.y}`,
      labelX: loopX,
      labelY: loopY - 4,
    }
  }
  if (horizontal) {
    const startX = fromX + from.width / 2
    const endX = toX - to.width / 2
    const midX = (startX + endX) / 2
    return {
      path: `M ${startX} ${fromY} C ${midX} ${fromY} ${midX} ${toY} ${endX} ${toY}`,
      labelX: midX,
      labelY: (fromY + toY) / 2 - 6,
    }
  }
  const startY = fromY + from.height / 2
  const endY = toY - to.height / 2
  const midY = (startY + endY) / 2
  return {
    path: `M ${fromX} ${startY} C ${fromX} ${midY} ${toX} ${midY} ${toX} ${endY}`,
    labelX: (fromX + toX) / 2,
    labelY: midY - 6,
  }
}

function layoutFlow(diagram: DiagramProps): DiagramLayout {
  const horizontal = (diagram.direction ?? 'LR') === 'LR'
  const layers = computeFlowLayers(diagram.nodes, diagram.edges)
  const groups = new Map<number, DiagramNode[]>()
  for (const node of diagram.nodes) {
    const layer = layers.get(node.id) ?? 0
    const group = groups.get(layer) ?? []
    group.push(node)
    groups.set(layer, group)
  }
  const layerKeys = [...groups.keys()].sort((a, b) => a - b)
  const maxWidth = Math.max(
    ...diagram.nodes.map((node) => nodeSize(node).width),
  )
  const maxHeight = Math.max(
    ...diagram.nodes.map((node) => nodeSize(node).height),
  )
  const positioned: PositionedDiagramNode[] = []
  let maxX = 0
  let maxY = 0
  for (const layer of layerKeys) {
    const group = groups.get(layer) ?? []
    group.forEach((node, index) => {
      const size = nodeSize(node)
      const x = horizontal
        ? PAD + layer * (maxWidth + GAP_X)
        : PAD + index * (maxWidth + GAP_X)
      const y = horizontal
        ? PAD + index * (maxHeight + GAP_Y)
        : PAD + layer * (maxHeight + GAP_Y)
      positioned.push({
        node,
        x,
        y,
        width: size.width,
        height: size.height,
      })
      maxX = Math.max(maxX, x + size.width)
      maxY = Math.max(maxY, y + size.height)
    })
  }
  const byId = new Map(positioned.map((entry) => [entry.node.id, entry]))
  const edges: RoutedDiagramEdge[] = []
  for (const edge of diagram.edges) {
    const from = byId.get(edge.from)
    const to = byId.get(edge.to)
    if (!from || !to) continue
    const routed = cubicEdge(from, to, horizontal)
    edges.push({
      edge,
      path: routed.path,
      labelX: routed.labelX,
      labelY: routed.labelY,
      dashed: edge.lineStyle === 'dashed',
      arrowStart: edge.arrow === 'both',
      arrowEnd: edge.arrow !== 'none',
    })
  }
  return {
    kind: 'flow',
    width: Math.ceil(maxX + PAD),
    height: Math.ceil(maxY + PAD),
    nodes: positioned,
    edges,
  }
}

function layoutSequence(diagram: DiagramProps): DiagramLayout {
  const participants = diagram.nodes
  const spacing = 180
  const headerWidth = 144
  const top = PAD + 8
  const headerHeight = 44
  const messageStart = top + headerHeight + 46
  const messageGap = 52
  const width = Math.max(PAD * 2 + participants.length * spacing, 360)
  const nodes: PositionedDiagramNode[] = participants.map((node, index) => ({
    node,
    x: PAD + index * spacing + (spacing - headerWidth) / 2,
    y: top,
    width: headerWidth,
    height: headerHeight,
  }))
  const byId = new Map(nodes.map((entry) => [entry.node.id, entry]))
  const edges: RoutedDiagramEdge[] = diagram.edges.map((edge, index) => {
    const from = byId.get(edge.from)
    const to = byId.get(edge.to)
    const y = messageStart + index * messageGap
    const fromX = from ? from.x + from.width / 2 : PAD
    const toX = to ? to.x + to.width / 2 : PAD
    const variant = edge.variant ?? 'sync'
    let path: string
    if (edge.from === edge.to) {
      path = `M ${fromX} ${y} C ${fromX + 46} ${y} ${fromX + 46} ${y + 22} ${fromX} ${y + 22}`
    } else {
      path = `M ${fromX} ${y} L ${toX} ${y}`
    }
    return {
      edge,
      path,
      labelX: (fromX + toX) / 2,
      labelY: y - 8,
      dashed: variant === 'return' || variant === 'async',
      arrowStart: false,
      arrowEnd: true,
    }
  })
  const height =
    messageStart + Math.max(diagram.edges.length, 1) * messageGap + 28
  return { kind: 'sequence', width, height, nodes, edges }
}

function layoutEr(diagram: DiagramProps): DiagramLayout {
  const columns = Math.min(3, diagram.nodes.length)
  const cellWidth = 240
  const rowGap = 36
  const columnGap = 48
  const positioned: PositionedDiagramNode[] = []
  let rowY = PAD
  for (let rowStart = 0; rowStart < diagram.nodes.length; rowStart += columns) {
    const rowNodes = diagram.nodes.slice(rowStart, rowStart + columns)
    let rowHeight = 0
    rowNodes.forEach((node, index) => {
      const size = nodeSize(node)
      positioned.push({
        node,
        x: PAD + index * (cellWidth + columnGap),
        y: rowY,
        width: Math.max(size.width, 200),
        height: size.height,
      })
      rowHeight = Math.max(rowHeight, size.height)
    })
    rowY += rowHeight + rowGap
  }
  const byId = new Map(positioned.map((entry) => [entry.node.id, entry]))
  const edges: RoutedDiagramEdge[] = []
  for (const edge of diagram.edges) {
    const from = byId.get(edge.from)
    const to = byId.get(edge.to)
    if (!from || !to) continue
    const x1 = from.x + from.width
    const y1 = from.y + from.height / 2
    const x2 = to.x
    const y2 = to.y + to.height / 2
    edges.push({
      edge,
      path: `M ${x1} ${y1} L ${x2} ${y2}`,
      labelX: (x1 + x2) / 2,
      labelY: (y1 + y2) / 2 - 6,
      dashed: edge.lineStyle === 'dashed',
      arrowStart: false,
      arrowEnd: false,
    })
  }
  const width = Math.ceil(
    PAD * 2 + columns * cellWidth + Math.max(columns - 1, 0) * columnGap,
  )
  const height = Math.ceil(rowY - rowGap + PAD)
  return { kind: 'er', width, height, nodes: positioned, edges }
}

export function layoutDiagram(diagram: DiagramProps): DiagramLayout {
  if (diagram.type === 'sequence') return layoutSequence(diagram)
  if (diagram.type === 'er') return layoutEr(diagram)
  return layoutFlow(diagram)
}
