import { Component, type ReactNode, useMemo, useRef, useState } from 'react'
import type {
  GenerativeUiAction,
  GenerativeUiNode,
  GenerativeUiNodeOf,
  GenerativeUiSpec,
} from '@/lib/generative-ui/schema'
import {
  acceptGenerativeUiUpdate,
  applyGenerativeUiAction,
  createGenerativeUiState,
  evaluateGenerativeUiDerived,
  isGenerativeUiNodeVisible,
} from '@/lib/generative-ui/state'
import { svgNamespace } from '@/lib/generative-ui/svg'
import { ExpandableVisualization } from './ExpandableVisualization'
import {
  GENERATIVE_UI_REGISTRY,
  type GenerativeUiRenderContext,
} from './registry'

class GenerativeUiErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (this.state.failed) {
      return (
        <p role="note" className="text-[13px] leading-relaxed text-stone">
          Komponen tidak dapat ditampilkan.
        </p>
      )
    }
    return this.props.children
  }
}

function renderChildren(
  node: GenerativeUiNode,
  ctx: GenerativeUiRenderContext,
): ReactNode {
  return node.children?.map((child) => (
    <GenerativeUiNodeView key={child.id} node={child} ctx={ctx} />
  ))
}

function visibleTabs(
  node: GenerativeUiNodeOf<'Tabs'>,
  ctx: GenerativeUiRenderContext,
): GenerativeUiNodeOf<'Tab'>[] {
  return (node.children ?? []).filter(
    (child): child is GenerativeUiNodeOf<'Tab'> =>
      child.type === 'Tab' &&
      isGenerativeUiNodeVisible(child.visible, ctx.state),
  )
}

