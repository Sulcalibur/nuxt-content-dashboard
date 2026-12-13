// One source of truth for the canonical URL: used by the SEO modules and by
// the RSS route (nuxt-site-config has no public server composable export).
const SITE_URL = 'https://sulcalibur.com'

export default defineNuxtConfig({
  compatibilityDate: '2026-07-09',
  devtools: { enabled: true },
  modules: [
    '../src/module',
    '@nuxt/ui',
    '@nuxtjs/seo',
    '@nuxt/content',
    '@nuxt/fonts',
    '@nuxt/image',
  ],
  css: ['~/assets/main.css'],
  contentDashboard: {
    contentDir: 'content',
  },
  site: {
    url: SITE_URL,
    name: 'Sulcalibur',
  },
  runtimeConfig: {
    public: {
      siteUrl: SITE_URL,
    },
  },
  app: {
    head: {
      title: 'Sulcalibur',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'description', content: 'Writing, photos and notes from Sulcalibur.' },
      ],
    },
  },
})
