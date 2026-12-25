import { createContext, useContext } from 'react'
import type { PresentationMode } from '@/lib/generative-ui/presentation'
import type { GenerativeUiPreviewViewport } from '@/lib/generative-ui/schema'

export type PresentationContextValue = {
  mode: PresentationMode
  expanded: boolean
  viewportOverride?: GenerativeUiPreviewViewport
}

const PresentationContext = createContext<PresentationContextValue>({
  mode: 'inline',
  expanded: false,
})

export const PresentationProvider = PresentationContext.Provider

export function usePresentation(): PresentationContextValue {
  return useContext(PresentationContext)
}
