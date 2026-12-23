import { mkdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { createError } from 'h3'
import type { S3Client } from '@aws-sdk/client-s3'
import { toContentPath } from './documents'
import { contentDirectories, contentFiles } from './fs'
import {
  MEDIA_EXTENSIONS,
  UnsafePathError,
  assertSafeExistingMediaDirectory,
  assertSafeMediaDirectory,
  assertSafeMediaPath,
  normalizeExistingMediaDirectory,
  normalizeMediaDirectory,
  normalizeMediaPath,
} from './path-safety'
import { mediaContentType, mediaPublicUrl } from './media-path'
import {
  mediaCredentialEnvNames,
  type MediaDestinationInfo,
  type ResolvedMediaDestination,
  type ResolvedMediaLocalDestination,
  type ResolvedMediaOptions,
  type ResolvedMediaS3Destination,
} from './media-config'

/** A file in a media destination, as the API and the editor see it. */
export interface MediaFile {
  /** Path inside the destination, with forward slashes. */
  path: string
  /** Public URL to use in Markdown. */
  url: string
  size: number
  /** ISO timestamp of the last change, when the driver reports one. */
  modified: string | null
}

export interface MediaListing {
  media: MediaFile[]
  /** Sorted relative folder paths inside the destination. */
  directories: string[]
  /** The listing stopped before the end (large buckets). */
  truncated: boolean
}

/** ListObjectsV2 pages read per request; ten pages are 10,000 objects. */
const S3_MAX_PAGES = 10

/** Uploaded names are never reused, so a day of caching is safe. */
const S3_CACHE_CONTROL = 'public, max-age=86400'

const s3Clients = new Map<string, S3Client>()

/** Test helper: forget cached S3 clients. */
export function resetMediaClients(): void {
  s3Clients.clear()
}

/** The destinations as the editor lists them. */
export function mediaDestinationInfos(
  media: ResolvedMediaOptions,
): MediaDestinationInfo[] {
  return (media?.destinations ?? []).map((destination, index) => ({
    id: destination.id,
    label: destination.label,
    driver: destination.driver,
    default: index === 0,
  }))
}

/** The chosen destination, or the default when none is given. */
export function resolveMediaDestination(
  media: ResolvedMediaOptions,
  id?: unknown,
): ResolvedMediaDestination {
  const destinations = media?.destinations ?? []
  if (!destinations.length) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Media is not configured',
      message: 'No media destination is configured for the content dashboard.',
    })
  }

  const wanted =
    id === undefined || id === null || id === '' ? destinations[0]!.id : id
  const destination =
    typeof wanted === 'string'
      ? destinations.find((entry) => entry.id === wanted)
      : undefined
  if (!destination) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: `Unknown media destination: ${String(wanted)}`,
    })
  }
  return destination
}

/**
 * Validates a client-supplied media path and returns it relative to the
 * destination. A path that leaves a local directory is a 403; a malformed
 * object-storage key is a 400.
 */
export function safeMediaPath(
  destination: ResolvedMediaDestination,
  input: unknown,
): string {
  try {
    return destination.driver === 'local'
      ? toContentPath(
          destination.dir,
          assertSafeMediaPath(destination.dir, input),
        )
      : normalizeMediaPath(input)
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error
    throw createError({
      statusCode: destination.driver === 'local' ? 403 : 400,
      statusMessage: destination.driver === 'local' ? 'Forbidden' : 'Bad Request',
      message: error.message,
    })
  }
}

/** Validates a client-supplied folder path relative to `destination`. */
export function safeMediaDirectory(
  destination: ResolvedMediaDestination,
  input: unknown,
): string {
  try {
    return destination.driver === 'local'
      ? toContentPath(
          destination.dir,
          assertSafeMediaDirectory(destination.dir, input),
        )
      : normalizeMediaDirectory(input)
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error
    throw createError({
      statusCode: destination.driver === 'local' ? 403 : 400,
      statusMessage: destination.driver === 'local' ? 'Forbidden' : 'Bad Request',
      message: error.message,
    })
  }
}

export function safeExistingMediaDirectory(
  destination: ResolvedMediaDestination,
  input: unknown,
): string {
  try {
    return destination.driver === 'local'
      ? toContentPath(
          destination.dir,
          assertSafeExistingMediaDirectory(destination.dir, input),
        )
      : normalizeExistingMediaDirectory(input)
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error
    throw createError({
      statusCode: destination.driver === 'local' ? 403 : 400,
      statusMessage: destination.driver === 'local' ? 'Forbidden' : 'Bad Request',
      message: error.message,
    })
  }
}

