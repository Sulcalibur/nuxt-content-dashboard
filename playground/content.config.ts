import { defineContentConfig, defineCollection, z } from '@nuxt/content'

export default defineContentConfig({
  collections: {
    content: defineCollection({
      type: 'page',
      source: '**/*.md',
      schema: z.object({
        title: z.string(),
        description: z.string(),
        date: z.string(),
        categories: z.array(z.string()).optional(),
        tags: z.array(z.string()).optional(),
        draft: z.boolean().default(false),
        cover: z.string().optional(),
      }),
    }),
  },
})
