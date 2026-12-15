import { describe, expect, it } from 'vitest'
import type { H3Event } from 'h3'
import {
  assertSameOrigin,
  rateLimit,
  resetRateLimits,
} from '../src/runtime/server/utils/request'

function eventWith(headers: Record<string, string>): H3Event {
  // h3 reads the request through event.req; the Web Headers alone are not enough.
  const webHeaders = new Headers(headers)
  return {
    headers: webHeaders,
    req: { headers: webHeaders, method: 'POST', url: 'http://localhost:3000/api/x' },
    method: 'POST',
  } as unknown as H3Event
}

describe('rate limit', () => {
  it('allows the limit, then refuses', () => {
    resetRateLimits()
    for (let attempt = 0; attempt < 3; attempt++) {
      expect(rateLimit('key', 3, 60_000)).toBe(true)
    }
    expect(rateLimit('key', 3, 60_000)).toBe(false)
    // Other keys keep their own budget.
    expect(rateLimit('other', 3, 60_000)).toBe(true)
  })
})

describe('same origin', () => {
  it('accepts requests without an Origin header (curl, scripts)', () => {
    expect(() => assertSameOrigin(eventWith({ host: 'localhost:3000' }))).not.toThrow()
  })

  it("accepts the dashboard's own origin", () => {
    expect(() =>
      assertSameOrigin(eventWith({ host: 'localhost:3000', origin: 'http://localhost:3000' })),
    ).not.toThrow()
  })

  it('refuses another origin', () => {
    expect(() =>
      assertSameOrigin(eventWith({ host: 'localhost:3000', origin: 'https://evil.example' })),
    ).toThrow(/Cross-origin/)
  })

  it('refuses an unparseable origin', () => {
    expect(() =>
      assertSameOrigin(eventWith({ host: 'localhost:3000', origin: 'not a url' })),
    ).toThrow(/Origin/)
  })
})
