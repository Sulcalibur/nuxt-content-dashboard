import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ResolvedMediaOptions } from '../src/runtime/server/utils/media-config'
import {
  MEDIA_DEFAULT_ENV,
  applyMediaEnvOverrides,
  readMediaSettingsView,
  saveMediaSettings,
  upsertEnvFile,
} from '../src/runtime/server/utils/media-settings'

const baseMedia: ResolvedMediaOptions = {
  maxSize: 10 * 1024 * 1024,
  svg: 'block',
  destinations: [
    {
      id: 'uploads',
      label: 'Server',
      driver: 'local',
      dir: '/tmp/public/uploads',
      publicPath: '/uploads',
      git: true,
    },
    {
      id: 'r2',
      label: 'Cloudflare R2',
      driver: 's3',
      bucket: 'initial-r2',
      endpoint: 'https://acc.r2.cloudflarestorage.com',
      region: 'auto',
      prefix: '',
      publicUrl: 'https://pub-r2.r2.dev',
    },
  ],
}

const tempDirs: string[] = []
afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()
    if (dir) await rm(dir, { recursive: true, force: true })
  }
})

describe('upsertEnvFile', () => {
  it('updates existing keys, preserves comments and unrelated keys, and removes emptied keys', () => {
    const initial = [
      '# Dashboard config',
      'NUXT_CONTENT_DASHBOARD_PASSWORD=dev',
      'NUXT_CONTENT_DASHBOARD_MEDIA_R2_BUCKET=old-bucket',
      'NUXT_CONTENT_DASHBOARD_MEDIA_R2_PREFIX=old-prefix',
      '',
    ].join('\n')

    const next = upsertEnvFile(initial, {
      NUXT_CONTENT_DASHBOARD_MEDIA_R2_BUCKET: 'new-bucket',
      NUXT_CONTENT_DASHBOARD_MEDIA_R2_PREFIX: '',
      NUXT_CONTENT_DASHBOARD_MEDIA_DEFAULT: 'r2',
      NUXT_CONTENT_DASHBOARD_MEDIA_R2_SECRET_ACCESS_KEY: undefined,
    })

    expect(next).toBe(
      [
        '# Dashboard config',
        'NUXT_CONTENT_DASHBOARD_PASSWORD=dev',
        'NUXT_CONTENT_DASHBOARD_MEDIA_R2_BUCKET=new-bucket',
        'NUXT_CONTENT_DASHBOARD_MEDIA_DEFAULT=r2',
        '',
      ].join('\n'),
    )
  })
})

describe('applyMediaEnvOverrides & readMediaSettingsView', () => {
  it('applies env overrides and promotes the chosen default destination to index 0', () => {
    const env: Record<string, string> = {
      [MEDIA_DEFAULT_ENV]: 's3',
      NUXT_CONTENT_DASHBOARD_MEDIA_S3_BUCKET: 'my-aws-bucket',
      NUXT_CONTENT_DASHBOARD_MEDIA_S3_REGION: 'eu-west-2',
      NUXT_CONTENT_DASHBOARD_MEDIA_S3_PUBLIC_URL: 'https://cdn.example.com/',
      NUXT_CONTENT_DASHBOARD_MEDIA_S3_ACCESS_KEY_ID: 'AKIA123',
      NUXT_CONTENT_DASHBOARD_MEDIA_S3_SECRET_ACCESS_KEY: 'super-secret',
    }

    const effective = applyMediaEnvOverrides(baseMedia, env)
    expect(effective.destinations[0]?.id).toBe('s3')
    expect(effective.destinations[0]?.driver).toBe('s3')

    const view = readMediaSettingsView(baseMedia, env)
    expect(view.defaultDestination).toBe('s3')
    expect(view.s3.configured).toBe(true)
    expect(view.s3.hasSecretAccessKey).toBe(true)
    expect(view.s3.publicUrl).toBe('https://cdn.example.com')
    // Never leaks raw secrets into the view object.
    expect(JSON.stringify(view)).not.toContain('super-secret')
  })
})

describe('saveMediaSettings', () => {
  it('writes .env, updates env in memory, and preserves existing secrets when omitted', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ncd-media-settings-'))
    tempDirs.push(dir)
    await writeFile(
      join(dir, '.env'),
      'NUXT_CONTENT_DASHBOARD_PASSWORD=dev\nNUXT_CONTENT_DASHBOARD_MEDIA_R2_SECRET_ACCESS_KEY=existing-secret\n',
      'utf8',
    )

    const env: Record<string, string | undefined> = {
      NUXT_CONTENT_DASHBOARD_PASSWORD: 'dev',
      NUXT_CONTENT_DASHBOARD_MEDIA_R2_SECRET_ACCESS_KEY: 'existing-secret',
    }

    const saved = await saveMediaSettings(
      dir,
      baseMedia,
      {
        defaultDestination: 'r2',
        r2: {
          bucket: 'prod-media',
          endpoint: 'https://acc.r2.cloudflarestorage.com',
          publicUrl: 'https://media.example.com',
          accessKeyId: 'KEY123',
        },
      },
      env,
    )

    expect(saved.defaultDestination).toBe('r2')
    expect(saved.r2.configured).toBe(true)
    expect(saved.r2.hasSecretAccessKey).toBe(true)

    const disk = await readFile(join(dir, '.env'), 'utf8')
    expect(disk).toContain('NUXT_CONTENT_DASHBOARD_PASSWORD=dev')
    expect(disk).toContain('NUXT_CONTENT_DASHBOARD_MEDIA_DEFAULT=r2')
    expect(disk).toContain('NUXT_CONTENT_DASHBOARD_MEDIA_R2_BUCKET=prod-media')
    expect(disk).toContain('NUXT_CONTENT_DASHBOARD_MEDIA_R2_SECRET_ACCESS_KEY=existing-secret')
  })
})
