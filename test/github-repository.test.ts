import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createGitHubRepository,
  type GitHubRepositoryOptions,
} from '../src/runtime/server/utils/github-repository'

const options: GitHubRepositoryOptions = {
  driver: 'github',
  owner: 'acme',
  repository: 'site',
  branch: 'main',
  contentPath: 'content',
  token: 'github-token',
  apiUrl: 'https://api.github.test',
}

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function encoded(source: string): string {
  const bytes = new TextEncoder().encode(source)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

afterEach(() => vi.unstubAllGlobals())

describe('GitHub content repository', () => {
  it('lists only editable files below the configured content path', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      response({
        tree: [
          { path: 'content/blog/hello.md', type: 'blob', sha: 'sha-md' },
          { path: 'content/data/site.json', type: 'blob', sha: 'sha-json' },
          { path: 'content/images/hero.png', type: 'blob', sha: 'sha-png' },
          { path: 'public/robots.txt', type: 'blob', sha: 'sha-txt' },
        ],
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const repository = createGitHubRepository(options)

    await expect(repository.listDocuments()).resolves.toEqual([
      { path: 'blog/hello.md', sha: 'sha-md' },
      { path: 'data/site.json', sha: 'sha-json' },
    ])
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.github.test/repos/acme/site/git/trees/main?recursive=1',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer github-token',
        }),
      }),
    )
  })

  it('reads UTF-8 document content from the Contents API', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      response({
        path: 'content/blog/hello.md',
        sha: 'sha-md',
        encoding: 'base64',
        content: `${encoded('# Hello\n\nCafé\n')}\n`,
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const repository = createGitHubRepository(options)

    await expect(repository.readDocument('blog/hello.md')).resolves.toEqual({
      path: 'blog/hello.md',
      sha: 'sha-md',
      content: '# Hello\n\nCafé\n',
    })
  })

  it('creates or updates a document as a GitHub commit', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        response({
          path: 'content/blog/hello.md',
          sha: 'old-sha',
          encoding: 'base64',
          content: `${encoded('old')}\n`,
        }),
      )
      .mockResolvedValueOnce(
        response({
          commit: { sha: 'new-commit-sha' },
        }, 201),
      )
    vi.stubGlobal('fetch', fetchMock)

    const repository = createGitHubRepository(options)

    await expect(
      repository.writeDocument({
        path: 'blog/hello.md',
        content: 'new',
        message: 'content: update blog/hello.md',
      }),
    ).resolves.toMatchObject({ commit: 'new-commit-sha' })

    const request = fetchMock.mock.calls[1]
    expect(request?.[0]).toBe(
      'https://api.github.test/repos/acme/site/contents/content/blog/hello.md',
    )
    expect(JSON.parse(String(request?.[1]?.body))).toMatchObject({
      message: 'content: update blog/hello.md',
      branch: 'main',
      sha: 'old-sha',
      content: encoded('new'),
    })
  })

  it('deletes a document using its current blob SHA', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        response({
          path: 'content/blog/hello.md',
          sha: 'old-sha',
          encoding: 'base64',
          content: `${encoded('old')}\n`,
        }),
      )
      .mockResolvedValueOnce(response({ commit: { sha: 'delete-sha' } }, 200))
    vi.stubGlobal('fetch', fetchMock)

    const repository = createGitHubRepository(options)

    await expect(
      repository.deleteDocument({
        path: 'blog/hello.md',
        message: 'content: delete blog/hello.md',
      }),
    ).resolves.toMatchObject({ commit: 'delete-sha' })

    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      message: 'content: delete blog/hello.md',
      branch: 'main',
      sha: 'old-sha',
    })
  })

  it('turns GitHub failures into useful errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(response({ message: 'Bad credentials' }, 401)),
    )

    const repository = createGitHubRepository(options)

    await expect(repository.listDocuments()).rejects.toThrow(
      'GitHub API request failed (401): Bad credentials',
    )
  })
})
