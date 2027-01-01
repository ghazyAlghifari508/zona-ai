import { Component, type ReactNode } from 'react'

export class DesignEditorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed)
      return (
        <div role="alert" className="p-4 text-sm text-coral">
          Editor tidak dapat dimuat. Kembali ke Canvas atau buka ulang
          workspace.
        </div>
      )
    return this.props.children
  }
}
