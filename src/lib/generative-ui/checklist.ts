import type { GenerativeUiChecklistProps } from './schema'

export type ChecklistItems = GenerativeUiChecklistProps['items']
export type ChecklistCompletion = Record<string, boolean>

export function toggleChecklistItem(
  completion: ChecklistCompletion,
  itemId: string,
): ChecklistCompletion {
  return { ...completion, [itemId]: !completion[itemId] }
}

export function countCompletedChecklistItems(
  items: ChecklistItems,
  completion: ChecklistCompletion,
): number {
  let completed = 0
  for (const item of items) {
    if (completion[item.id]) completed += 1
  }
  return completed
}

export function buildChecklistCopyText(
  title: string | undefined,
  items: ChecklistItems,
  completion: ChecklistCompletion,
): string {
  const lines = items.map(
    (item) => `- [${completion[item.id] ? 'x' : ' '}] ${item.label}`,
  )
  return [title, ...lines].filter(Boolean).join('\n')
}
