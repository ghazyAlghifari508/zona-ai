import '@tanstack/react-start/server-only'
import { checkUserNotBanned } from '../../lib/auth/admin-guard'
import { getAuthSession } from '../../lib/auth/session'
import {
  type DesignCanvasLayoutPatch,
  designCanvasLayoutStateSchema,
} from '../../lib/design/contracts'
import { enforceRateLimit } from '../../lib/security/rate-limit'
import {
  RATE_LIMIT_DESIGN_LAYOUT_PER_MINUTE,
  RATE_LIMIT_WINDOW_MS,
} from '../../lib/utils/constants'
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
  enforceRateLimit({
    key: `design-layout:${session.user.id}`,
    limit: RATE_LIMIT_DESIGN_LAYOUT_PER_MINUTE,
    windowMs: RATE_LIMIT_WINDOW_MS,
  })
  const layoutState = await updateOwnedDesignCanvasLayout({
    userId: session.user.id,
    artifactId: data.artifactId,
    patch: data.patch,
  })
  return designCanvasLayoutStateSchema.parse(layoutState)
}
