import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  checkContentReferences,
  findContentReferences,
  isSvgPath,
} from '../src/runtime/server/utils/links'
import type { ResolvedMediaLocalDestination } from '../src/runtime/server/utils/media-config'

describe('findContentReferences', () => {
  it('finds Markdown links and images with their lines', () => {
    const references = findContentReferences(
      'A [link](/blog/post) and an ![image](/uploads/a.png "title").\n\n[other](./near.md)\n',
    )
    expect(references).toEqual([
      { line: 1, kind: 'link', target: '/blog/post' },
      { line: 1, kind: 'image', target: '/uploads/a.png' },
      { line: 3, kind: 'link', target: './near.md' },
    ])
  })

  it('finds src and href attributes', () => {
    expect(
      findContentReferences('::card{image="/uploads/b.png"}\n<a href="/about">About</a>\n'),
    ).toEqual([
      { line: 1, kind: 'image', target: '/uploads/b.png' },
      { line: 2, kind: 'link', target: '/about' },
    ])
  })

  it('finds image fields in the frontmatter', () => {
    expect(findContentReferences('---\ntitle: T\ncover: /uploads/c.png\n---\n\nBody.\n')).toEqual([
      { line: 3, kind: 'image', target: '/uploads/c.png' },
    ])
  })

  it('leaves out external targets and fenced code', () => {
    const references = findContentReferences(
      '[site](https://example.com) [mail](mailto:a@b.c) [proto](//cdn.example.com)\n\n```md\n[inside](/nope)\n```\n',
    )
    expect(references).toEqual([])
  })
})

describe('checkContentReferences', () => {
  function fixture() {
    const root = mkdtempSync(join(tmpdir(), 'content-dashboard-links-'))
    const contentDir = join(root, 'content')
    const uploads = join(root, 'public', 'uploads')
    mkdirSync(join(contentDir, 'blog'), { recursive: true })
    mkdirSync(join(contentDir, 'about'), { recursive: true })
    mkdirSync(uploads, { recursive: true })
    writeFileSync(join(contentDir, 'blog', 'post.md'), '# Post\n')
    writeFileSync(join(contentDir, 'about', 'index.md'), '# About\n')
    writeFileSync(join(contentDir, 'index.md'), '# Home\n')
    writeFileSync(join(uploads, 'a.png'), 'x')
    const destination: ResolvedMediaLocalDestination = {
      id: 'uploads',
      label: 'Uploads',
      driver: 'local',
      dir: uploads,
      publicPath: '/uploads',
      git: true,
    }
    return { contentDir, destination }
  }

  function check(content: string, path = 'blog/post.md') {
    const { contentDir, destination } = fixture()
    return checkContentReferences({
      content,
      path,
      contentDir,
      destinations: [destination],
    })
  }

  it('resolves documents by route, index documents and relative links', async () => {
    await expect(
      check(
        '[post](/blog/post) [about](/about) [home](/) [self](./post) [query](/blog/post?x=1#top)\n',
      ),
    ).resolves.toEqual([])
  })

  it('resolves a route that is a directory of documents', async () => {
    // `/blog` has no index document, but an app page can list its posts.
    await expect(check('[blog](/blog)\n')).resolves.toEqual([])
  })

  it('reports a route that is an empty directory', async () => {
    const { contentDir, destination } = fixture()
    mkdirSync(join(contentDir, 'empty'))
    await expect(
      checkContentReferences({
        content: '[empty](/empty)\n',
        path: 'blog/post.md',
        contentDir,
        destinations: [destination],
      }),
    ).resolves.toEqual([
      {
        line: 1,
        kind: 'link',
        target: '/empty',
        message: 'link /empty has no document',
      },
    ])
  })

  it('reports a link with no document', async () => {
    await expect(check('Line one.\n\n[gone](/blog/missing)\n')).resolves.toEqual([
      {
        line: 3,
        kind: 'link',
        target: '/blog/missing',
        message: 'link /blog/missing has no document',
      },
    ])
  })

  it('reports an image that is not in the media library', async () => {
    await expect(check('![there](/uploads/a.png)\n![gone](/uploads/b.png)\n')).resolves.toEqual([
      {
        line: 2,
        kind: 'image',
        target: '/uploads/b.png',
        message: 'image /uploads/b.png is not in the media library',
      },
    ])
  })

  it('leaves images outside the configured destinations alone', async () => {
    await expect(check('![other](/images/x.png)\n')).resolves.toEqual([])
  })

  it('does not follow a relative link out of the content directory', async () => {
    await expect(check('[up](../../etc/passwd)\n')).resolves.toEqual([])
  })
})

describe('isSvgPath', () => {
  it('recognises SVG files whatever the case', () => {
    expect(isSvgPath('logo.svg')).toBe(true)
    expect(isSvgPath('Logo.SVG')).toBe(true)
    expect(isSvgPath('logo.png')).toBe(false)
    expect(isSvgPath('svg')).toBe(false)
  })
})
