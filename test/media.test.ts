import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mediaCredentialEnvNames } from '../src/runtime/server/utils/media-config'
import type {
  ResolvedMediaLocalDestination,
  ResolvedMediaOptions,
  ResolvedMediaS3Destination,
} from '../src/runtime/server/utils/media-config'
import {
  createMediaDirectory,
  deleteMedia,
  deleteMediaDirectory,
  listMedia,
  mediaDestinationInfos,
  mediaExists,
  moveMedia,
  renameMediaDirectory,
  resetMediaClients,
  resolveMediaDestination,
  safeMediaDirectory,
  safeMediaPath,
  uploadMedia,
} from '../src/runtime/server/utils/media'

// The S3 driver is exercised against a fake AWS SDK: the commands become
// plain objects and `send` is scripted per test. The real SDK is never loaded.
const { send } = vi.hoisted(() => ({ send: vi.fn() }))

vi.mock('@aws-sdk/client-s3', () => {
  const command = (type: string) =>
    class {
      readonly type = type
      constructor(public input: Record<string, unknown>) {}
    }
  return {
    S3Client: class {
      send = send
      constructor(public config: Record<string, unknown>) {}
    },
    ListObjectsV2Command: command('list'),
    PutObjectCommand: command('put'),
    CopyObjectCommand: command('copy'),
    DeleteObjectCommand: command('delete'),
    HeadObjectCommand: command('head'),
  }
})

function localDestination(dir: string): ResolvedMediaLocalDestination {
  return {
    id: 'uploads',
    label: 'Uploads',
    driver: 'local',
    dir,
    publicPath: '/uploads',
    git: true,
  }
}

function s3Destination(
  overrides: Partial<ResolvedMediaS3Destination> = {},
): ResolvedMediaS3Destination {
  return {
    id: 'r2',
    label: 'Cloudflare R2',
    driver: 's3',
    bucket: 'site-media',
    prefix: 'images',
    endpoint: 'https://account.r2.cloudflarestorage.com',
    region: 'auto',
    publicUrl: 'https://media.example.com',
    ...overrides,
  }
}

function options(
  ...destinations: ResolvedMediaOptions['destinations']
): ResolvedMediaOptions {
  return { destinations, maxSize: 1024, svg: 'block' }
}

beforeEach(() => {
  send.mockReset()
  resetMediaClients()
  vi.stubEnv('NUXT_CONTENT_DASHBOARD_MEDIA_R2_ACCESS_KEY_ID', 'key-id')
  vi.stubEnv('NUXT_CONTENT_DASHBOARD_MEDIA_R2_SECRET_ACCESS_KEY', 'secret')
})

describe('resolveMediaDestination', () => {
  const first = localDestination('/tmp/first')
  const second = s3Destination()

  it('uses the first destination when none is chosen', () => {
    expect(resolveMediaDestination(options(first, second))).toBe(first)
    expect(resolveMediaDestination(options(first, second), '')).toBe(first)
  })

  it('finds a destination by id', () => {
    expect(resolveMediaDestination(options(first, second), 'r2')).toBe(second)
  })

  it('rejects an unknown id with a 400', () => {
    expect(() =>
      resolveMediaDestination(options(first), 'nope'),
    ).toThrowError(expect.objectContaining({ statusCode: 400 }))
  })

  it('rejects a repeated query parameter with a 400', () => {
    expect(() =>
      resolveMediaDestination(options(first), ['uploads', 'uploads']),
    ).toThrowError(expect.objectContaining({ statusCode: 400 }))
  })

  it('reports missing configuration with a 500', () => {
    expect(() => resolveMediaDestination(options())).toThrowError(
      expect.objectContaining({ statusCode: 500 }),
    )
  })
})

describe('mediaDestinationInfos', () => {
  it('marks the first destination as the default', () => {
    expect(
      mediaDestinationInfos(options(localDestination('/tmp/a'), s3Destination())),
    ).toEqual([
      { id: 'uploads', label: 'Uploads', driver: 'local', default: true },
      { id: 'r2', label: 'Cloudflare R2', driver: 's3', default: false },
    ])
  })
})