export function mediaUrlFor(
  destination: ResolvedMediaDestination,
  path: string,
): string {
  return destination.driver === 'local'
    ? mediaPublicUrl(destination.publicPath, path)
    : s3Url(destination, path)
}

export function createMediaDirectory(
  destination: ResolvedMediaDestination,
  directory: unknown,
): Promise<string> {
  const safeDir = safeMediaDirectory(destination, directory)
  return destination.driver === 'local'
    ? createLocalDirectory(destination, safeDir)
    : createS3Directory(destination, safeDir)
}

export async function deleteMediaDirectory(
  destination: ResolvedMediaDestination,
  directory: unknown,
): Promise<string> {
  const safeDir = safeExistingMediaDirectory(destination, directory)
  const listing = await listMedia(destination)
  const prefix = `${safeDir}/`
  if (listing.media.some((item) => item.path.startsWith(prefix))) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Conflict',
      message: 'Folder is not empty. Move or delete its files first.',
    })
  }
  if (destination.driver === 'local') {
    await rm(join(destination.dir, safeDir), { recursive: true, force: true })
    return safeDir
  }
  await deleteS3Directory(destination, safeDir)
  return safeDir
}

export async function renameMediaDirectory(
  destination: ResolvedMediaDestination,
  from: unknown,
  to: unknown,
): Promise<{ from: string; to: string }> {
  const fromDir = safeExistingMediaDirectory(destination, from)
  const toDir = safeMediaDirectory(destination, to)
  if (fromDir === toDir) return { from: fromDir, to: toDir }
  if (toDir.startsWith(`${fromDir}/`)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'Cannot move a folder inside itself.',
    })
  }
  if (destination.driver === 'local') {
    const fromAbs = join(destination.dir, fromDir)
    const toAbs = join(destination.dir, toDir)
    await mkdir(dirname(toAbs), { recursive: true })
    await rename(fromAbs, toAbs)
    return { from: fromDir, to: toDir }
  }
  await renameS3Directory(destination, fromDir, toDir)
  return { from: fromDir, to: toDir }
}

export function listMedia(
  destination: ResolvedMediaDestination,
): Promise<MediaListing> {
  return destination.driver === 'local'
    ? listLocal(destination)
    : listS3(destination)
}

export function mediaExists(
  destination: ResolvedMediaDestination,
  path: string,
): Promise<boolean> {
  return destination.driver === 'local'
    ? existsLocal(destination, path)
    : existsS3(destination, path)
}

export function uploadMedia(
  destination: ResolvedMediaDestination,
  input: { path: string; data: Uint8Array },
): Promise<MediaFile> {
  return destination.driver === 'local'
    ? uploadLocal(destination, input.path, input.data)
    : uploadS3(destination, input.path, input.data)
}

export function deleteMedia(
  destination: ResolvedMediaDestination,
  path: string,
): Promise<void> {
  return destination.driver === 'local'
    ? deleteLocal(destination, path)
    : deleteS3(destination, path)
}

export function moveMedia(
  destination: ResolvedMediaDestination,
  from: string,
  to: string,
): Promise<MediaFile> {
  return destination.driver === 'local'
    ? moveLocal(destination, from, to)
    : moveS3(destination, from, to)
}

export interface MediaConnectionTestResult {
  ok: boolean
  read: boolean
  write: boolean
  message: string
}

/**
 * Verifies that a media destination can both list objects (read) and store +
 * remove a tiny probe object (write), catching read-only tokens upfront.
 */
export async function testMediaDestination(
  destination: ResolvedMediaDestination,
): Promise<MediaConnectionTestResult> {
  if (destination.driver === 'local') {
    try {
      await mkdir(destination.dir, { recursive: true })
      const probe = join(destination.dir, `.ncd-probe-${Date.now()}`)
      await writeFile(probe, 'ok')
      await unlink(probe)
      return {
        ok: true,
        read: true,
        write: true,
        message: `Local folder "${destination.publicPath}" is readable and writable.`,
      }
    } catch (error) {
      return {
        ok: false,
        read: false,
        write: false,
        message: `Local folder check failed: ${(error as Error).message}`,
      }
    }
  }

  let client: S3Client
  try {
    client = await s3Client(destination)
  } catch (error) {
    return {
      ok: false,
      read: false,
      write: false,
      message: (error as Error).message,
    }
  }

  const { DeleteObjectCommand, ListObjectsV2Command, PutObjectCommand } =
    await import('@aws-sdk/client-s3')

  try {
    await client.send(
      new ListObjectsV2Command({
        Bucket: destination.bucket,
        Prefix: destination.prefix ? `${destination.prefix}/` : undefined,
        MaxKeys: 1,
      }),
    )
  } catch (error) {
    const failure = error as { name?: string; message?: string }
    return {
      ok: false,
      read: false,
      write: false,
      message: `Read failed: ${[failure.name, failure.message].filter(Boolean).join(': ')}`,
    }
  }

  const probeKey = s3Key(destination, `.ncd-probe-${Date.now()}.txt`)
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: destination.bucket,
        Key: probeKey,
        Body: new Uint8Array([111, 107]),
        ContentType: 'text/plain',
      }),
    )
    await client.send(
      new DeleteObjectCommand({
        Bucket: destination.bucket,
        Key: probeKey,
      }),
    )
    return {
      ok: true,
      read: true,
      write: true,
      message: `Connected to "${destination.bucket}" with Read & Write permissions.`,
    }
  } catch (error) {
    const failure = error as { name?: string; message?: string }
    const detail = [failure.name, failure.message].filter(Boolean).join(': ')
    return {
      ok: false,
      read: true,
      write: false,
      message: `Read succeeded, but Write failed (${detail}). Grant Object Read & Write permission to upload files.`,
    }
  }
}

