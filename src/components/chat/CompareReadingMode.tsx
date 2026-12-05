import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react'

type ReadingModeStore = {
  readingGenerationId: string | null
  setReadingGenerationId: Dispatch<SetStateAction<string | null>>
}

const CompareReadingModeContext = createContext<ReadingModeStore | null>(null)

export function CompareReadingModeProvider({
  children,
}: {
  children: ReactNode
}) {
  const [readingGenerationId, setReadingGenerationId] = useState<string | null>(
    null,
  )
  const store = useMemo(
    () => ({ readingGenerationId, setReadingGenerationId }),
    [readingGenerationId],
  )

  return (
    <CompareReadingModeContext.Provider value={store}>
      {children}
    </CompareReadingModeContext.Provider>
  )
}

export function useCompareReadingMode(generationId: string) {
  const shared = useContext(CompareReadingModeContext)
  const [standaloneGenerationId, setStandaloneGenerationId] = useState<
    string | null
  >(null)
  const readingGenerationId = shared
    ? shared.readingGenerationId
    : standaloneGenerationId
  const setReadingGenerationId = shared
    ? shared.setReadingGenerationId
    : setStandaloneGenerationId

  const startReading = useCallback(() => {
    setReadingGenerationId(generationId)
  }, [generationId, setReadingGenerationId])

  const stopReading = useCallback(() => {
    setReadingGenerationId((current) =>
      current === generationId ? null : current,
    )
  }, [generationId, setReadingGenerationId])

  return {
    isReading: readingGenerationId === generationId,
    startReading,
    stopReading,
  }
}
