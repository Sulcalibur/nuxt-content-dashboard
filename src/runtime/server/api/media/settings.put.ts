import { defineEventHandler, readBody } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import type { ResolvedMediaOptions } from '../../utils/media-config'
import {
  saveMediaSettings,
  type MediaSettingsInput,
} from '../../utils/media-settings'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const config = useRuntimeConfig().contentDashboard
  const baseMedia = config.media as unknown as ResolvedMediaOptions
  const rootDir = (config.rootDir as string) || process.cwd()
  const body = (await readBody<MediaSettingsInput>(event)) ?? {}

  return await saveMediaSettings(rootDir, baseMedia, body)
})
