const HIDDEN_CONTENT_TOLERANCE_PX = 1

type ScrollMetrics = {
  scrollHeight: number
  clientHeight: number
}

export function hasHiddenVerticalContent({
  scrollHeight,
  clientHeight,
}: ScrollMetrics): boolean {
  return scrollHeight - clientHeight > HIDDEN_CONTENT_TOLERANCE_PX
}
