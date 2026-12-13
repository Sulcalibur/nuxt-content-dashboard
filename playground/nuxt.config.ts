export default defineNuxtConfig({
  compatibilityDate: '2026-07-09',
  devtools: { enabled: true },
  modules: ['../src/module', '@nuxt/content'],
  css: ['~/assets/main.css'],
  app: {
    head: {
      title: 'Nuxt CMS',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'description', content: 'A small file-based CMS on Nuxt Content.' },
      ],
    },
  },
})
