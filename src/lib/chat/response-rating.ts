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
