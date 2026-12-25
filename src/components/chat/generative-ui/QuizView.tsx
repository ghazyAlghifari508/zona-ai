import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  canCheckQuizQuestion,
  checkQuizQuestion,
  createQuizSession,
  finishQuiz,
  goToQuizQuestion,
  isQuizAnswerCorrect,
  isQuizComplete,
  type QuizSession,
  quizOptionState,
  restartQuiz,
  scoreQuiz,
  selectQuizAnswer,
} from '@/lib/generative-ui/quiz'
import type {
  GenerativeUiQuizProps,
  GenerativeUiQuizQuestion,
} from '@/lib/generative-ui/schema'
import { cn } from '@/lib/utils'

function optionLabels(
  question: GenerativeUiQuizQuestion,
  ids: readonly string[] | undefined,
): string {
  if (!ids || ids.length === 0) return 'Belum dijawab'
  return question.options
    .filter((option) => ids.includes(option.id))
    .map((option) => option.label)
    .join(', ')
}

function correctLabels(question: GenerativeUiQuizQuestion): string {
  return question.options
    .filter((option) => question.correct.includes(option.id))
    .map((option) => option.label)
    .join(', ')
}

function QuizScoreSummary({
  props,
  session,
  onRestart,
}: {
  props: GenerativeUiQuizProps
  session: QuizSession
  onRestart: () => void
}) {
  const score = scoreQuiz(props, session.answers)
  const tone =
    score.percent >= 70 ? 'success' : score.percent >= 40 ? 'warning' : 'danger'
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <h4 className="text-[15px] font-semibold leading-snug text-ink">
          {props.title ? `${props.title} — skor` : 'Skor akhir'}
        </h4>
        <span
          className={cn(
            'text-[13px] font-medium tabular-nums',
            tone === 'success'
              ? 'text-success-strong'
              : tone === 'warning'
                ? 'text-warning-strong'
                : 'text-danger-strong',
          )}
        >
          {score.correct} dari {score.total} benar ({score.percent}%)
        </span>
      </div>
      <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
        {props.questions.map((question, index) => {
          const isCorrect = score.perQuestion[question.id] === true
          return (
            <li
              key={question.id}
              className="flex min-w-0 flex-col gap-0.5 border-t border-hairline pt-2.5"
            >
              <div className="flex min-w-0 items-start justify-between gap-3">
                <span className="min-w-0 text-[13px] leading-relaxed text-ink">
                  {index + 1}. {question.prompt}
                </span>
                <span
                  className={cn(
                    'shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium',
                    isCorrect
                      ? 'bg-success-soft text-success-strong'
                      : 'bg-danger-soft text-danger-strong',
                  )}
                >
                  {isCorrect ? 'Benar' : 'Salah'}
                </span>
              </div>
              {!isCorrect ? (
                <p className="text-[12px] leading-snug text-stone">
                  Jawabanmu:{' '}
                  {optionLabels(question, session.answers[question.id])}.
                  Jawaban benar: {correctLabels(question)}.
                </p>
              ) : null}
            </li>
          )
        })}
      </ol>
      <div>
        <Button type="button" size="sm" variant="secondary" onClick={onRestart}>
          Ulangi kuis
        </Button>
      </div>
    </section>
  )
}

