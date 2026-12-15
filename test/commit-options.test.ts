import { describe, expect, it } from 'vitest'
import { readCommitOptions } from '../src/runtime/server/utils/commit-options'

describe('readCommitOptions', () => {
  it('returns nothing for a body without commit fields', () => {
    expect(readCommitOptions({ content: 'x' })).toEqual({})
    expect(readCommitOptions(undefined)).toEqual({})
    expect(readCommitOptions({ message: null, push: null, author: null })).toEqual({})
  })

  it('reads and trims a message, a push flag and an author', () => {
    expect(
      readCommitOptions({
        message: '  Fix typo  ',
        push: false,
        author: { name: ' Ada ', email: 'ada@example.com' },
      }),
    ).toEqual({
      message: 'Fix typo',
      push: false,
      author: { name: 'Ada', email: 'ada@example.com' },
    })
  })

  it('treats an empty message as absent', () => {
    expect(readCommitOptions({ message: '   ' })).toEqual({})
  })

  it.each([
    ['a message that is too long', { message: 'x'.repeat(201) }],
    ['a message on two lines', { message: 'one\ntwo' }],
    ['a message that is not text', { message: 42 }],
    ['a push flag that is not a boolean', { push: 'yes' }],
    ['an author without an email', { author: { name: 'Ada' } }],
    ['an author without a name', { author: { email: 'ada@example.com' } }],
    ['an author with a malformed email', { author: { name: 'Ada', email: 'ada@example' } }],
    ['an author name on two lines', { author: { name: 'Ada\nLovelace', email: 'ada@example.com' } }],
    ['an author that is not an object', { author: 'Ada' }],
  ])('rejects %s', (_label, body) => {
    expect(() => readCommitOptions(body)).toThrow(TypeError)
  })
})
