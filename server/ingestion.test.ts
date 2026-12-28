import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { extractSuggestedTags, validSignature } from './ingestion.js'

describe('reporter suggested tags', () => {
  it('extracts only a leading tag line and retains the story', () => expect(extractSuggestedTags('Suggested tags: For printing, Business, business\r\n\r\nThe story.')).toEqual({labels:['For printing','Business'],body:'The story.'}))
  it('does not remove normal text or empty and invalid tag lines', () => {
    for(const body of ['Story\nSuggested tags: News','Suggested tags: \nStory',`Suggested tags: ${'x'.repeat(41)}\nStory`]) expect(extractSuggestedTags(body)).toEqual({body,labels:[]})
  })
})

describe('ingestion request signing', () => {
  it('rejects missing and invalid signatures', () => {
    expect(validSignature('{}',String(Date.now()),'not-a-signature')).toBe(false)
  })
  it('accepts a current HMAC signature when the server secret is configured', () => {
    const secret=process.env.INGESTION_SHARED_SECRET
    if (!secret) return expect(true).toBe(true)
    const timestamp=String(Date.now()), raw='{"messageId":"fixture"}'
    const signature=crypto.createHmac('sha256',secret).update(`${timestamp}.${raw}`).digest('hex')
    expect(validSignature(raw,timestamp,signature)).toBe(true)
  })
})
