export type PromptHistoryNavigation = {
  prompts: readonly string[]
  index: number
  originalDraft: string
  selectionStart: number
  selectionEnd: number
}

export type PromptHistoryTransition = {
  navigation: PromptHistoryNavigation | null
  value: string
  selectionStart: number
  selectionEnd: number
}

export type PromptHistoryMessage = {
  role: string
  content: string
  promptAccepted?: boolean
}

export function getAcceptedPromptHistory(
  messages: readonly PromptHistoryMessage[],
): string[] {
  return messages
    .filter(
      (message) =>
        message.role === 'user' &&
        message.promptAccepted !== false &&
        message.content.trim().length > 0,
    )
    .map((message) => message.content)
}

export function beginPromptHistoryNavigation(
  prompts: readonly string[],
  draft: string,
  selectionStart: number,
  selectionEnd: number,
): PromptHistoryTransition | null {
  const availablePrompts = prompts.filter((prompt) => prompt.trim().length > 0)
  const latestPrompt = availablePrompts.at(-1)
  if (latestPrompt === undefined) return null

  return {
    navigation: {
      prompts: availablePrompts,
      index: availablePrompts.length - 1,
      originalDraft: draft,
      selectionStart,
      selectionEnd,
    },
    value: latestPrompt,
    selectionStart: 0,
    selectionEnd: 0,
  }
}

export function stepPromptHistoryNavigation(
  navigation: PromptHistoryNavigation,
  direction: 'older' | 'newer',
): PromptHistoryTransition | null {
  if (direction === 'older') {
    if (navigation.index === 0) return null
    const index = navigation.index - 1
    return {
      navigation: { ...navigation, index },
      value: navigation.prompts[index] ?? '',
      selectionStart: 0,
      selectionEnd: 0,
    }
  }

  if (navigation.index < navigation.prompts.length - 1) {
    const index = navigation.index + 1
    return {
      navigation: { ...navigation, index },
      value: navigation.prompts[index] ?? '',
      selectionStart: 0,
      selectionEnd: 0,
    }
  }

  return {
    navigation: null,
    value: navigation.originalDraft,
    selectionStart: navigation.selectionStart,
    selectionEnd: navigation.selectionEnd,
  }
}
