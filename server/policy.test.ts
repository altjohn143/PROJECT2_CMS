import { describe, expect, it } from 'vitest'
import { canTransition, transitions } from './policy.js'
import { stages } from './models.js'

describe('workflow authorization', () => {
  it.each(['executive','admin'] as const)('gives %s every valid workflow transition', role => {
    for (const from of stages) for (const to of stages) {
      expect(canTransition(role, from, to)).toBe(Boolean(transitions[from][to]))
    }
  })
  it('permits editors to begin editorial work', () => expect(canTransition('editor','Desk Review','Under Editing')).toBe(true))
  it('requires editors to move received stories through assignment and desk review', () => {
    expect(canTransition('editor','Received','Under Editing')).toBe(false)
    expect(canTransition('editor','Received','Pending Desk Assignment')).toBe(true)
    expect(canTransition('editor','Under Editing','Editorially Approved')).toBe(true)
  })
  it('allows either editor or executive to complete final publication', () => {
    expect(canTransition('editor','Final Review','Ready for Publication')).toBe(true)
    expect(canTransition('editor','Ready for Publication','Published / Archived')).toBe(true)
    expect(canTransition('executive','Ready for Publication','Published / Archived')).toBe(true)
    expect(canTransition('layout','Ready for Publication','Published / Archived')).toBe(false)
  })
  it('denies client role escalation by layout artists', () => expect(canTransition('layout','Desk Review','Under Editing')).toBe(false))
  it('allows layout staff to begin assigned layout', () => expect(canTransition('layout','Assigned to Layout','Layout In Progress')).toBe(true))
  it('keeps rejected stories terminal', () => expect(canTransition('editor','Rejected','Desk Review')).toBe(false))
})
