/**
 * Page types of the demo site: the reference example for
 * `contentDashboard.types`. A page type shapes the editing form, the create
 * flow and the draft toggle for the documents its globs match. A test resolves
 * this file, so the example is known to work.
 */
import type { PageTypeOptions } from '../src/runtime/app/utils/page-types'

export const pageTypes: Record<string, PageTypeOptions> = {
  'blog-post': {
    label: 'Blog post',
    icon: 'i-lucide-newspaper',
    match: ['blog/**/*.md'],
    editorLayout: 'editorial',
    components: ['content-callout', 'content-quote', 'content-image-gallery', 'content-button'],
    create: {
      path: 'blog/{slug}.md',
      frontmatter: {
        title: '{title}',
        description: '',
        date: '{today}',
        draft: true,
        categories: [],
        tags: [],
      },
      body: '# {title}\n',
    },
    fields: {
      title: { required: true },
      description: { type: 'textarea' },
      date: { type: 'date' },
      cover: { type: 'media', help: 'Uploaded through the media library.' },
      categories: { type: 'tags' },
      tags: { type: 'tags' },
      draft: { type: 'toggle', help: 'Drafts stay out of the published site.' },
    },
    layout: [
      { label: 'Post', fields: ['title', 'description', 'date', 'cover'] },
      { label: 'Organise', fields: ['categories', 'tags', 'draft'] },
    ],
  },
}
