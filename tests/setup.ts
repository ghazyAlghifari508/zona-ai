import { configure } from '@testing-library/react'
import { setSkillAvailabilityOverridesForTesting } from '../src/lib/chat/skill-availability'

configure({ asyncUtilTimeout: 5_000 })

setSkillAvailabilityOverridesForTesting({
  checklist: true,
  'prd-plan': true,
  'agent-skill': true,
})
