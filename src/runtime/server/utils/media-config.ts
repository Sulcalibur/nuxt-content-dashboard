/**
 * Media destination configuration, shared by the module (which resolves it at
 * build time) and the server runtime (which reads it from private runtime
 * config). This file must stay free of imports so both sides can use it.
 */

/** A folder on the server that the site serves, for example `public/uploads`. */
export interface MediaLocalDestination {
  /** Stable identifier, used by the API and the editor. */
  id: string
  /** Name shown in the destination picker. */
  label: string
  driver: 'local'
  /** Directory files are written to, relative to the Nuxt root or absolute. */
  dir: string
  /**
   * URL prefix the directory is served from. Derived automatically when `dir`
   * is inside `public/`.
   */
  publicPath?: string
  /** Commit uploads and deletions to Git. @default true */
  git?: boolean
}

/** An S3-compatible bucket: Cloudflare R2, Amazon S3, or anything speaking the S3 API. */
export interface MediaS3Destination {
  /** Stable identifier, used by the API and the editor. */
  id: string
  /** Name shown in the destination picker. */
  label: string
  driver: 's3'
  bucket: string
  /** Key prefix inside the bucket. */
  prefix?: string
  /** S3 API endpoint. R2: `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`. */
  endpoint?: string
  /** R2: `auto`. Amazon S3: the bucket's region. */
  region?: string
  /** Address the bucket as a path (`https://endpoint/bucket/key`) instead of a subdomain. Needed by some S3-compatible services. */
  forcePathStyle?: boolean
  /**
   * Base URL the objects are publicly served from: an R2 custom domain, a CDN
   * in front of the bucket, or an S3 website URL.
   */
  publicUrl: string
  /** Development fallback; prefer the `NUXT_CONTENT_DASHBOARD_MEDIA_<ID>_ACCESS_KEY_ID` variable. */
  accessKeyId?: string
  /** Development fallback; prefer the `NUXT_CONTENT_DASHBOARD_MEDIA_<ID>_SECRET_ACCESS_KEY` variable. */
  secretAccessKey?: string
}

export type MediaDestination = MediaLocalDestination | MediaS3Destination

export interface MediaOptions {
  /** Where uploads can go. The first entry is the default. */
  destinations?: MediaDestination[]
  /** Largest upload accepted, in bytes. @default 10485760 */
  maxSize?: number
  /**
   * Whether SVG files may be uploaded. An SVG is served from the site's own
   * origin and can carry scripts, so uploads are off unless you opt in.
   * @default 'block'
   */
  svg?: 'block' | 'allow'
}

/** A local destination with its directory and public URL prefix resolved. */
export type ResolvedMediaLocalDestination = Omit<
  MediaLocalDestination,
  'dir' | 'publicPath' | 'git'
> & {
  /** Absolute directory. */
  dir: string
  /** URL prefix, starting with `/`. */
  publicPath: string
  git: boolean
}

/** An S3 destination with its optional fields filled in. */
export type ResolvedMediaS3Destination = Omit<
  MediaS3Destination,
  'prefix' | 'endpoint' | 'region'
> & {
  prefix: string
  /** `null` for Amazon S3, which uses its own endpoints. */
  endpoint: string | null
  region: string
}

export type ResolvedMediaDestination =
  | ResolvedMediaLocalDestination
  | ResolvedMediaS3Destination

export interface ResolvedMediaOptions {
  destinations: ResolvedMediaDestination[]
  maxSize: number
  svg: 'block' | 'allow'
}

/** A destination as the editor lists it. */
export interface MediaDestinationInfo {
  id: string
  label: string
  driver: 'local' | 's3'
  /** The destination used when none is chosen. */
  default: boolean
}

/**
 * Names of the environment variables that hold an S3 destination's
 * credentials, for example `NUXT_CONTENT_DASHBOARD_MEDIA_R2_ACCESS_KEY_ID`.
 */
export function mediaCredentialEnvNames(id: string): {
  accessKeyId: string
  secretAccessKey: string
} {
  const prefix = `NUXT_CONTENT_DASHBOARD_MEDIA_${id.replace(/[^a-z0-9]+/gi, '_').toUpperCase()}`
  return {
    accessKeyId: `${prefix}_ACCESS_KEY_ID`,
    secretAccessKey: `${prefix}_SECRET_ACCESS_KEY`,
  }
}
