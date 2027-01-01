import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  type DesignCanvasDocument,
  designCanvasDocumentSchema,
} from '@/lib/design/contracts'

export function designCanvasQueryKey(
  artifactId: string,
  versionId: string,
): [string, string, string] {
  return ['design-canvas-document', artifactId, versionId]
}

const GENERIC_ERROR = 'Desain tidak dapat dimuat. Coba lagi.'

function errorMessageForStatus(status: number): string {
  if (status === 401) return 'Silakan masuk untuk melihat desain ini.'
  if (status === 403) return 'Anda tidak memiliki akses ke desain ini.'
  if (status === 404) return 'Versi desain tidak ditemukan.'
  return GENERIC_ERROR
}

async function fetchDesignCanvasDocument(input: {
  artifactId: string
  versionId: string
  signal: AbortSignal
}): Promise<DesignCanvasDocument> {
  let response: Response
  try {
    response = await fetch(
      `/api/artifacts/${input.artifactId}/versions/${input.versionId}`,
      {
        signal: input.signal,
        headers: { Accept: 'application/vnd.zonallm.design+json' },
      },
    )
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error
    }
    throw new Error(GENERIC_ERROR)
  }
  if (!response.ok) {
    throw new Error(errorMessageForStatus(response.status))
  }
  let raw: unknown
  try {
    raw = await response.json()
  } catch {
    throw new Error(GENERIC_ERROR)
  }
  const parsed = designCanvasDocumentSchema.safeParse(raw)
  if (!parsed.success) {
    throw new Error('Format dokumen desain tidak valid.')
  }
  return parsed.data
}

export function useDesignCanvasDocument({
  artifactId,
  versionId,
  enabled = true,
}: {
  artifactId: string
  versionId: string
  enabled?: boolean
}) {
  const query = useQuery({
    queryKey: designCanvasQueryKey(artifactId, versionId),
    queryFn: ({ signal }) =>
      fetchDesignCanvasDocument({ artifactId, versionId, signal }),
    enabled: enabled && artifactId.length > 0 && versionId.length > 0,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    retry: false,
  })
  return {
    document: query.data,
    isPrevious: query.isPlaceholderData,
    isPending: query.isPending && query.fetchStatus !== 'idle',
    error:
      query.error instanceof Error
        ? query.error.message
        : query.error
          ? GENERIC_ERROR
          : null,
    refetch: () => {
      void query.refetch()
    },
  }
}
