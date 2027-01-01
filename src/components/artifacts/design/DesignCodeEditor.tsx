import * as monaco from 'monaco-editor/esm/vs/editor/editor.api'
import { useEffect, useRef, useState } from 'react'
import 'monaco-editor/esm/vs/editor/editor.all'
import 'monaco-editor/esm/vs/basic-languages/html/html.contribution'
import 'monaco-editor/esm/vs/basic-languages/css/css.contribution'
import 'monaco-editor/esm/vs/basic-languages/javascript/javascript.contribution'
import 'monaco-editor/esm/vs/language/html/monaco.contribution'
import 'monaco-editor/esm/vs/language/css/monaco.contribution'
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import CssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker'
import HtmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker'
import type { DesignFrame } from '@/lib/design/contracts'
import { useTheme } from '@/lib/ui/theme'

const workerEvents = new EventTarget()
self.MonacoEnvironment = {
  getWorker: (_, label) => {
    const worker =
      label === 'html'
        ? new HtmlWorker()
        : label === 'css'
          ? new CssWorker()
          : new EditorWorker()
    worker.addEventListener(
      'error',
      () => workerEvents.dispatchEvent(new Event('worker-failure')),
      { once: true },
    )
    return worker
  },
}

monaco.editor.defineTheme('zona-light', {
  base: 'vs',
  inherit: true,
  rules: [],
  colors: {
    'editor.background': '#ffffff',
    'editorGutter.background': '#faf9f7',
    'editorLineNumber.foreground': '#757575',
    'editor.lineHighlightBackground': '#f6f5f4',
    'editor.selectionBackground': '#cce5fa',
  },
})
monaco.editor.defineTheme('zona-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [],
  colors: {
    'editor.background': '#262626',
    'editorGutter.background': '#202020',
    'editorLineNumber.foreground': '#98958f',
    'editor.lineHighlightBackground': '#303030',
    'editor.selectionBackground': '#36516b',
  },
})

type Props = {
  frames: readonly DesignFrame[]
  drafts: Readonly<Record<string, string>>
  selectedId: string
  readOnly: boolean
  visible: boolean
  onChange: (id: string, value: string) => void
}

export default function DesignCodeEditor({
  frames,
  drafts,
  selectedId,
  readOnly,
  visible,
  onChange,
}: Props) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const models = useRef(
    new Map<
      string,
      {
        model: monaco.editor.ITextModel
        subscription: monaco.IDisposable
        view?: monaco.editor.ICodeEditorViewState | null
      }
    >(),
  )
  const changeRef = useRef(onChange)
  changeRef.current = onChange
  const syncing = useRef(false)
  const [theme] = useTheme()
  const [workerFailed, setWorkerFailed] = useState(false)

  useEffect(() => {
    const failed = () => setWorkerFailed(true)
    workerEvents.addEventListener('worker-failure', failed)
    return () => workerEvents.removeEventListener('worker-failure', failed)
  }, [])

  useEffect(() => {
    if (!host.current) return
    const instance = monaco.editor.create(host.current, {
      model: null,
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
      tabSize: 2,
      wordWrap: 'on',
      scrollBeyondLastLine: false,
      lineNumbers: 'on',
      folding: true,
      bracketPairColorization: { enabled: true },
      renderLineHighlight: 'line',
      ariaLabel: 'Design HTML source',
    })
    editor.current = instance
    const current = models.current
    return () => {
      instance.dispose()
      for (const { model, subscription } of current.values()) {
        subscription.dispose()
        model.dispose()
      }
      current.clear()
      editor.current = null
    }
  }, [])

  useEffect(() => {
    const instance = editor.current
    if (!instance) return
    syncing.current = true
    try {
      for (const frame of frames) {
        const value = drafts[frame.id] ?? frame.html
        const entry = models.current.get(frame.id)
        if (entry) {
          if (entry.model.getValue() !== value) entry.model.setValue(value)
        } else {
          const model = monaco.editor.createModel(value, 'html')
          const subscription = model.onDidChangeContent(() => {
            if (!syncing.current) changeRef.current(frame.id, model.getValue())
          })
          models.current.set(frame.id, { model, subscription })
        }
      }
      const next = models.current.get(selectedId)
      const active = instance.getModel()
      if (next && active !== next.model) {
        for (const entry of models.current.values()) {
          if (entry.model === active) entry.view = instance.saveViewState()
        }
        instance.setModel(next.model)
        if (next.view) instance.restoreViewState(next.view)
      }
      for (const [id, entry] of models.current.entries()) {
        if (!frames.some((frame) => frame.id === id)) {
          entry.subscription.dispose()
          entry.model.dispose()
          models.current.delete(id)
        }
      }
    } finally {
      syncing.current = false
    }
  }, [frames, drafts, selectedId])

  useEffect(() => {
    monaco.editor.setTheme(theme === 'dark' ? 'zona-dark' : 'zona-light')
  }, [theme])
  useEffect(() => {
    editor.current?.updateOptions({ readOnly })
  }, [readOnly])
  useEffect(() => {
    if (visible) editor.current?.layout()
  }, [visible])
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {workerFailed && (
        <p
          role="alert"
          className="shrink-0 border-b border-hairline px-2 py-1 text-xs text-coral"
        >
          Worker editor gagal dimuat. Buka ulang workspace untuk mencoba lagi.
        </p>
      )}
      <div
        ref={host}
        className="h-full min-h-0 min-w-0 flex-1 overflow-hidden"
      />
    </div>
  )
}
