import '@tanstack/react-start/server-only'
import { checkUserNotBanned } from '../../lib/auth/admin-guard'
import { getAuthSession } from '../../lib/auth/session'
import {
  type DesignCanvasLayoutPatch,
  designCanvasLayoutStateSchema,
} from '../../lib/design/contracts'
import { updateOwnedDesignCanvasLayout } from './artifact-repository'

export async function saveDesignCanvasLayoutCore({
  data,
  request,
}: {
  data: { artifactId: string; patch: DesignCanvasLayoutPatch }
  request: Request
}) {
  const session = await getAuthSession(request)
  checkUserNotBanned(session.user)
  const layoutState = await updateOwnedDesignCanvasLayout({
    userId: session.user.id,
    artifactId: data.artifactId,
    patch: data.patch,
  })
  return designCanvasLayoutStateSchema.parse(layoutState)
}
