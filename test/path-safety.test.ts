import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  assertSafeDocumentPath,
  assertSafeExistingMediaDirectory,
  assertSafeMediaDirectory,
  assertSafeMediaPath,
  normalizeExistingMediaDirectory,
  normalizeMediaDirectory,
  normalizeMediaPath,
  UnsafePathError,
} from '../src/runtime/server/utils/path-safety'

const root = mkdtempSync(join(tmpdir(), 'content-dashboard-path-'))
const outside = mkdtempSync(join(tmpdir(), 'content-dashboard-outside-'))

beforeEach(() => {
  mkdirSync(join(root, 'blog'), { recursive: true })
})

describe('assertSafeDocumentPath', () => {
  it('returns the absolute path of a nested document', () => {
    expect(assertSafeDocumentPath(root, 'blog/post.md')).toBe(
      join(root, 'blog/post.md'),
    )
  })

  it('normalises redundant segments', () => {
    expect(assertSafeDocumentPath(root, './blog//post.md')).toBe(
      join(root, 'blog/post.md'),
    )
  })

  it.each(['note.md', 'note.mdx', 'data.json', 'data.yml', 'data.yaml'])(
    'allows the %s extension',
    (name) => {
      expect(assertSafeDocumentPath(root, name)).toBe(join(root, name))
    },
  )

  it.each([
    ['parent traversal', '../outside.md'],
    ['nested traversal', 'blog/../../outside.md'],
    ['traversal with a backslash', 'blog\\..\\..\\outside.md'],
    ['absolute path', '/etc/passwd.md'],
    ['Windows drive path', 'C:\\temp\\outside.md'],
    ['null byte', 'blog/post\0.md'],
    ['disallowed extension', 'blog/post.txt'],
    ['missing extension', 'blog/post'],
    ['empty path', ''],
    ['dot only', '.'],
  ])('rejects %s', (_label, path) => {
    expect(() => assertSafeDocumentPath(root, path)).toThrow(UnsafePathError)
  })

  it.each([undefined, null, 42, {}])('rejects non-string input %s', (input) => {
    expect(() => assertSafeDocumentPath(root, input)).toThrow(UnsafePathError)
  })

  it('rejects a path that escapes through a symlink', () => {
    symlinkSync(outside, join(root, 'link'))
    expect(() => assertSafeDocumentPath(root, 'link/escaped.md')).toThrow(
      UnsafePathError,
    )
  })

  it('allows a symlink that stays inside the content directory', () => {
    writeFileSync(join(root, 'blog', 'real.md'), '# Real')
    symlinkSync(join(root, 'blog', 'real.md'), join(root, 'alias.md'))
    expect(assertSafeDocumentPath(root, 'alias.md')).toBe(join(root, 'alias.md'))
  })
})

describe('media paths', () => {
  it('normalises a path without touching the filesystem', () => {
    expect(normalizeMediaPath('./photos//cat.PNG')).toBe('photos/cat.PNG')
    expect(normalizeMediaPath('photos\\cat.png')).toBe('photos/cat.png')
  })

  it.each([
    ['parent traversal', '../cat.png'],
    ['absolute path', '/etc/passwd.png'],
    ['null byte', 'cat\0.png'],
    ['disallowed extension', 'cat.exe'],
    ['missing extension', 'png'],
    ['empty path', ''],
  ])('rejects %s', (_label, path) => {
    expect(() => normalizeMediaPath(path)).toThrow(UnsafePathError)
  })

  it('resolves a media path inside a directory', () => {
    expect(assertSafeMediaPath(root, 'photos/cat.png')).toBe(
      join(root, 'photos/cat.png'),
    )
  })

  it('rejects a media path that escapes through a symlink', () => {
    symlinkSync(outside, join(root, 'media-link'))
    expect(() => assertSafeMediaPath(root, 'media-link/cat.png')).toThrow(
      UnsafePathError,
    )
  })
})

describe('normalizeMediaDirectory / assertSafeMediaDirectory', () => {
  it('normalises nested folders and slugifies spaces to hyphens', () => {
    expect(normalizeMediaDirectory('naming folder')).toBe('naming-folder')
    expect(normalizeMediaDirectory('  Blog / 2026 Hero! \\ Café/ ')).toBe(
      'blog/2026-hero/cafe',
    )
  })

  it.each([
    ['traversal', '../escape'],
    ['absolute path', '/etc/passwd'],
    ['hidden folder', '.git/hooks'],
    ['null byte', 'blog\0/hero'],
    ['empty path', '   ///  '],
    ['symbols only', '---'],
  ])('rejects %s', (_label, dir) => {
    expect(() => normalizeMediaDirectory(dir)).toThrow(UnsafePathError)
  })

  it('resolves a safe directory and rejects symlink escapes', () => {
    expect(assertSafeMediaDirectory(root, 'blog/images')).toBe(
      join(root, 'blog/images'),
    )
    symlinkSync(outside, join(root, 'dir-link'))
    expect(() => assertSafeMediaDirectory(root, 'dir-link/nested')).toThrow(
      UnsafePathError,
    )
  })

  it('validates existing folder names without altering spaces while blocking traversal', () => {
    expect(normalizeExistingMediaDirectory('naming folder/sub/')).toBe('naming folder/sub')
    expect(assertSafeExistingMediaDirectory(root, 'naming folder')).toBe(
      join(root, 'naming folder'),
    )
    expect(() => normalizeExistingMediaDirectory('/naming folder/')).toThrow(
      UnsafePathError,
    )
    expect(() => normalizeExistingMediaDirectory('../escape')).toThrow(
      UnsafePathError,
    )
    expect(() => normalizeExistingMediaDirectory('.git')).toThrow(UnsafePathError)
  })
})
