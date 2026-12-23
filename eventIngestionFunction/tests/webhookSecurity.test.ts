import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { generateClientState, validateClientState } from '../src/utilities/webhookSecurity'
import { createHmac } from 'crypto'

describe('webhookSecurity', () => {
  beforeEach(() => {
    process.env.WEBHOOK_MASTER_SECRET = 'test-master-secret'
  })

  afterEach(() => {
    delete process.env.WEBHOOK_MASTER_SECRET
  })

  describe('generateClientState()', () => {
    it('throws when WEBHOOK_MASTER_SECRET is not configured', () => {
      delete process.env.WEBHOOK_MASTER_SECRET
      expect(() => generateClientState('tenant-id')).toThrow('WEBHOOK_MASTER_SECRET')
    })

    it('returns a 64-character lowercase hex string', () => {
      const result = generateClientState('tenant-abc')
      expect(result).toHaveLength(64)
      expect(result).toMatch(/^[0-9a-f]{64}$/)
    })

    it('returns consistent result for same tenantId', () => {
      const a = generateClientState('tenant-abc')
      const b = generateClientState('tenant-abc')
      expect(a).toBe(b)
    })

    it('returns different values for different tenantIds', () => {
      const a = generateClientState('tenant-1')
      const b = generateClientState('tenant-2')
      expect(a).not.toBe(b)
    })

    it('matches manual HMAC-SHA256 calculation', () => {
      const expected = createHmac('sha256', 'test-master-secret').update('tenant-xyz').digest('hex')
      expect(generateClientState('tenant-xyz')).toBe(expected)
    })
  })

  describe('validateClientState()', () => {
    it('returns true for a valid clientState', () => {
      const state = generateClientState('tenant-id-1')
      expect(validateClientState('tenant-id-1', state)).toBe(true)
    })

    it('returns false for an invalid clientState', () => {
      expect(validateClientState('tenant-id-1', 'wrong-state')).toBe(false)
    })

    it('returns false when WEBHOOK_MASTER_SECRET is not set (does not throw)', () => {
      delete process.env.WEBHOOK_MASTER_SECRET
      expect(() => validateClientState('tenant-id', 'some-state')).not.toThrow()
      expect(validateClientState('tenant-id', 'some-state')).toBe(false)
    })

    it('returns false when clientState is for a different tenantId', () => {
      const stateForTenant1 = generateClientState('tenant-1')
      expect(validateClientState('tenant-2', stateForTenant1)).toBe(false)
    })
  })
})