describe('local media destination', () => {
  function directory(): string {
    const root = mkdtempSync(join(tmpdir(), 'content-dashboard-media-'))
    mkdirSync(join(root, 'photos'), { recursive: true })
    writeFileSync(join(root, 'photos', 'cat.png'), Buffer.from([1, 2, 3]))
    writeFileSync(join(root, 'photos', 'notes.txt'), 'not media')
    writeFileSync(join(root, 'root.jpg'), Buffer.from([4]))
    return root
  }

  it('lists media files with their public URL and size', async () => {
    const listing = await listMedia(localDestination(directory()))
    expect(listing.truncated).toBe(false)
    expect(listing.directories).toEqual(['photos'])
    expect(listing.media).toEqual([
      expect.objectContaining({
        path: 'photos/cat.png',
        url: '/uploads/photos/cat.png',
        size: 3,
      }),
      expect.objectContaining({ path: 'root.jpg', url: '/uploads/root.jpg' }),
    ])
  })

  it('lists nothing when the directory does not exist', async () => {
    const listing = await listMedia(
      localDestination(join(tmpdir(), 'content-dashboard-missing-dir')),
    )
    expect(listing.media).toEqual([])
  })

  it('uploads into a new folder, then finds and deletes the file', async () => {
    const destination = localDestination(directory())

    const uploaded = await uploadMedia(destination, {
      path: 'new folder/dog.webp',
      data: new Uint8Array([9, 9]),
    })
    expect(uploaded).toMatchObject({
      path: 'new folder/dog.webp',
      url: '/uploads/new%20folder/dog.webp',
      size: 2,
    })
    await expect(mediaExists(destination, 'new folder/dog.webp')).resolves.toBe(
      true,
    )

    await deleteMedia(destination, 'new folder/dog.webp')
    await expect(mediaExists(destination, 'new folder/dog.webp')).resolves.toBe(
      false,
    )
  })

  it('rejects a path that leaves the directory with a 403', () => {
    const destination = localDestination(directory())
    for (const path of ['../escape.png', '/etc/passwd.png', 'cat.exe', '']) {
      expect(() => safeMediaPath(destination, path)).toThrowError(
        expect.objectContaining({ statusCode: 403 }),
      )
    }
  })

  it('creates nested local folders, slugifies spaces, and lists them even when empty', async () => {
    const destination = localDestination(directory())
    await expect(createMediaDirectory(destination, 'Naming Folder/2026 Hero')).resolves.toBe(
      'naming-folder/2026-hero',
    )

    const listing = await listMedia(destination)
    expect(listing.directories).toEqual([
      'naming-folder',
      'naming-folder/2026-hero',
      'photos',
    ])
    expect(() => safeMediaDirectory(destination, '../escape')).toThrowError(
      expect.objectContaining({ statusCode: 403 }),
    )
  })

  it('moves a local media file into a folder and updates its URL', async () => {
    const destination = localDestination(directory())
    const moved = await moveMedia(destination, 'root.jpg', 'photos/moved/root.jpg')
    expect(moved).toMatchObject({
      path: 'photos/moved/root.jpg',
      url: '/uploads/photos/moved/root.jpg',
      size: 1,
    })
    await expect(mediaExists(destination, 'root.jpg')).resolves.toBe(false)
    await expect(mediaExists(destination, 'photos/moved/root.jpg')).resolves.toBe(
      true,
    )
  })

  it('deletes empty folders, blocks deleting non-empty folders, and renames folders with slugification', async () => {
    const destination = localDestination(directory())
    await createMediaDirectory(destination, 'empty-dir')
    await expect(deleteMediaDirectory(destination, 'empty-dir')).resolves.toBe('empty-dir')
    await expect(deleteMediaDirectory(destination, 'photos')).rejects.toThrowError(
      expect.objectContaining({ statusCode: 409 }),
    )

    mkdirSync(join(destination.dir, 'naming folder'), { recursive: true })
    await expect(
      renameMediaDirectory(destination, 'naming folder', 'Renamed Folder'),
    ).resolves.toEqual({ from: 'naming folder', to: 'renamed-folder' })
    const listing = await listMedia(destination)
    expect(listing.directories).toContain('renamed-folder')
    expect(listing.directories).not.toContain('naming folder')
  })

  it('rejects a path that escapes through a symlink with a 403', () => {
    const root = directory()
    const outside = mkdtempSync(join(tmpdir(), 'content-dashboard-outside-'))
    symlinkSync(outside, join(root, 'link'))
    expect(() =>
      safeMediaPath(localDestination(root), 'link/escaped.png'),
    ).toThrowError(expect.objectContaining({ statusCode: 403 }))
  })
})

