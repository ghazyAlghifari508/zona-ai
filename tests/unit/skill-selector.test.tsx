import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SkillSelector } from '../../src/components/chat/SkillSelector'
import { setSkillAvailabilityOverridesForTesting } from '../../src/lib/chat/skill-availability'

describe('SkillSelector Compare Guard', () => {
  afterEach(() => {
    cleanup()
    setSkillAvailabilityOverridesForTesting({
      checklist: true,
      'prd-plan': true,
      'agent-skill': true,
      'design-canvas': true,
    })
  })

  it('shows disabled skills with muted lock state and keeps Tanpa skill enabled', () => {
    setSkillAvailabilityOverridesForTesting({
      checklist: false,
      'prd-plan': false,
      'agent-skill': false,
      'design-canvas': false,
    })
    const onChange = vi.fn()
    render(
      <SkillSelector value="none" onChange={onChange} compareEnabled={false} />,
    )
    fireEvent.click(screen.getByTestId('skill-selector-trigger'))
    for (const id of ['checklist', 'prd-plan', 'agent-skill', 'design-canvas']) {
      const option = screen.getByTestId(`skill-option-${id}`)
      expect(option.hasAttribute('disabled')).toBe(true)
      expect(option.getAttribute('title')).toBe(
        'Fitur sementara dinonaktifkan.',
      )
      expect(option.getAttribute('aria-label')).toContain(
        'Fitur sementara dinonaktifkan.',
      )
      fireEvent.click(option)
    }
    expect(onChange).not.toHaveBeenCalled()
    const none = screen.getByTestId('skill-option-none')
    expect(none.hasAttribute('disabled')).toBe(false)
    fireEvent.click(none)
    expect(onChange).toHaveBeenCalledWith('none')
  })

  it('allows selecting prd-plan when compare mode is disabled', () => {
    setSkillAvailabilityOverridesForTesting(null)
    const onChange = vi.fn()
    render(
      <SkillSelector value="none" onChange={onChange} compareEnabled={false} />,
    )

    const trigger = screen.getByTestId('skill-selector-trigger')
    fireEvent.click(trigger)

    for (const id of ['checklist', 'prd-plan', 'agent-skill', 'design-canvas']) {
      expect(
        screen.getByTestId(`skill-option-${id}`).hasAttribute('disabled'),
      ).toBe(false)
    }

    const prdOption = screen.getByTestId('skill-option-prd-plan')
    expect(prdOption.hasAttribute('disabled')).toBe(false)
    fireEvent.click(prdOption)
    expect(onChange).toHaveBeenCalledWith('prd-plan')
  })

  it('blocks prd-plan when compare mode is enabled', () => {
    const onChange = vi.fn()
    render(
      <SkillSelector value="none" onChange={onChange} compareEnabled={true} />,
    )

    const trigger = screen.getByTestId('skill-selector-trigger')
    fireEvent.click(trigger)

    const prdOption = screen.getByTestId('skill-option-prd-plan')
    expect(prdOption.hasAttribute('disabled')).toBe(true)
    expect(prdOption.textContent).toContain('Single Only')
    expect(prdOption.textContent).toContain('Tidak tersedia di Compare Mode')

    fireEvent.click(prdOption)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('blocks agent-skill when compare mode is enabled', () => {
    const onChange = vi.fn()
    render(
      <SkillSelector value="none" onChange={onChange} compareEnabled={true} />,
    )
    const trigger = screen.getByTestId('skill-selector-trigger')
    fireEvent.click(trigger)
    const skillOption = screen.getByTestId('skill-option-agent-skill')
    expect(skillOption.hasAttribute('disabled')).toBe(true)
    fireEvent.click(skillOption)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('blocks design-canvas when compare mode is enabled', () => {
    const onChange = vi.fn()
    render(
      <SkillSelector value="none" onChange={onChange} compareEnabled={true} />,
    )
    const trigger = screen.getByTestId('skill-selector-trigger')
    fireEvent.click(trigger)
    const designOption = screen.getByTestId('skill-option-design-canvas')
    expect(designOption.hasAttribute('disabled')).toBe(true)
    expect(designOption.textContent).toContain('Single Only')
    fireEvent.click(designOption)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('allows checklist in compare mode through registry compare support', () => {
    const onChange = vi.fn()
    render(
      <SkillSelector value="none" onChange={onChange} compareEnabled={true} />,
    )
    const trigger = screen.getByTestId('skill-selector-trigger')
    fireEvent.click(trigger)
    const checklistOption = screen.getByTestId('skill-option-checklist')
    expect(checklistOption.hasAttribute('disabled')).toBe(false)
    fireEvent.click(checklistOption)
    expect(onChange).toHaveBeenCalledWith('checklist')
  })
})
