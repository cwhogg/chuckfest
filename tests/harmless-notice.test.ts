import { describe, expect, it } from 'vitest'
import { harmlessNotice } from '@/lib/track'

describe('browser notices that are not errors', () => {
  it('leaves the ResizeObserver notice out of the error record, and nothing else', () => {
    expect(harmlessNotice('ResizeObserver loop completed with undelivered notifications.')).toBe(true)
    expect(harmlessNotice('ResizeObserver loop limit exceeded')).toBe(true)
    expect(harmlessNotice("Cannot read properties of undefined (reading 'resize')")).toBe(false)
    expect(harmlessNotice('ResizeObserver is not defined')).toBe(false)
    expect(harmlessNotice('Script error')).toBe(false)
    expect(harmlessNotice('')).toBe(false)
  })
})
