import { defineEventHandler } from 'h3'
import { useRuntimeConfig } from '#imports'
import { dashboardRequireSession } from '../../utils/auth'
import { listContentDocumentMetas } from '../../utils/documents'

export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)
  const { contentDir } = useRuntimeConfig().contentDashboard
  const meta = await listContentDocumentMetas(contentDir)
  return {
    documents: meta.map((entry) => entry.path),
    meta,
  }
})