function GenerativeUiNodeView({
  node,
  ctx,
}: {
  node: GenerativeUiNode
  ctx: GenerativeUiRenderContext
}) {
  if (!isGenerativeUiNodeVisible(node.visible, ctx.state)) return null
  const children = renderChildren(node, ctx)
  switch (node.type) {
    case 'Stack':
      return (
        <GENERATIVE_UI_REGISTRY.Stack node={node} ctx={ctx}>
          {children}
        </GENERATIVE_UI_REGISTRY.Stack>
      )
    case 'Row':
      return (
        <GENERATIVE_UI_REGISTRY.Row node={node} ctx={ctx}>
          {children}
        </GENERATIVE_UI_REGISTRY.Row>
      )
    case 'Grid':
      return (
        <GENERATIVE_UI_REGISTRY.Grid node={node} ctx={ctx}>
          {children}
        </GENERATIVE_UI_REGISTRY.Grid>
      )
    case 'Container':
      return (
        <GENERATIVE_UI_REGISTRY.Container node={node} ctx={ctx}>
          {children}
        </GENERATIVE_UI_REGISTRY.Container>
      )
    case 'Divider':
      return <GENERATIVE_UI_REGISTRY.Divider node={node} ctx={ctx} />
    case 'Spacer':
      return <GENERATIVE_UI_REGISTRY.Spacer node={node} ctx={ctx} />
    case 'Text':
      return <GENERATIVE_UI_REGISTRY.Text node={node} ctx={ctx} />
    case 'Heading':
      return <GENERATIVE_UI_REGISTRY.Heading node={node} ctx={ctx} />
    case 'Caption':
      return <GENERATIVE_UI_REGISTRY.Caption node={node} ctx={ctx} />
    case 'Label':
      return <GENERATIVE_UI_REGISTRY.Label node={node} ctx={ctx} />
    case 'Metric':
      return <GENERATIVE_UI_REGISTRY.Metric node={node} ctx={ctx} />
    case 'Progress':
      return <GENERATIVE_UI_REGISTRY.Progress node={node} ctx={ctx} />
    case 'Status':
      return <GENERATIVE_UI_REGISTRY.Status node={node} ctx={ctx} />
    case 'Button':
      return <GENERATIVE_UI_REGISTRY.Button node={node} ctx={ctx} />
    case 'Checkbox':
      return <GENERATIVE_UI_REGISTRY.Checkbox node={node} ctx={ctx} />
    case 'Toggle':
      return <GENERATIVE_UI_REGISTRY.Toggle node={node} ctx={ctx} />
    case 'Input':
      return <GENERATIVE_UI_REGISTRY.Input node={node} ctx={ctx} />
    case 'NumericInput':
      return <GENERATIVE_UI_REGISTRY.NumericInput node={node} ctx={ctx} />
    case 'Textarea':
      return <GENERATIVE_UI_REGISTRY.Textarea node={node} ctx={ctx} />
    case 'Select':
      return <GENERATIVE_UI_REGISTRY.Select node={node} ctx={ctx} />
    case 'RadioGroup':
      return <GENERATIVE_UI_REGISTRY.RadioGroup node={node} ctx={ctx} />
    case 'Slider':
      return <GENERATIVE_UI_REGISTRY.Slider node={node} ctx={ctx} />
    case 'SegmentedControl':
      return <GENERATIVE_UI_REGISTRY.SegmentedControl node={node} ctx={ctx} />
    case 'Tabs': {
      const tabs = visibleTabs(node, ctx)
      const active = String(ctx.state[node.props.bind] ?? '')
      const activeTab =
        tabs.find((tab) => tab.props.value === active) ?? tabs[0]
      return (
        <GENERATIVE_UI_REGISTRY.Tabs node={node} ctx={ctx}>
          {activeTab ? renderChildren(activeTab, ctx) : null}
        </GENERATIVE_UI_REGISTRY.Tabs>
      )
    }
    case 'Svg':
      return <GENERATIVE_UI_REGISTRY.Svg node={node} ctx={ctx} />
    case 'Plot':
      return <GENERATIVE_UI_REGISTRY.Plot node={node} ctx={ctx} />
    case 'Tab':
      return (
        <GENERATIVE_UI_REGISTRY.Tab node={node} ctx={ctx}>
          {children}
        </GENERATIVE_UI_REGISTRY.Tab>
      )
    case 'Checklist':
      return <GENERATIVE_UI_REGISTRY.Checklist node={node} ctx={ctx} />
    case 'Quiz':
      return <GENERATIVE_UI_REGISTRY.Quiz node={node} ctx={ctx} />
    case 'Chart':
      return <GENERATIVE_UI_REGISTRY.Chart node={node} ctx={ctx} />
    case 'Table':
      return <GENERATIVE_UI_REGISTRY.Table node={node} ctx={ctx} />
  }
}

export function GenerativeUiPart({
  spec,
  namespace,
  modelLabel,
}: {
  spec: GenerativeUiSpec
  namespace?: string
  modelLabel?: string
}) {
  const [state, setState] = useState(() => createGenerativeUiState(spec))
  const recentUpdates = useRef<number[]>([])
  const derived = useMemo(
    () => evaluateGenerativeUiDerived(spec, state),
    [spec, state],
  )

  const dispatch = (action: GenerativeUiAction) => {
    if (action.type === 'copyText') return
    if (!acceptGenerativeUiUpdate(recentUpdates.current, Date.now())) return
    setState((current) => {
      const outcome = applyGenerativeUiAction(spec, current, action)
      return outcome.changed ? outcome.state : current
    })
  }

  const ctx: GenerativeUiRenderContext = {
    state,
    derived,
    namespace: svgNamespace(namespace ?? spec.id),
    dispatch,
  }

  return (
    <GenerativeUiErrorBoundary>
      <ExpandableVisualization kind="ui" spec={spec} modelLabel={modelLabel}>
        <div className="@container min-w-0" data-generative-ui-id={spec.id}>
          <GenerativeUiNodeView node={spec.root} ctx={ctx} />
        </div>
      </ExpandableVisualization>
    </GenerativeUiErrorBoundary>
  )
}