/* --------------------------------- local --------------------------------- */

function localFile(
  destination: ResolvedMediaLocalDestination,
  path: string,
): string {
  return join(destination.dir, safeMediaPath(destination, path))
}

function sortMedia(media: MediaFile[]): MediaFile[] {
  return media.sort((a, b) => a.path.localeCompare(b.path))
}

function addDirectoryAndParents(directory: string, target: Set<string>): void {
  const parts = directory.split('/').filter(Boolean)
  for (let index = 1; index <= parts.length; index++) {
    target.add(parts.slice(0, index).join('/'))
  }
}

async function listLocal(
  destination: ResolvedMediaLocalDestination,
): Promise<MediaListing> {
  const [allFiles, allDirs] = await Promise.all([
    contentFiles(destination.dir),
    contentDirectories(destination.dir),
  ])
  const files = allFiles.filter((file) =>
    MEDIA_EXTENSIONS.has(extname(file).toLowerCase()),
  )
  const media = await Promise.all(
    files.map(async (file) => {
      const info = await stat(file)
      const path = toContentPath(destination.dir, file)
      return {
        path,
        url: mediaPublicUrl(destination.publicPath, path),
        size: info.size,
        modified: info.mtime.toISOString(),
      }
    }),
  )
  const directories = allDirs
    .map((dir) => toContentPath(destination.dir, dir))
    .sort((a, b) => a.localeCompare(b))
  return { media: sortMedia(media), directories, truncated: false }
}

async function createLocalDirectory(
  destination: ResolvedMediaLocalDestination,
  directory: string,
): Promise<string> {
  await mkdir(join(destination.dir, directory), { recursive: true })
  return directory
}

async function existsLocal(
  destination: ResolvedMediaLocalDestination,
  path: string,
): Promise<boolean> {
  const filePath = localFile(destination, path)
  try {
    return (await stat(filePath)).isFile()
  } catch {
    return false
  }
}

async function uploadLocal(
  destination: ResolvedMediaLocalDestination,
  path: string,
  data: Uint8Array,
): Promise<MediaFile> {
  const filePath = localFile(destination, path)
  await mkdir(dirname(filePath), { recursive: true })
  await writeFile(filePath, data)
  const info = await stat(filePath)
  return {
    path,
    url: mediaPublicUrl(destination.publicPath, path),
    size: info.size,
    modified: info.mtime.toISOString(),
  }
}

async function deleteLocal(
  destination: ResolvedMediaLocalDestination,
  path: string,
): Promise<void> {
  await unlink(localFile(destination, path))
}

async function moveLocal(
  destination: ResolvedMediaLocalDestination,
  from: string,
  to: string,
): Promise<MediaFile> {
  const fromPath = localFile(destination, from)
  const toPath = localFile(destination, to)
  await mkdir(dirname(toPath), { recursive: true })
  await rename(fromPath, toPath)
  const info = await stat(toPath)
  return {
    path: to,
    url: mediaPublicUrl(destination.publicPath, to),
    size: info.size,
    modified: info.mtime.toISOString(),
  }
}

/* ----------------------------------- s3 ---------------------------------- */

