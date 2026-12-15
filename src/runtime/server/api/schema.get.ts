import { defineEventHandler, getQuery } from 'h3'
import { queryCollection } from '@nuxt/content/nitro'
// @ts-expect-error: '#content/manifest' is a virtual import provided by @nuxt/content at build time.
import contentManifest from '#content/manifest'
import { dashboardRequireSession } from '../utils/auth'

interface CollectionInfo {
  fields?: Record<string, string>
}

/**
 * Which Nuxt Content collection a document belongs to, and the fields that
 * collection indexes. Used to type the frontmatter form; the dashboard still
 * works without @nuxt/content (this handler is only registered when it is
 * installed).
 */
export default defineEventHandler(async (event) => {
  dashboardRequireSession(event)

  const path = String(getQuery(event).path ?? '')
  if (!path) return { collection: null, fields: {} }

  // Content paths are the file path without its extension, rooted at `/`.
  const route = `/${path.replace(/\.(md|mdx|json|yml|yaml)$/i, '')}`
  const manifest = contentManifest as Record<string, CollectionInfo>
  // Collection names are dynamic here; Nuxt Content types them per app.
  const query = queryCollection as unknown as (
    event: unknown,
    collection: string,
  ) => { path: (route: string) => { first: () => Promise<unknown> } }

  for (const name of Object.keys(manifest)) {
    try {
      const document = await query(event, name).path(route).first()
      if (document) {
        return { collection: name, fields: manifest[name]?.fields ?? {} }
      }
    } catch {
      // Data collections have no `path` column; skip them.
    }
  }

  return { collection: null, fields: {} }
})
