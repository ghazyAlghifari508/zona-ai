import type { GenerativeUiQuizProps, GenerativeUiQuizQuestion } from './schema'

export type QuizAnswers = Record<string, string[]>
export type QuizChecked = Record<string, boolean>

export type QuizSession = {
  index: number
  answers: QuizAnswers
  checked: QuizChecked
  finished: boolean
}

export type QuizScore = {
  correct: number
  total: number
  percent: number
  perQuestion: Record<string, boolean>
}

export type QuizOptionState = 'neutral' | 'correct' | 'incorrect'

export function createQuizSession(): QuizSession {
  return { index: 0, answers: {}, checked: {}, finished: false }
}

export function restartQuiz(): QuizSession {
  return createQuizSession()
}

export function isQuizAnswerCorrect(
  question: GenerativeUiQuizQuestion,
  selected: readonly string[] | undefined,
): boolean {
  const chosen = new Set(selected ?? [])
  if (chosen.size !== question.correct.length) return false
  return question.correct.every((answer) => chosen.has(answer))
}

export function canCheckQuizQuestion(
  session: QuizSession,
  question: GenerativeUiQuizQuestion,
): boolean {
  if (session.checked[question.id]) return false
  const selected = session.answers[question.id] ?? []
  if (question.type === 'multi') return selected.length > 0
  return selected.length === 1
}

export function selectQuizAnswer(
  session: QuizSession,
  question: GenerativeUiQuizQuestion,
  optionId: string,
): QuizSession {
  if (session.finished || session.checked[question.id]) return session
  if (!question.options.some((option) => option.id === optionId)) return session
  const current = session.answers[question.id] ?? []
  const next =
    question.type === 'multi'
      ? current.includes(optionId)
        ? current.filter((value) => value !== optionId)
        : [...current, optionId]
      : [optionId]
  return {
    ...session,
    answers: { ...session.answers, [question.id]: next },
  }
}

export function checkQuizQuestion(
  session: QuizSession,
  question: GenerativeUiQuizQuestion,
): QuizSession {
  if (!canCheckQuizQuestion(session, question)) return session
  return {
    ...session,
    checked: { ...session.checked, [question.id]: true },
  }
}

export function goToQuizQuestion(
  session: QuizSession,
  index: number,
  total: number,
): QuizSession {
  if (session.finished) return session
  const bounded = Math.min(Math.max(index, 0), Math.max(total - 1, 0))
  if (bounded === session.index) return session
  return { ...session, index: bounded }
}

export function isQuizComplete(
  session: QuizSession,
  quiz: GenerativeUiQuizProps,
): boolean {
  return quiz.questions.every((question) => session.checked[question.id])
}

export function finishQuiz(
  session: QuizSession,
  quiz: GenerativeUiQuizProps,
): QuizSession {
  if (session.finished || !isQuizComplete(session, quiz)) return session
  return { ...session, finished: true }
}

export function scoreQuiz(
  quiz: GenerativeUiQuizProps,
  answers: QuizAnswers,
): QuizScore {
  const perQuestion: Record<string, boolean> = {}
  let correct = 0
  for (const question of quiz.questions) {
    const isCorrect = isQuizAnswerCorrect(question, answers[question.id])
    perQuestion[question.id] = isCorrect
    if (isCorrect) correct += 1
  }
  const total = quiz.questions.length
  return {
    correct,
    total,
    percent: total === 0 ? 0 : Math.round((correct / total) * 100),
    perQuestion,
  }
}

export function quizOptionState(
  question: GenerativeUiQuizQuestion,
  selected: readonly string[] | undefined,
  checked: boolean,
  optionId: string,
): QuizOptionState {
  if (!checked) return 'neutral'
  if (question.correct.includes(optionId)) return 'correct'
  return selected?.includes(optionId) ? 'incorrect' : 'neutral'
}
