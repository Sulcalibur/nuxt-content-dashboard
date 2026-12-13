import { defineContentConfig, defineCollection, z } from '@nuxt/content'

export default defineContentConfig({
  collections: {
    // Every Markdown document: blog posts, photos, micro posts, pages.
    content: defineCollection({
      type: 'page',
      source: '**/*.md',
      schema: z.object({
        title: z.string().optional(),
        description: z.string().optional(),
        date: z.string().optional(),
        categories: z.array(z.string()).optional(),
        tags: z.array(z.string()).optional(),
        draft: z.boolean().optional(),
        cover: z.string().optional(),
        postType: z.string().optional(),
        colorMode: z.string().optional(),
        bgColor: z.string().optional(),
        textColor: z.string().optional(),
        // Photos
        image: z.string().optional(),
        alt: z.string().optional(),
        location: z.string().optional(),
        camera: z.record(z.string(), z.string()).optional(),
        // Micro posts
        bluesky: z.string().optional(),
      }),
    }),
    // Structured landing-page data kept as JSON.
    landing: defineCollection({
      type: 'data',
      source: 'landing/*.json',
    }),
    // Blog categories as one JSON document per category.
    categories: defineCollection({
      type: 'data',
      source: 'categories/*.json',
    }),
  },
})
