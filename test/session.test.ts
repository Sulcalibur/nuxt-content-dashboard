import { describe, expect, it } from 'vitest'
import {
  deriveSessionSecret,
  signSession,
  timingSafeStringEqual,
  verifySession,
} from '../src/runtime/server/utils/session'

const secret = 'test-secret'
const now = 1_700_000_000_000

describe('session signing', () => {
  it('round-trips a valid token', () => {
    const token = signSession({ exp: now + 60_000 }, secret)
    expect(verifySession(token, secret, now)).toEqual({ exp: now + 60_000 })
  })

  it('rejects a tampered payload', () => {
    const token = signSession({ exp: now + 60_000 }, secret)
    const signature = token.slice(token.lastIndexOf('.') + 1)
    const forgedBody = Buffer.from(
      JSON.stringify({ exp: now + 999_999 }),
    ).toString('base64url')
    expect(verifySession(`${forgedBody}.${signature}`, secret, now)).toBeNull()
  })

  it('rejects a tampered signature', () => {
    const token = signSession({ exp: now + 60_000 }, secret)
    expect(verifySession(`${token.slice(0, -1)}x`, secret, now)).toBeNull()
  })

  it('rejects an expired token', () => {
    const token = signSession({ exp: now - 1 }, secret)
    expect(verifySession(token, secret, now)).toBeNull()
  })

  it('rejects a token signed with another secret', () => {
    const token = signSession({ exp: now + 60_000 }, 'another-secret')
    expect(verifySession(token, secret, now)).toBeNull()
  })

  it('rejects a token without a secret', () => {
    const token = signSession({ exp: now + 60_000 }, secret)
    expect(verifySession(token, '', now)).toBeNull()
  })

  it.each([undefined, null, '', 'garbage', 'a.b.c', '.signature'])(
    'rejects the malformed token %s',
    (token) => {
      expect(
        verifySession(token as string | null | undefined, secret, now),
      ).toBeNull()
    },
  )
})

describe('timingSafeStringEqual', () => {
  it('matches equal strings', () => {
    expect(timingSafeStringEqual('hunter2', 'hunter2')).toBe(true)
  })

  it('rejects different strings of any length', () => {
    expect(timingSafeStringEqual('hunter2', 'hunter3')).toBe(false)
    expect(timingSafeStringEqual('short', 'a much longer value')).toBe(false)
  })
})

describe('deriveSessionSecret', () => {
  it('is stable for one password and different across passwords', () => {
    expect(deriveSessionSecret('a')).toBe(deriveSessionSecret('a'))
    expect(deriveSessionSecret('a')).not.toBe(deriveSessionSecret('b'))
  })
})
