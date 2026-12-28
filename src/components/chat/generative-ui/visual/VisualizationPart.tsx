import { Component, type ReactNode } from 'react'
import { svgNamespace } from '@/lib/generative-ui/svg'
import type { VisualizationSpec } from '@/lib/generative-ui/visual-schema'
import { ExpandableVisualization } from '../ExpandableVisualization'
import { usePresentation } from '../presentation-context'
import { SvgCanvas } from '../SvgCanvas'
import { AnimationView } from './AnimationView'
import { DiagramView } from './DiagramView'

class VisualizationErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'visualization.render_failed',
        stage: 'renderer',
        category: 'rendering_failure',
      }),
    )
  }

  render() {
    if (this.state.failed) {
      return (
        <p role="note" className="text-[13px] leading-relaxed text-stone">
          Visualisasi tidak dapat ditampilkan.
        </p>
      )
    }
    return this.props.children
  }
}

function VisualizationBody({
  spec,
  namespace,
}: {
  spec: VisualizationSpec
  namespace: string
}) {
  // The expanded viewer's header already shows the title.
  const { expanded } = usePresentation()
  if (spec.kind === 'svg') {
    return (
      <figure className="m-0 flex min-w-0 flex-col gap-2">
        {spec.title && !expanded ? (
          <figcaption className="text-[13px] font-medium leading-snug text-ink">
            {spec.title}
          </figcaption>
        ) : null}
        <SvgCanvas doc={spec.svg} namespace={namespace} />
        {spec.description ? (
          <p className="text-[12px] leading-snug text-stone">
            {spec.description}
          </p>
        ) : null}
      </figure>
    )
  }
  if (spec.kind === 'diagram') {
    return (
      <DiagramView
        diagram={spec.diagram}
        namespace={namespace}
        title={spec.title}
      />
    )
  }
  return (
    <AnimationView
      animation={spec.animation}
      namespace={namespace}
      title={spec.title}
    />
  )
}

export function VisualizationPart({
  spec,
  storageKey,
  modelLabel,
}: {
  spec: VisualizationSpec
  storageKey: string
  modelLabel?: string
}) {
  const namespace = svgNamespace(`${storageKey}-${spec.id}`)
  return (
    <VisualizationErrorBoundary>
      <ExpandableVisualization
        kind="visual"
        spec={spec}
        modelLabel={modelLabel}
      >
        <div className="min-w-0" data-visualization-id={spec.id}>
          <VisualizationBody spec={spec} namespace={namespace} />
        </div>
      </ExpandableVisualization>
    </VisualizationErrorBoundary>
  )
}
