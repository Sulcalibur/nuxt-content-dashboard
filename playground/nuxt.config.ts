import { pageTypes } from './page-types'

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
    // Page types (blueprints) for the demo's documents; see that file.
    types: pageTypes,
    media: {
      // The first destination is the default: files stored on the server in
      // public/uploads and committed to Git. Switch to Cloudflare R2 or Amazon
      // S3 in the Media Library to upload to object storage instead.
      destinations: [
        { id: 'uploads', label: 'Server', driver: 'local', dir: 'public/uploads' },
        {
          id: 'r2',
          label: 'Cloudflare R2',
          driver: 's3',
          bucket: 'nuxt-content-dashboard-test',
          endpoint: 'https://48610b04ac177f2afb42af74cea4b971.r2.cloudflarestorage.com',
          region: 'auto',
          // The bucket's r2.dev development URL. Swap this for a custom domain
          // (for example media.sulcalibur.com) before the bucket holds real
          // media: r2.dev is rate-limited and intended for development.
          publicUrl: 'https://pub-b88791fe092f42a996185cda95dd261e.r2.dev',
        },
        {
          id: 's3',
          label: 'Amazon S3',
          driver: 's3',
          bucket: process.env.NUXT_CONTENT_DASHBOARD_MEDIA_S3_BUCKET || 'my-content-media',
          region: process.env.NUXT_CONTENT_DASHBOARD_MEDIA_S3_REGION || 'us-east-1',
          publicUrl:
            process.env.NUXT_CONTENT_DASHBOARD_MEDIA_S3_PUBLIC_URL ||
            'https://my-content-media.s3.us-east-1.amazonaws.com',
        },
      ],
    },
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
      meta: [{ name: 'description', content: 'Writing, photos and notes from Sulcalibur.' }],
    },
  },
})
