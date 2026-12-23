import { describe, expect, it } from 'vitest'
import { resolveContentRepositoryOptions } from '../src/runtime/server/utils/repository-config'

describe('content repository configuration', () => {
  it('keeps the local filesystem as the default', () => {
    expect(resolveContentRepositoryOptions(undefined, 'content')).toEqual({
      driver: 'filesystem',
    })
  })

  it('resolves a GitHub repository with safe defaults', () => {
    expect(
      resolveContentRepositoryOptions(
        {
          driver: 'github',
          owner: 'acme',
          repository: 'site',
        },
        'content',
      ),
    ).toEqual({
      driver: 'github',
      owner: 'acme',
      repository: 'site',
      branch: 'main',
      contentPath: 'content',
    })
  })

  it('rejects an incomplete GitHub repository', () => {
    expect(() =>
      resolveContentRepositoryOptions({ driver: 'github', owner: 'acme' }, 'content'),
    ).toThrow('contentDashboard.repository.repository is required')
  })
})
