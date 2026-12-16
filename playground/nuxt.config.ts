import { pageTypes } from './page-types'

export default defineNuxtConfig({
  compatibilityDate: '2026-07-09',
  modules: ['../src/module', '@nuxt/ui', '@nuxt/content'],
  css: ['~/assets/main.css'],
  contentDashboard: {
    contentDir: 'content',
    // Page types (blueprints) for the demo's documents; see that file.
    types: pageTypes,
    media: {
      destinations: [
        { id: 'uploads', label: 'Uploads', driver: 'local', dir: 'public/uploads' },
      ],
    },
  },
  site: {
    url: 'https://example.com',
    name: 'Example Site',
  },
  app: {
    head: {
      title: 'Example Site',
      meta: [{ name: 'description', content: 'A minimal Nuxt Content site used to try the content dashboard.' }],
    },
  },
})
