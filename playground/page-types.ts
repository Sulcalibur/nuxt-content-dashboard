/**
 * Page types of the demo site: the reference example for
 * `contentDashboard.types`. Each one shapes the editing form, the create flow
 * and the draft toggle for the documents its globs match. A test resolves this
 * file, so the example is known to work.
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
      cover: { type: 'media' },
      categories: { type: 'tags' },
      tags: { type: 'tags' },
      draft: { type: 'toggle', help: 'Drafts stay out of the published site.' },
      postType: {
        label: 'Post type',
        type: 'select',
        options: ['normal', 'featured', 'popular', 'pinned'],
        width: 'half',
      },
      colorMode: {
        label: 'Color mode',
        type: 'select',
        options: ['light', 'dark', 'both'],
        width: 'half',
      },
      bgColor: { label: 'Background color', type: 'color', width: 'half' },
      textColor: { label: 'Text color', type: 'color', width: 'half' },
    },
    layout: [
      { label: 'Post', fields: ['title', 'description', 'date', 'cover'] },
      { label: 'Organise', fields: ['categories', 'tags', 'draft'] },
      { label: 'Appearance', fields: ['postType', 'colorMode', 'bgColor', 'textColor'] },
    ],
  },
  photo: {
    label: 'Photo',
    icon: 'i-lucide-camera',
    match: ['photos/**/*.md'],
    editorLayout: 'media',
    components: ['content-image-gallery', 'content-callout'],
    create: { path: 'photos/{slug}.md', frontmatter: { title: '{title}' } },
    fields: {
      title: { required: true },
      image: { type: 'media', help: 'Uploaded through the media library.' },
      alt: { type: 'textarea' },
      location: {},
      camera: { type: 'json' },
    },
  },
  'micro-post': {
    label: 'Micro post',
    icon: 'i-lucide-message-circle',
    match: ['micro-posts/**/*.md'],
    editorLayout: 'editorial',
    components: ['content-callout', 'content-quote', 'content-button'],
    fields: {
      title: {},
      bluesky: { help: 'Link to the cross-post on Bluesky.' },
      draft: { type: 'toggle' },
    },
  },
  category: {
    label: 'Category',
    icon: 'i-lucide-tag',
    match: ['categories/*.json'],
    editorLayout: 'form',
    draftField: false,
    create: {
      path: 'categories/{slug}.json',
      content:
        '{\n  "name": "{title}",\n  "slug": "{slug}",\n  "description": "",\n  "color": "#64748b"\n}\n',
    },
    fields: {
      name: { required: true },
      slug: {},
      description: { type: 'textarea' },
      color: { type: 'color', width: 'half' },
    },
  },
  'site-settings': {
    label: 'Site settings',
    icon: 'i-lucide-sliders-horizontal',
    match: ['landing/site-settings.json'],
    sidebar: 'overview',
    editorLayout: 'form',
    draftField: false,
    fields: {
      maintenanceEnabled: { label: 'Maintenance mode', type: 'toggle', width: 'half' },
      statusText: { label: 'Status text', width: 'half' },
      contactEmail: { label: 'Contact email', width: 'half' },
      estimatedReturn: { label: 'Estimated return', width: 'half' },
      heroEmoji: { label: 'Hero emoji', width: 'half' },
      heroTitle: { label: 'Hero title', width: 'full' },
      heroSubtitle: { label: 'Hero subtitle', type: 'textarea', width: 'full' },
      showNow: { label: 'Show Now section', type: 'toggle', width: 'half' },
      showBluesky: { label: 'Show Bluesky', type: 'toggle', width: 'half' },
      showPhotos: { label: 'Show Photos', type: 'toggle', width: 'half' },
      socialLinks: { label: 'Social links', type: 'json', width: 'full' },
    },
    layout: [
      { label: 'General', fields: ['maintenanceEnabled', 'statusText', 'contactEmail', 'estimatedReturn'] },
      { label: 'Hero', fields: ['heroEmoji', 'heroTitle', 'heroSubtitle'] },
      { label: 'Sections & Links', fields: ['showNow', 'showBluesky', 'showPhotos', 'socialLinks'] },
    ],
  },
  landing: {
    label: 'Landing',
    icon: 'i-lucide-layout-template',
    match: ['landing/*.json'],
    editorLayout: 'form',
    draftField: false,
  },
}