async function s3Client(
  destination: ResolvedMediaS3Destination,
): Promise<S3Client> {
  const cached = s3Clients.get(destination.id)
  if (cached) return cached

  const env = mediaCredentialEnvNames(destination.id)
  const accessKeyId = destination.accessKeyId || process.env[env.accessKeyId]
  const secretAccessKey =
    destination.secretAccessKey || process.env[env.secretAccessKey]
  if (!accessKeyId || !secretAccessKey) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Media destination is not configured',
      message: `Set ${env.accessKeyId} and ${env.secretAccessKey} for the "${destination.id}" media destination.`,
    })
  }

  const { S3Client } = await import('@aws-sdk/client-s3')
  const client = new S3Client({
    region: destination.region,
    ...(destination.endpoint ? { endpoint: destination.endpoint } : {}),
    ...(destination.forcePathStyle ? { forcePathStyle: true } : {}),
    credentials: { accessKeyId, secretAccessKey },
    // Optional request checksums are off: not every S3-compatible service
    // accepts the `x-amz-checksum-*` headers the SDK adds by default.
    requestChecksumCalculation: 'WHEN_REQUIRED',
  })
  s3Clients.set(destination.id, client)
  return client
}

/** Object key for a path: the bucket prefix, then the path. */
function s3Key(destination: ResolvedMediaS3Destination, path: string): string {
  return destination.prefix ? `${destination.prefix}/${path}` : path
}

function s3Url(destination: ResolvedMediaS3Destination, path: string): string {
  return mediaPublicUrl(destination.publicUrl, s3Key(destination, path))
}

function s3Error(action: string, error: unknown): never {
  const failure = error as { name?: string; message?: string }
  const detail = [failure.name, failure.message].filter(Boolean).join(': ')
  throw createError({
    statusCode: 502,
    statusMessage: 'Media storage error',
    message: `The media destination could not ${action}${detail ? `: ${detail}` : '.'}`,
  })
}

async function listS3(
  destination: ResolvedMediaS3Destination,
): Promise<MediaListing> {
  const client = await s3Client(destination)
  const { ListObjectsV2Command } = await import('@aws-sdk/client-s3')
  const media: MediaFile[] = []
  const dirSet = new Set<string>()
  let token: string | undefined
  let pages = 0

  try {
    do {
      const response = await client.send(
        new ListObjectsV2Command({
          Bucket: destination.bucket,
          Prefix: destination.prefix ? `${destination.prefix}/` : undefined,
          ContinuationToken: token,
        }),
      )
      for (const object of response.Contents ?? []) {
        if (!object.Key) continue
        const relativeKey = destination.prefix
          ? object.Key.slice(destination.prefix.length + 1)
          : object.Key
        if (!relativeKey) continue
        if (relativeKey.endsWith('/')) {
          const dir = relativeKey.replace(/\/+$/, '')
          if (dir) addDirectoryAndParents(dir, dirSet)
          continue
        }
        if (!MEDIA_EXTENSIONS.has(extname(relativeKey).toLowerCase())) continue
        const slash = relativeKey.lastIndexOf('/')
        if (slash > 0) {
          addDirectoryAndParents(relativeKey.slice(0, slash), dirSet)
        }
        media.push({
          path: relativeKey,
          url: s3Url(destination, relativeKey),
          size: object.Size ?? 0,
          modified: object.LastModified?.toISOString() ?? null,
        })
      }
      token = response.IsTruncated ? response.NextContinuationToken : undefined
      pages++
    } while (token && pages < S3_MAX_PAGES)
  } catch (error) {
    s3Error('list its files', error)
  }

  return {
    media: sortMedia(media),
    directories: [...dirSet].sort((a, b) => a.localeCompare(b)),
    truncated: Boolean(token),
  }
}

async function createS3Directory(
  destination: ResolvedMediaS3Destination,
  directory: string,
): Promise<string> {
  const client = await s3Client(destination)
  const { PutObjectCommand } = await import('@aws-sdk/client-s3')
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: destination.bucket,
        Key: s3Key(destination, `${directory}/`),
        Body: new Uint8Array(0),
        ContentType: 'application/x-directory',
      }),
    )
  } catch (error) {
    s3Error('create the folder', error)
  }
  return directory
}

async function existsS3(
  destination: ResolvedMediaS3Destination,
  path: string,
): Promise<boolean> {
  const client = await s3Client(destination)
  const { HeadObjectCommand } = await import('@aws-sdk/client-s3')
  try {
    await client.send(
      new HeadObjectCommand({
        Bucket: destination.bucket,
        Key: s3Key(destination, path),
      }),
    )
    return true
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } })
      .$metadata?.httpStatusCode
    if (status === 404) return false
    return s3Error('check a file', error)
  }
}

