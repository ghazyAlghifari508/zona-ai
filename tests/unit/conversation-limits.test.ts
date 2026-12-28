import { describe, expect, it } from 'vitest'
import {
  CONVERSATION_LIMIT_ERROR_CODE,
  CONVERSATION_LIMIT_WARNING_RATIO,
  ConversationLimitError,
  canUpgradeFromPlan,
  evaluateConversationLimit,
  getConversationLimitWarningThreshold,
  getConversationMessageLimit,
  isConversationLimitError,
} from '../../src/lib/pricing/conversation-limits'
import { getPlanById } from '../../src/lib/pricing/plans'
import { humanizeGenerationError } from '../../src/lib/utils/error-display'

describe('conversation message limits', () => {
  it('derives limits from the canonical pricing plan configuration', () => {
    expect(getConversationMessageLimit('free')).toBe(
      getPlanById('free').maxMessagesPerConversation,
    )
    expect(getConversationMessageLimit('pro')).toBe(
      getPlanById('pro').maxMessagesPerConversation,
    )
    expect(getConversationMessageLimit('ultra')).toBe(
      getPlanById('ultra').maxMessagesPerConversation,
    )
    expect(getConversationMessageLimit('free')).toBe(30)
    expect(getConversationMessageLimit('pro')).toBe(100)
    expect(getConversationMessageLimit('ultra')).toBe(200)
  })

  it('computes approaching warning threshold at 90% of the limit', () => {
    expect(CONVERSATION_LIMIT_WARNING_RATIO).toBe(0.9)
    expect(getConversationLimitWarningThreshold(30)).toBe(27)
    expect(getConversationLimitWarningThreshold(100)).toBe(90)
    expect(getConversationLimitWarningThreshold(200)).toBe(180)
  })

  it('returns normal, approaching, and reached states accurately across plans', () => {
    expect(
      evaluateConversationLimit({ planId: 'free', userMessageCount: 26 }),
    ).toEqual({
      planId: 'free',
      limit: 30,
      userMessageCount: 26,
      remaining: 4,
      warningThreshold: 27,
      status: 'normal',
      canUpgrade: true,
    })

    expect(
      evaluateConversationLimit({ planId: 'free', userMessageCount: 27 }),
    ).toEqual({
      planId: 'free',
      limit: 30,
      userMessageCount: 27,
      remaining: 3,
      warningThreshold: 27,
      status: 'approaching',
      canUpgrade: true,
    })

    expect(
      evaluateConversationLimit({ planId: 'free', userMessageCount: 30 }),
    ).toEqual({
      planId: 'free',
      limit: 30,
      userMessageCount: 30,
      remaining: 0,
      warningThreshold: 27,
      status: 'reached',
      canUpgrade: true,
    })

    expect(
      evaluateConversationLimit({ planId: 'pro', userMessageCount: 30 }),
    ).toMatchObject({
      limit: 100,
      remaining: 70,
      status: 'normal',
      canUpgrade: true,
    })

    expect(
      evaluateConversationLimit({ planId: 'pro', userMessageCount: 90 }),
    ).toMatchObject({
      limit: 100,
      remaining: 10,
      status: 'approaching',
      canUpgrade: true,
    })

    expect(
      evaluateConversationLimit({ planId: 'pro', userMessageCount: 100 }),
    ).toMatchObject({
      limit: 100,
      remaining: 0,
      status: 'reached',
      canUpgrade: true,
    })

    expect(
      evaluateConversationLimit({ planId: 'ultra', userMessageCount: 180 }),
    ).toMatchObject({
      limit: 200,
      remaining: 20,
      status: 'approaching',
      canUpgrade: false,
    })

    expect(
      evaluateConversationLimit({ planId: 'ultra', userMessageCount: 200 }),
    ).toMatchObject({
      limit: 200,
      remaining: 0,
      status: 'reached',
      canUpgrade: false,
    })
  })

  it('keeps counts above the limit clamped cleanly for downgraded or expired plans', () => {
    expect(
      evaluateConversationLimit({ planId: 'free', userMessageCount: 45 }),
    ).toEqual({
      planId: 'free',
      limit: 30,
      userMessageCount: 45,
      remaining: 0,
      warningThreshold: 27,
      status: 'reached',
      canUpgrade: true,
    })
  })

  it('detects upgrade availability dynamically from plan rank', () => {
    expect(canUpgradeFromPlan('free')).toBe(true)
    expect(canUpgradeFromPlan('pro')).toBe(true)
    expect(canUpgradeFromPlan('ultra')).toBe(false)
  })

  it('creates and detects typed conversation limit errors even across serialized payloads', () => {
    const state = evaluateConversationLimit({
      planId: 'free',
      userMessageCount: 30,
    })
    const err = new ConversationLimitError(state)

    expect(err.code).toBe(CONVERSATION_LIMIT_ERROR_CODE)
    expect(err.status).toBe(403)
    expect(err.retryable).toBe(false)
    expect(err.planId).toBe('free')
    expect(err.limit).toBe(30)
    expect(err.userMessageCount).toBe(30)
    expect(err.canUpgrade).toBe(true)

    expect(isConversationLimitError(err)).toBe(true)
    expect(isConversationLimitError({ code: 'ERR-023' })).toBe(true)
    expect(
      isConversationLimitError(new Error('ERR-023: Percakapan mencapai batas')),
    ).toBe(true)
    expect(isConversationLimitError(new Error('ERR-019: Kredit habis'))).toBe(
      false,
    )
    expect(humanizeGenerationError(err).userMessage).toBe(
      'Percakapan ini telah mencapai batas.',
    )
  })
})
