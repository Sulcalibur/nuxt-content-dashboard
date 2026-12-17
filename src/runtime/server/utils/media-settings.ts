import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createError } from 'h3'
import {
  mediaCredentialEnvNames,
  type ResolvedMediaDestination,
  type ResolvedMediaOptions,
  type ResolvedMediaS3Destination,
} from './media-config'
import { resetMediaClients } from './media'

export const MEDIA_DEFAULT_ENV = 'NUXT_CONTENT_DASHBOARD_MEDIA_DEFAULT'

export interface S3DestinationSettingsView {
  bucket: string
  endpoint: string
  region: string
  publicUrl: string
  prefix: string
  accessKeyId: string
  hasSecretAccessKey: boolean
  configured: boolean
}

export interface MediaSettingsView {
  defaultDestination: string
  destinations: Array<{ id: string, label: string, driver: 'local' | 's3', configured: boolean }>
  r2: S3DestinationSettingsView
  s3: S3DestinationSettingsView
}

export interface S3DestinationSettingsInput {
  bucket?: string
  endpoint?: string
  region?: string
  publicUrl?: string
  prefix?: string
  accessKeyId?: string
  /** Leave empty/undefined to keep an already saved secret key. */
  secretAccessKey?: string
}

export interface MediaSettingsInput {
  defaultDestination?: string
  r2?: S3DestinationSettingsInput
  s3?: S3DestinationSettingsInput
}

function envPrefix(id: 'r2' | 's3'): string {
  return `NUXT_CONTENT_DASHBOARD_MEDIA_${id.toUpperCase()}`
}

function cleanValue(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (/[\r\n\0]/.test(trimmed)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'Media settings values cannot contain line breaks.',
    })
  }
  return trimmed
}

function assertOptionalUrl(value: string | undefined, label: string): void {
  if (!value) return
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Must be http or https')
    }
  } catch {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: `${label} must be a valid http(s) URL.`,
    })
  }
}

