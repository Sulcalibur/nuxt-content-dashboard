import { defineContentConfig, defineCollection, z } from '@nuxt/content'

export default defineContentConfig({
  collections: {
    // Markdown documents (pages, FAQ, design-system notes).
    content: defineCollection({
      type: 'page',
      source: {
        include: '**/*.md',
        exclude: ['landing/*.json'],
      },
      schema: z.object({
        title: z.string().optional(),
        description: z.string().optional(),
      }),
    }),
    // Structured landing-page data kept as JSON.
    landing: defineCollection({
      type: 'data',
      source: 'landing/*.json',
    }),
  },
})
