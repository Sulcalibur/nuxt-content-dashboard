import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  findMediaReferences,
  listContentDocumentMetas,
  listContentDocuments,
  replaceMediaReferences,
  searchContentDocuments,
} from '../src/runtime/server/utils/documents'
import {
  commitContentChange,
  contentFileHistory,
  contentFileRevision,
} from '../src/runtime/server/utils/git'
import { contentVersion } from '../src/runtime/server/utils/version'

function contentDir(): string {
  const root = mkdtempSync(join(tmpdir(), 'content-dashboard-content-'))
  mkdirSync(join(root, 'blog'), { recursive: true })
  writeFileSync(join(root, 'blog', 'hello.md'), '# Hello\n\nA small world.\n')
  writeFileSync(join(root, 'blog', 'other.md'), 'Nothing to see.\n')
  writeFileSync(join(root, 'blog', 'photo.png'), Buffer.from([0x89, 0x50]))
  return root
}

describe('content documents', () => {
  it('lists editable documents only', async () => {
    const root = contentDir()
    await expect(listContentDocuments(root)).resolves.toEqual([
      'blog/hello.md',
      'blog/other.md',
    ])
  })

  it('searches content case-insensitively with line numbers', async () => {
    const root = contentDir()
    const matches = await searchContentDocuments(root, 'SMALL')
    expect(matches).toEqual([
      { path: 'blog/hello.md', line: 3, text: 'A small world.' },
    ])
  })

  it('returns no matches for a blank query result', async () => {
    const root = contentDir()
    await expect(searchContentDocuments(root, 'missing')).resolves.toEqual([])
  })
})

describe('content version', () => {
  it('is stable for equal content and differs otherwise', () => {
    expect(contentVersion('same')).toBe(contentVersion('same'))
    expect(contentVersion('same')).not.toBe(contentVersion('changed'))
  })
})

describe('git history', () => {
  function repository(): string {
    const root = contentDir()
    const run = (...args: string[]) =>
      execFileSync('git', args, { cwd: root, encoding: 'utf8' })
    run('init', '-q')
    run('config', 'user.email', 'test@example.com')
    run('config', 'user.name', 'Test')
    run('add', '.')
    run('commit', '-q', '-m', 'first commit')
    return root
  }

  it('returns the commits touching a file', async () => {
    const root = repository()
    const history = await contentFileHistory({ contentDir: root, filePath: join(root, 'blog', 'hello.md') })
    expect(history).toHaveLength(1)
    expect(history?.[0]?.message).toBe('first commit')
    expect(history?.[0]?.author).toBe('Test')
  })

  it('reads a file at a revision and refuses refs', async () => {
    const root = repository()
    const filePath = join(root, 'blog', 'hello.md')
    const history = await contentFileHistory({ contentDir: root, filePath })
    const commit = history?.[0]?.commit ?? ''
    await expect(contentFileRevision({ contentDir: root, filePath, commit })).resolves.toContain('# Hello')
    await expect(contentFileRevision({ contentDir: root, filePath, commit: 'HEAD' })).resolves.toBeNull()
  })

  it('returns null outside a repository', async () => {
    const root = contentDir()
    await expect(contentFileHistory({ contentDir: root, filePath: join(root, 'blog', 'hello.md') })).resolves.toBeNull()
  })

  it('commits as the given author without changing the repository config', async () => {
    const root = repository()
    const filePath = join(root, 'blog', 'hello.md')
    writeFileSync(filePath, '# Hello again\n')

    const result = await commitContentChange({
      contentDir: root,
      filePath,
      message: 'content: update blog/hello.md',
      gitPush: false,
      author: { name: 'Ada', email: 'ada@example.com' },
    })

    expect(result.committed).toBe(true)
    const run = (...args: string[]) =>
      execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
    expect(run('log', '-1', '--format=%an <%ae>')).toBe('Ada <ada@example.com>')
    expect(run('log', '-1', '--format=%s')).toBe('content: update blog/hello.md')
    expect(run('config', 'user.name')).toBe('Test')
  })

  it('extracts lightweight metadata for Markdown and JSON documents', async () => {
    const root = contentDir()
    writeFileSync(
      join(root, 'blog', 'hello.md'),
      '---\ntitle: Hello Post\ndescription: A summary\ndate: 2026-12-17\ndraft: true\ncover: /uploads/hero.png\n---\n\nBody\n',
    )
    writeFileSync(
      join(root, 'blog', 'cat.json'),
      JSON.stringify({ name: 'Design', description: 'UI work' }),
    )

    const metas = await listContentDocumentMetas(root)
    expect(metas).toContainEqual({
      path: 'blog/hello.md',
      title: 'Hello Post',
      description: 'A summary',
      date: '2026-12-17',
      draft: true,
      image: '/uploads/hero.png',
    })
    expect(metas).toContainEqual({
      path: 'blog/cat.json',
      title: 'Design',
      description: 'UI work',
    })
  })

  it('finds documents referencing a media asset URL or path', async () => {
    const root = contentDir()
    writeFileSync(
      join(root, 'blog', 'hello.md'),
      '---\ncover: /uploads/photos/test.png\n---\n\n![Photo](/uploads/photos/test.png)\n',
    )
    const refs = await findMediaReferences(root, ['/uploads/photos/test.png', 'photos/test.png'])
    expect(refs).toEqual(['blog/hello.md'])
  })

  it('replaces media URLs across matching documents and returns updated paths', async () => {
    const root = contentDir()
    writeFileSync(
      join(root, 'blog', 'hello.md'),
      '---\ncover: /uploads/old.png\n---\n\n![Photo](/uploads/old.png)\n',
    )
    const updated = await replaceMediaReferences(root, '/uploads/old.png', '/uploads/blog/old.png')
    expect(updated).toEqual(['blog/hello.md'])
    expect(readFileSync(join(root, 'blog', 'hello.md'), 'utf8')).toBe(
      '---\ncover: /uploads/blog/old.png\n---\n\n![Photo](/uploads/blog/old.png)\n',
    )
  })
})
