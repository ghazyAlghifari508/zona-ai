import { AppError } from '../utils/errors'

export function boundedRequestBody(
  request: Request,
  limit: number,
  onLimit?: () => void,
): Response {
  function tooLarge() {
    onLimit?.()
    return new AppError('Ukuran unggahan melebihi batas.', 413, 'ERR-012')
  }

  const length = request.headers.get('content-length')
  if (length !== null && Number(length) > limit) {
    throw tooLarge()
  }

  let bytes = 0
  const body = request.body?.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength
        if (bytes > limit) throw tooLarge()
        controller.enqueue(chunk)
      },
    }),
    { preventCancel: true },
  )
  return new Response(body, { headers: request.headers })
}

export async function readBoundedFormData(
  request: Request,
  limit: number,
  sizeMessage: string,
): Promise<FormData> {
  let limitExceeded = false
  try {
    return await boundedRequestBody(request, limit, () => {
      limitExceeded = true
    }).formData()
  } catch (error) {
    if (limitExceeded) throw new AppError(sizeMessage, 413, 'ERR-012')
    throw error
  }
}
