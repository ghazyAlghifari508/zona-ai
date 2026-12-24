import { Component, type ReactNode, useRef, useState } from 'react'
import type {
  GenerativeUiAction,
  GenerativeUiNode,
  GenerativeUiSpec,
} from '@/lib/generative-ui/schema'
import {
  acceptGenerativeUiUpdate,
  applyGenerativeUiAction,
  createGenerativeUiState,
  isGenerativeUiNodeVisible,
} from '@/lib/generative-ui/state'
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

function GenerativeUiNodeView({
  node,
  ctx,
}: {
  node: GenerativeUiNode
  ctx: GenerativeUiRenderContext
}) {
  if (!isGenerativeUiNodeVisible(node.visible, ctx.state)) return null
  const children = node.children?.map((child) => (
    <GenerativeUiNodeView key={child.id} node={child} ctx={ctx} />
  ))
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
    case 'Button':
      return <GENERATIVE_UI_REGISTRY.Button node={node} ctx={ctx} />
    case 'Checkbox':
      return <GENERATIVE_UI_REGISTRY.Checkbox node={node} ctx={ctx} />
    case 'Input':
      return <GENERATIVE_UI_REGISTRY.Input node={node} ctx={ctx} />
  }
}

export function GenerativeUiPart({ spec }: { spec: GenerativeUiSpec }) {
  const [state, setState] = useState(() => createGenerativeUiState(spec))
  const recentUpdates = useRef<number[]>([])

  const dispatch = (action: GenerativeUiAction) => {
    if (action.type === 'copyText') return
    if (!acceptGenerativeUiUpdate(recentUpdates.current, Date.now())) return
    setState((current) => {
      const outcome = applyGenerativeUiAction(spec, current, action)
      return outcome.changed ? outcome.state : current
    })
  }

  const ctx: GenerativeUiRenderContext = { state, dispatch }

  return (
    <GenerativeUiErrorBoundary>
      <div className="min-w-0" data-generative-ui-id={spec.id}>
        <GenerativeUiNodeView node={spec.root} ctx={ctx} />
      </div>
    </GenerativeUiErrorBoundary>
  )
}
