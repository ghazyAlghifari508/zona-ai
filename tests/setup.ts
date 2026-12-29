import { setSkillAvailabilityOverridesForTesting } from '../src/lib/chat/skill-availability'

setSkillAvailabilityOverridesForTesting({
  checklist: true,
  'prd-plan': true,
  'agent-skill': true,
})