describe('s3 media destination', () => {
  it('reads its credentials from the environment', async () => {
    send.mockResolvedValue({ Contents: [] })
    await listMedia(s3Destination())

    const client = send.mock.contexts[0] as unknown as {
      config: Record<string, unknown>
    }
    expect(client.config).toMatchObject({
      region: 'auto',
      endpoint: 'https://account.r2.cloudflarestorage.com',
      credentials: { accessKeyId: 'key-id', secretAccessKey: 'secret' },
    })
  })

  it('reports missing credentials with a 500 that names the variables', async () => {
    vi.stubEnv('NUXT_CONTENT_DASHBOARD_MEDIA_R2_ACCESS_KEY_ID', '')
    vi.stubEnv('NUXT_CONTENT_DASHBOARD_MEDIA_R2_SECRET_ACCESS_KEY', '')
    const env = mediaCredentialEnvNames('r2')

    await expect(listMedia(s3Destination())).rejects.toThrowError(
      expect.objectContaining({
        statusCode: 500,
        message: expect.stringContaining(env.accessKeyId),
      }),
    )
  })

  it('lists objects under the prefix, with prefixed URLs, across pages', async () => {
    send
      .mockResolvedValueOnce({
        Contents: [
          { Key: 'images/photos/cat.png', Size: 12, LastModified: new Date(0) },
          { Key: 'images/photos/', Size: 0 },
          { Key: 'images/notes.txt', Size: 3 },
          { Key: 'images/root.jpg', Size: 5 },
        ],
        IsTruncated: true,
        NextContinuationToken: 'page-2',
      })
      .mockResolvedValueOnce({
        Contents: [{ Key: 'images/dog.webp', Size: 7 }],
        IsTruncated: false,
      })

    const listing = await listMedia(s3Destination())

    expect(send.mock.calls[0]?.[0]).toMatchObject({
      type: 'list',
      input: { Bucket: 'site-media', Prefix: 'images/', ContinuationToken: undefined },
    })
    expect(send.mock.calls[1]?.[0]).toMatchObject({
      input: { ContinuationToken: 'page-2' },
    })
    expect(listing.truncated).toBe(false)
    expect(listing.directories).toEqual(['photos'])
    expect(listing.media).toEqual([
      {
        path: 'dog.webp',
        url: 'https://media.example.com/images/dog.webp',
        size: 7,
        modified: null,
      },
      {
        path: 'photos/cat.png',
        url: 'https://media.example.com/images/photos/cat.png',
        size: 12,
        modified: '1970-01-01T00:00:00.000Z',
      },
      {
        path: 'root.jpg',
        url: 'https://media.example.com/images/root.jpg',
        size: 5,
        modified: null,
      },
    ])
  })

  it('stops after ten pages and says the listing is truncated', async () => {
    send.mockResolvedValue({
      Contents: [],
      IsTruncated: true,
      NextContinuationToken: 'next',
    })
    const listing = await listMedia(s3Destination())
    expect(send).toHaveBeenCalledTimes(10)
    expect(listing.truncated).toBe(true)
  })

  it('uploads with a content type and a prefixed key', async () => {
    send.mockResolvedValue({})
    const uploaded = await uploadMedia(s3Destination(), {
      path: 'photos/cat.png',
      data: new Uint8Array([1, 2, 3, 4]),
    })

    expect(send.mock.calls[0]?.[0]).toMatchObject({
      type: 'put',
      input: {
        Bucket: 'site-media',
        Key: 'images/photos/cat.png',
        ContentType: 'image/png',
        CacheControl: expect.stringContaining('max-age='),
      },
    })
    expect(uploaded).toMatchObject({
      path: 'photos/cat.png',
      url: 'https://media.example.com/images/photos/cat.png',
      size: 4,
    })
  })

  it('deletes the prefixed key', async () => {
    send.mockResolvedValue({})
    await deleteMedia(s3Destination(), 'photos/cat.png')
    expect(send.mock.calls[0]?.[0]).toMatchObject({
      type: 'delete',
      input: { Bucket: 'site-media', Key: 'images/photos/cat.png' },
    })
  })

  it('treats a missing object as absent and other failures as a 502', async () => {
    send.mockRejectedValueOnce({ $metadata: { httpStatusCode: 404 } })
    await expect(mediaExists(s3Destination(), 'gone.png')).resolves.toBe(false)

    send.mockRejectedValueOnce({ name: 'AccessDenied', message: 'nope' })
    await expect(mediaExists(s3Destination(), 'cat.png')).rejects.toThrowError(
      expect.objectContaining({ statusCode: 502 }),
    )
  })

  it('creates folder marker objects in S3/R2', async () => {
    send.mockResolvedValue({})
    await expect(createMediaDirectory(s3Destination(), 'blog/2026')).resolves.toBe(
      'blog/2026',
    )
    expect(send.mock.calls[0]?.[0]).toMatchObject({
      type: 'put',
      input: {
        Bucket: 'site-media',
        Key: 'images/blog/2026/',
        ContentType: 'application/x-directory',
      },
    })
  })

  it('moves an S3/R2 object via copy then delete', async () => {
    send.mockResolvedValue({})
    const moved = await moveMedia(
      s3Destination(),
      'photos/cat.png',
      'blog/cat.png',
    )
    expect(moved).toMatchObject({
      path: 'blog/cat.png',
      url: 'https://media.example.com/images/blog/cat.png',
    })
    expect(send.mock.calls[0]?.[0]).toMatchObject({
      type: 'copy',
      input: {
        Bucket: 'site-media',
        CopySource: 'site-media/images/photos/cat.png',
        Key: 'images/blog/cat.png',
      },
    })
    expect(send.mock.calls[1]?.[0]).toMatchObject({
      type: 'delete',
      input: {
        Bucket: 'site-media',
        Key: 'images/photos/cat.png',
      },
    })
  })

  it('renames S3/R2 folders by copying and deleting prefixed objects', async () => {
    send
      .mockResolvedValueOnce({
        Contents: [{ Key: 'images/naming folder/cat.png' }],
        IsTruncated: false,
      })
      .mockResolvedValue({})

    await expect(
      renameMediaDirectory(s3Destination(), 'naming folder', 'Clean Folder'),
    ).resolves.toEqual({ from: 'naming folder', to: 'clean-folder' })

    expect(send.mock.calls[1]?.[0]).toMatchObject({
      type: 'copy',
      input: {
        Bucket: 'site-media',
        CopySource: 'site-media/images/naming%20folder/cat.png',
        Key: 'images/clean-folder/cat.png',
      },
    })
    expect(send.mock.calls[2]?.[0]).toMatchObject({
      type: 'delete',
      input: {
        Bucket: 'site-media',
        Key: 'images/naming folder/cat.png',
      },
    })
  })

  it('validates keys without touching the filesystem', () => {
    expect(safeMediaPath(s3Destination(), './photos//cat.png')).toBe(
      'photos/cat.png',
    )
    expect(() => safeMediaPath(s3Destination(), '../cat.png')).toThrowError(
      expect.objectContaining({ statusCode: 400 }),
    )
  })
})
