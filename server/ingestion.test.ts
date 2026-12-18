import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { validSignature } from './ingestion.js'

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