/** Formats a single `.env` value safely, quoting only when needed. */
function formatEnvValue(value: string): string {
  if (/[\s#"'`\\]/.test(value)) {
    return JSON.stringify(value)
  }
  return value
}

/**
 * Updates a `.env` file's text in place, preserving comments and unrelated
 * variables. Keys mapped to `undefined` are left untouched; keys mapped to
 * `""` are removed; non-empty values are updated or appended.
 */
export function upsertEnvFile(
  existing: string,
  updates: Record<string, string | undefined>,
): string {
  const lines = existing ? existing.replace(/\r\n/g, '\n').split('\n') : []
  // Drop a single trailing blank line so appends stay tidy.
  if (lines.length && lines[lines.length - 1] === '') lines.pop()

  const handled = new Set<string>()
  const output: string[] = []

  for (const line of lines) {
    const match = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=/.exec(line)
    const key = match?.[1]
    if (!key || !(key in updates)) {
      output.push(line)
      continue
    }
    const next = updates[key]
    if (next === undefined) {
      output.push(line)
      handled.add(key)
      continue
    }
    handled.add(key)
    if (next !== '') {
      output.push(`${key}=${formatEnvValue(next)}`)
    }
  }

  for (const [key, value] of Object.entries(updates)) {
    if (handled.has(key) || value === undefined || value === '') continue
    output.push(`${key}=${formatEnvValue(value)}`)
  }

  return output.length ? `${output.join('\n')}\n` : ''
}

function mergeS3Destination(
  existing: ResolvedMediaS3Destination | undefined,
  id: 'r2' | 's3',
  env: Record<string, string | undefined>,
): ResolvedMediaS3Destination | undefined {
  const prefixKey = envPrefix(id)
  const cred = mediaCredentialEnvNames(id)
  const bucket = env[`${prefixKey}_BUCKET`]?.trim() || existing?.bucket || ''
  const publicUrl = env[`${prefixKey}_PUBLIC_URL`]?.trim() || existing?.publicUrl || ''
  const endpointRaw = env[`${prefixKey}_ENDPOINT`]?.trim()
  const endpoint = endpointRaw !== undefined && endpointRaw !== ''
    ? endpointRaw
    : existing?.endpoint ?? null
  const region = env[`${prefixKey}_REGION`]?.trim() || existing?.region || (id === 'r2' ? 'auto' : 'us-east-1')
  const keyPrefix = env[`${prefixKey}_PREFIX`]?.trim() ?? existing?.prefix ?? ''
  const accessKeyId = env[cred.accessKeyId]?.trim() || existing?.accessKeyId
  const secretAccessKey = env[cred.secretAccessKey]?.trim() || existing?.secretAccessKey

  if (!existing && !bucket && !publicUrl) return undefined

  return {
    id,
    label: existing?.label || (id === 'r2' ? 'Cloudflare R2' : 'Amazon S3'),
    driver: 's3',
    bucket,
    endpoint,
    region,
    prefix: keyPrefix.replace(/^\/+|\/+$/g, ''),
    publicUrl: publicUrl.replace(/\/+$/, ''),
    forcePathStyle: existing?.forcePathStyle,
    accessKeyId,
    secretAccessKey,
  }
}

/**
 * Applies runtime `NUXT_CONTENT_DASHBOARD_MEDIA_*` environment overrides on top
 * of the build-time `runtimeConfig.contentDashboard.media` options, including
 * re-ordering the default destination to index 0.
 */
export function applyMediaEnvOverrides(
  base: ResolvedMediaOptions,
  env: Record<string, string | undefined> = process.env,
): ResolvedMediaOptions {
  const list: ResolvedMediaDestination[] = (base?.destinations ?? []).map((dest) => {
    if (dest.driver === 's3' && (dest.id === 'r2' || dest.id === 's3')) {
      return mergeS3Destination(dest, dest.id, env) ?? dest
    }
    return dest
  })

  for (const id of ['r2', 's3'] as const) {
    if (!list.some((dest) => dest.id === id)) {
      const added = mergeS3Destination(undefined, id, env)
      if (added) list.push(added)
    }
  }

  const wantedDefault = env[MEDIA_DEFAULT_ENV]?.trim()
  if (wantedDefault) {
    const index = list.findIndex((dest) => dest.id === wantedDefault)
    if (index > 0) {
      const [chosen] = list.splice(index, 1)
      if (chosen) list.unshift(chosen)
    }
  }

  return {
    ...base,
    destinations: list,
  }
}

function s3ViewFor(
  destinations: ResolvedMediaDestination[],
  id: 'r2' | 's3',
  env: Record<string, string | undefined>,
): S3DestinationSettingsView {
  const dest = destinations.find((entry): entry is ResolvedMediaS3Destination => entry.driver === 's3' && entry.id === id)
  const cred = mediaCredentialEnvNames(id)
  const accessKeyId = env[cred.accessKeyId]?.trim() || dest?.accessKeyId || ''
  const hasSecretAccessKey = Boolean(env[cred.secretAccessKey]?.trim() || dest?.secretAccessKey)
  const bucket = dest?.bucket ?? ''
  const publicUrl = dest?.publicUrl ?? ''
  const endpoint = dest?.endpoint ?? ''
  const region = dest?.region ?? (id === 'r2' ? 'auto' : 'us-east-1')
  const prefix = dest?.prefix ?? ''
  const configured = Boolean(
    bucket &&
    publicUrl &&
    accessKeyId &&
    hasSecretAccessKey &&
    (id !== 'r2' || endpoint),
  )

  return {
    bucket,
    endpoint,
    region,
    publicUrl,
    prefix,
    accessKeyId,
    hasSecretAccessKey,
    configured,
  }
}

export function readMediaSettingsView(
  media: ResolvedMediaOptions,
  env: Record<string, string | undefined> = process.env,
): MediaSettingsView {
  const effective = applyMediaEnvOverrides(media, env)
  const r2 = s3ViewFor(effective.destinations, 'r2', env)
  const s3 = s3ViewFor(effective.destinations, 's3', env)
  const local = effective.destinations.find((dest) => dest.driver === 'local')

  const destinations: MediaSettingsView['destinations'] = []
  if (local) {
    destinations.push({ id: local.id, label: local.label, driver: 'local', configured: true })
  }
  destinations.push({ id: 'r2', label: 'Cloudflare R2', driver: 's3', configured: r2.configured })
  destinations.push({ id: 's3', label: 'Amazon S3', driver: 's3', configured: s3.configured })

  return {
    defaultDestination: effective.destinations[0]?.id ?? local?.id ?? 'uploads',
    destinations,
    r2,
    s3,
  }
}

/**
 * Validates media storage settings, writes them to `<rootDir>/.env`, updates
 * `process.env` immediately, and resets cached S3 clients so changes take
 * effect without restarting the server.
 */
export async function saveMediaSettings(
  rootDir: string,
  baseMedia: ResolvedMediaOptions,
  input: MediaSettingsInput,
  env: Record<string, string | undefined> = process.env,
): Promise<MediaSettingsView> {
  const updates: Record<string, string | undefined> = {}

  const defaultDestination = cleanValue(input.defaultDestination)
  if (defaultDestination) {
    updates[MEDIA_DEFAULT_ENV] = defaultDestination
  }

  for (const id of ['r2', 's3'] as const) {
    const patch = input[id]
    if (!patch) continue
    const prefixKey = envPrefix(id)
    const cred = mediaCredentialEnvNames(id)

    const bucket = cleanValue(patch.bucket)
    const endpoint = cleanValue(patch.endpoint)
    const region = cleanValue(patch.region)
    const publicUrl = cleanValue(patch.publicUrl)
    const prefix = cleanValue(patch.prefix)
    const accessKeyId = cleanValue(patch.accessKeyId)
    const secretAccessKey = cleanValue(patch.secretAccessKey)

    assertOptionalUrl(endpoint, `${id.toUpperCase()} endpoint`)
    assertOptionalUrl(publicUrl, `${id.toUpperCase()} public URL`)

    if (bucket !== undefined) updates[`${prefixKey}_BUCKET`] = bucket
    if (endpoint !== undefined) updates[`${prefixKey}_ENDPOINT`] = endpoint
    if (region !== undefined) updates[`${prefixKey}_REGION`] = region
    if (publicUrl !== undefined) updates[`${prefixKey}_PUBLIC_URL`] = publicUrl
    if (prefix !== undefined) updates[`${prefixKey}_PREFIX`] = prefix
    if (accessKeyId !== undefined) updates[cred.accessKeyId] = accessKeyId
    // Only overwrite secretAccessKey when the user explicitly enters a new one.
    if (secretAccessKey) updates[cred.secretAccessKey] = secretAccessKey
  }

  const envPath = join(rootDir, '.env')
  let existing = ''
  try {
    existing = await readFile(envPath, 'utf8')
  } catch {
    // `.env` does not exist yet; it will be created.
  }

  const nextContent = upsertEnvFile(existing, updates)
  await writeFile(envPath, nextContent, 'utf8')

  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined) continue
    if (value === '') Reflect.deleteProperty(env, key)
    else env[key] = value
  }

  resetMediaClients()
  return readMediaSettingsView(baseMedia, env)
}
