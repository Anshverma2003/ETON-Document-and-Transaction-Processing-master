import { describe, it, expect } from 'vitest'
import { ClassificationOutputSchema } from '../Application/agents/ClassificationSchema'

describe('ClassificationOutputSchema', () => {
  it('accepts a valid object with DocumentType', () => {
    const result = ClassificationOutputSchema.safeParse({ DocumentType: 'Invoice' })
    expect(result.success).toBe(true)
  })

  it('rejects an object missing DocumentType', () => {
    const result = ClassificationOutputSchema.safeParse({ DocumentSubType: 'Purchase' })
    expect(result.success).toBe(false)
  })

  it('accepts optional DocumentSubType', () => {
    const result = ClassificationOutputSchema.safeParse({
      DocumentType: 'Contract',
      DocumentSubType: 'Lease',
    })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.DocumentSubType).toBe('Lease')
  })

  it('accepts optional documentName', () => {
    const result = ClassificationOutputSchema.safeParse({
      DocumentType: 'Report',
      documentName: 'annual_report.pdf',
    })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.documentName).toBe('annual_report.pdf')
  })

  it('allows additional properties via passthrough', () => {
    const result = ClassificationOutputSchema.safeParse({
      DocumentType: 'Invoice',
      customField: 'extra value',
      nested: { a: 1 },
    })
    expect(result.success).toBe(true)
    if (result.success) {
      expect((result.data as any).customField).toBe('extra value')
    }
  })

  it('rejects non-string DocumentType', () => {
    const result = ClassificationOutputSchema.safeParse({ DocumentType: 123 })
    expect(result.success).toBe(false)
  })

  it('allows all three core fields together', () => {
    const result = ClassificationOutputSchema.safeParse({
      DocumentType: 'Legal',
      DocumentSubType: 'NDA',
      documentName: 'nda_2024.pdf',
    })
    expect(result.success).toBe(true)
  })
})