export function QuizView({ props }: { props: GenerativeUiQuizProps }) {
  const [session, setSession] = useState<QuizSession>(() => createQuizSession())
  const baseId = useId()
  const reveal = props.reveal ?? 'onSelect'
  const showProgress = props.showProgress !== false

  if (session.finished) {
    return (
      <QuizScoreSummary
        props={props}
        session={session}
        onRestart={() => setSession(restartQuiz())}
      />
    )
  }

  const question = props.questions[session.index] ?? props.questions[0]
  if (!question) return null
  const total = props.questions.length
  const checked = Boolean(session.checked[question.id])
  const selected = session.answers[question.id] ?? []
  const checkedCount = props.questions.filter(
    (item) => session.checked[item.id],
  ).length
  const complete = isQuizComplete(session, props)
  const unanswered = total - checkedCount
  const isLast = session.index === total - 1
  const autoCheck = reveal === 'onSelect' && question.type !== 'multi'
  const showCheckButton = !checked && !autoCheck
  const inputType = question.type === 'multi' ? 'checkbox' : 'radio'

  const handleSelect = (optionId: string) => {
    let next = selectQuizAnswer(session, question, optionId)
    if (autoCheck) next = checkQuizQuestion(next, question)
    setSession(next)
  }

  const handleCheck = () => {
    setSession(checkQuizQuestion(session, question))
  }

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex min-w-0 items-baseline justify-between gap-3">
          <h4 className="min-w-0 text-[14px] font-semibold leading-snug text-ink">
            {props.title ?? 'Kuis'}
          </h4>
          {showProgress ? (
            <span className="shrink-0 text-[12px] tabular-nums text-stone">
              Pertanyaan {session.index + 1} dari {total}
            </span>
          ) : null}
        </div>
        {showProgress ? (
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={checkedCount}
            aria-label="Progres kuis"
            className="h-1 w-full overflow-hidden rounded-full bg-ink/10"
          >
            <div
              className="h-full rounded-full bg-notion-blue transition-[width] duration-200 ease-out"
              style={{ width: `${Math.round((checkedCount / total) * 100)}%` }}
            />
          </div>
        ) : null}
      </div>

      <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
        <legend className="mb-1 w-full text-[14px] font-medium leading-relaxed text-ink">
          {question.prompt}
          {question.type === 'multi' ? (
            <span className="ml-1.5 text-[12px] font-normal text-stone">
              (pilih semua yang benar)
            </span>
          ) : null}
        </legend>
        {question.options.map((option, optionIndex) => {
          const state = quizOptionState(question, selected, checked, option.id)
          const inputId = `${baseId}-q${session.index}-o${optionIndex}`
          const isSelected = selected.includes(option.id)
          return (
            <label
              key={option.id}
              htmlFor={inputId}
              className={cn(
                'flex min-w-0 cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2 text-[14px] leading-relaxed transition-colors duration-200',
                checked && 'cursor-default',
                state === 'correct'
                  ? 'border-success/60 bg-success-soft text-ink'
                  : state === 'incorrect'
                    ? 'border-coral/50 bg-danger-soft text-ink'
                    : 'border-hairline bg-pure-white text-ink hover:bg-ink/5',
              )}
            >
              <input
                id={inputId}
                type={inputType}
                name={`${baseId}-question-${session.index}`}
                checked={isSelected}
                disabled={checked}
                onChange={() => handleSelect(option.id)}
                className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-notion-blue disabled:cursor-default"
              />
              <span className="min-w-0 flex-1">{option.label}</span>
              {state === 'correct' ? (
                <span className="shrink-0 text-[12px] font-medium text-success-strong">
                  Benar
                </span>
              ) : state === 'incorrect' ? (
                <span className="shrink-0 text-[12px] font-medium text-danger-strong">
                  Salah
                </span>
              ) : null}
            </label>
          )
        })}
      </fieldset>

      {checked ? (
        <div className="flex min-w-0 flex-col gap-1.5">
          <p
            className={cn(
              'text-[13px] font-medium',
              isQuizAnswerCorrect(question, selected)
                ? 'text-success-strong'
                : 'text-danger-strong',
            )}
          >
            {isQuizAnswerCorrect(question, selected)
              ? 'Jawaban benar.'
              : `Belum tepat. Jawaban benar: ${correctLabels(question)}.`}
          </p>
          {question.explanation ? (
            <p className="text-[13px] leading-relaxed text-stone">
              {question.explanation}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={session.index === 0}
          onClick={() =>
            setSession(goToQuizQuestion(session, session.index - 1, total))
          }
        >
          Sebelumnya
        </Button>
        {showCheckButton ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!canCheckQuizQuestion(session, question)}
            onClick={handleCheck}
          >
            Periksa jawaban
          </Button>
        ) : null}
        {isLast ? (
          <Button
            type="button"
            size="sm"
            disabled={!complete}
            onClick={() => setSession(finishQuiz(session, props))}
          >
            Lihat skor
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() =>
              setSession(goToQuizQuestion(session, session.index + 1, total))
            }
          >
            Berikutnya
          </Button>
        )}
        {isLast && !complete ? (
          <span className="text-[12px] text-stone">
            Masih ada {unanswered} pertanyaan yang belum diperiksa.
          </span>
        ) : null}
      </div>
    </section>
  )
}
