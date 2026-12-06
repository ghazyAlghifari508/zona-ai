import { z } from 'zod'

export const RESPONSE_RATINGS = ['like', 'dislike'] as const
export type ResponseRating = (typeof RESPONSE_RATINGS)[number]

export const DISLIKE_REASONS = [
  'inaccurate',
  'irrelevant',
  'unclear',
  'incomplete',
  'other',
] as const
export type DislikeReason = (typeof DISLIKE_REASONS)[number]

export const DISLIKE_REASON_LABELS: Record<DislikeReason, string> = {
  inaccurate: 'Tidak akurat',
  irrelevant: 'Tidak relevan',
  unclear: 'Kurang jelas',
  incomplete: 'Tidak lengkap',
  other: 'Lainnya',
}

export type ResponseRatingState = {
  rating: ResponseRating | null
  reason: DislikeReason | null
}

export const NEUTRAL_RESPONSE_RATING: ResponseRatingState = {
  rating: null,
  reason: null,
}

export function getNextResponseRating(
  current: ResponseRatingState,
  clicked: ResponseRating,
): ResponseRatingState {
  if (current.rating === clicked) return NEUTRAL_RESPONSE_RATING
  return { rating: clicked, reason: null }
}

export function isSameResponseRating(
  left: ResponseRatingState,
  right: ResponseRatingState,
): boolean {
  return left.rating === right.rating && left.reason === right.reason
}

export const responseRatingInputSchema = z
  .object({
    generationRunId: z.string().uuid(),
    rating: z.enum(RESPONSE_RATINGS).nullable(),
    reason: z.enum(DISLIKE_REASONS).nullable().optional(),
  })
  .refine((input) => !input.reason || input.rating === 'dislike', {
    message: 'Alasan hanya dapat disertakan pada rating Dislike',
    path: ['reason'],
  })

export type ResponseRatingInput = z.infer<typeof responseRatingInputSchema>
