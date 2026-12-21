import { describe, expect, it } from 'vitest'
import { canTransition } from './policy.js'

describe('workflow authorization', () => {
  it('permits editors to begin editorial work', () => expect(canTransition('editor','Desk Review','Under Editing')).toBe(true))
  it('requires editors to move received stories through assignment and desk review', () => {
    expect(canTransition('editor','Received','Under Editing')).toBe(false)
    expect(canTransition('editor','Received','Pending Desk Assignment')).toBe(true)
    expect(canTransition('editor','Under Editing','Editorially Approved')).toBe(true)
  })
  it('allows either editor or management to complete final publication', () => {
    expect(canTransition('editor','Final Review','Ready for Publication')).toBe(true)
    expect(canTransition('editor','Ready for Publication','Published / Archived')).toBe(true)
    expect(canTransition('management','Ready for Publication','Published / Archived')).toBe(true)
    expect(canTransition('layout','Ready for Publication','Published / Archived')).toBe(false)
  })
  it('denies client role escalation by layout artists', () => expect(canTransition('layout','Desk Review','Under Editing')).toBe(false))
  it('allows only layout staff to begin assigned layout', () => expect(canTransition('layout','Assigned to Layout','Layout In Progress')).toBe(true))
  it('keeps rejected stories terminal', () => expect(canTransition('editor','Rejected','Desk Review')).toBe(false))
})