async function uploadS3(
  destination: ResolvedMediaS3Destination,
  path: string,
  data: Uint8Array,
): Promise<MediaFile> {
  const client = await s3Client(destination)
  const { PutObjectCommand } = await import('@aws-sdk/client-s3')
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: destination.bucket,
        Key: s3Key(destination, path),
        Body: data,
        ContentType: mediaContentType(path),
        CacheControl: S3_CACHE_CONTROL,
      }),
    )
  } catch (error) {
    s3Error('store the file', error)
  }
  return {
    path,
    url: s3Url(destination, path),
    size: data.length,
    modified: new Date().toISOString(),
  }
}

async function deleteS3(
  destination: ResolvedMediaS3Destination,
  path: string,
): Promise<void> {
  const client = await s3Client(destination)
  const { DeleteObjectCommand } = await import('@aws-sdk/client-s3')
  try {
    await client.send(
      new DeleteObjectCommand({
        Bucket: destination.bucket,
        Key: s3Key(destination, path),
      }),
    )
  } catch (error) {
    s3Error('delete the file', error)
  }
}

function encodeS3CopySource(bucket: string, key: string): string {
  const encodedKey = key.split('/').map(encodeURIComponent).join('/')
  return `${encodeURIComponent(bucket)}/${encodedKey}`
}

async function moveS3(
  destination: ResolvedMediaS3Destination,
  from: string,
  to: string,
): Promise<MediaFile> {
  const client = await s3Client(destination)
  const { CopyObjectCommand, DeleteObjectCommand } = await import(
    '@aws-sdk/client-s3'
  )
  const sourceKey = s3Key(destination, from)
  const targetKey = s3Key(destination, to)
  try {
    await client.send(
      new CopyObjectCommand({
        Bucket: destination.bucket,
        CopySource: encodeS3CopySource(destination.bucket, sourceKey),
        Key: targetKey,
      }),
    )
    await client.send(
      new DeleteObjectCommand({
        Bucket: destination.bucket,
        Key: sourceKey,
      }),
    )
  } catch (error) {
    s3Error('move the file', error)
  }
  return {
    path: to,
    url: s3Url(destination, to),
    size: 0,
    modified: new Date().toISOString(),
  }
}

async function listS3KeysUnder(
  client: S3Client,
  destination: ResolvedMediaS3Destination,
  prefix: string,
): Promise<string[]> {
  const { ListObjectsV2Command } = await import('@aws-sdk/client-s3')
  const keys: string[] = []
  let token: string | undefined
  let pages = 0
  do {
    const response = await client.send(
      new ListObjectsV2Command({
        Bucket: destination.bucket,
        Prefix: prefix,
        ContinuationToken: token,
      }),
    )
    for (const entry of response.Contents ?? []) {
      if (entry.Key) keys.push(entry.Key)
    }
    token = response.IsTruncated ? response.NextContinuationToken : undefined
    pages++
  } while (token && pages < S3_MAX_PAGES)
  return keys
}

async function deleteS3Directory(
  destination: ResolvedMediaS3Destination,
  directory: string,
): Promise<void> {
  const client = await s3Client(destination)
  const { DeleteObjectCommand } = await import('@aws-sdk/client-s3')
  const prefix = s3Key(destination, `${directory}/`)
  try {
    const keys = await listS3KeysUnder(client, destination, prefix)
    for (const key of keys) {
      if (!key.endsWith('/')) continue
      await client.send(
        new DeleteObjectCommand({ Bucket: destination.bucket, Key: key }),
      )
    }
  } catch (error) {
    s3Error('delete the folder', error)
  }
}

async function renameS3Directory(
  destination: ResolvedMediaS3Destination,
  fromDir: string,
  toDir: string,
): Promise<void> {
  const client = await s3Client(destination)
  const { CopyObjectCommand, DeleteObjectCommand, PutObjectCommand } =
    await import('@aws-sdk/client-s3')
  const fromPrefix = s3Key(destination, `${fromDir}/`)
  const toPrefix = s3Key(destination, `${toDir}/`)
  try {
    const keys = await listS3KeysUnder(client, destination, fromPrefix)
    if (!keys.length) {
      await client.send(
        new PutObjectCommand({
          Bucket: destination.bucket,
          Key: toPrefix,
          Body: new Uint8Array(0),
          ContentType: 'application/x-directory',
        }),
      )
      return
    }
    for (const sourceKey of keys) {
      const suffix = sourceKey.slice(fromPrefix.length)
      const targetKey = `${toPrefix}${suffix}`
      await client.send(
        new CopyObjectCommand({
          Bucket: destination.bucket,
          CopySource: encodeS3CopySource(destination.bucket, sourceKey),
          Key: targetKey,
        }),
      )
      await client.send(
        new DeleteObjectCommand({
          Bucket: destination.bucket,
          Key: sourceKey,
        }),
      )
    }
  } catch (error) {
    s3Error('rename the folder', error)
  }
}
