import { mkdir, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { createError } from 'h3'
import type { S3Client } from '@aws-sdk/client-s3'
import { toContentPath } from './documents'
import { contentFiles } from './fs'
import {
  MEDIA_EXTENSIONS,
  UnsafePathError,
  assertSafeMediaPath,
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

async function listLocal(
  destination: ResolvedMediaLocalDestination,
): Promise<MediaListing> {
  const files = (await contentFiles(destination.dir)).filter((file) =>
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
  return { media: sortMedia(media), truncated: false }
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
        if (!object.Key || object.Key.endsWith('/')) continue
        const path = destination.prefix
          ? object.Key.slice(destination.prefix.length + 1)
          : object.Key
        if (!MEDIA_EXTENSIONS.has(extname(path).toLowerCase())) continue
        media.push({
          path,
          url: s3Url(destination, path),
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

  return { media: sortMedia(media), truncated: Boolean(token) }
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
