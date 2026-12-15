/** Plain Markdown and MDC constructs the palette inserts as they are. */
export interface PaletteSnippet {
  id: string
  label: string
  description: string
  icon: string
  /** The text to insert; empty for snippets that do something else. */
  text: string
  /** Caret offset inside `text`; defaults to the end. */
  caret?: number
  /** `image` opens the media library instead of inserting text. */
  action?: 'image'
}

export const PALETTE_SNIPPETS: PaletteSnippet[] = [
  {
    id: 'heading',
    label: 'Heading',
    description: 'Section heading',
    icon: 'i-lucide-heading-2',
    text: '## Heading\n',
    caret: 3,
  },
  {
    id: 'image',
    label: 'Image',
    description: 'Pick a file from the media library',
    icon: 'i-lucide-image',
    text: '',
    action: 'image',
  },
  {
    id: 'link',
    label: 'Link',
    description: 'Internal or external link',
    icon: 'i-lucide-link',
    text: '[text](/url)',
    caret: 1,
  },
  {
    id: 'table',
    label: 'Table',
    description: 'Two columns, a header row',
    icon: 'i-lucide-table',
    text: '| Column | Column |\n| --- | --- |\n| Cell | Cell |\n',
  },
  {
    id: 'code',
    label: 'Code block',
    description: 'Fenced code with a language',
    icon: 'i-lucide-code',
    text: '```ts\n\n```\n',
    caret: 6,
  },
  {
    id: 'quote',
    label: 'Quote',
    description: 'Block quote',
    icon: 'i-lucide-quote',
    text: '> Quote\n',
    caret: 2,
  },
  {
    id: 'list',
    label: 'List',
    description: 'Bulleted list',
    icon: 'i-lucide-list',
    text: '- Item\n',
    caret: 2,
  },
  {
    id: 'divider',
    label: 'Divider',
    description: 'Horizontal rule',
    icon: 'i-lucide-minus',
    text: '---\n',
  },
  {
    id: 'excerpt',
    label: 'Excerpt divider',
    description: 'Everything above it becomes the excerpt',
    icon: 'i-lucide-scissors-line-dashed',
    text: '<!--more-->\n',
  },
  {
    id: 'binding',
    label: 'Frontmatter value',
    description: 'A value from the document frontmatter',
    icon: 'i-lucide-braces',
    text: '{{ $doc.title }}',
    caret: 9,
  },
  {
    id: 'attribute',
    label: 'Styled text',
    description: 'Text with a class or id',
    icon: 'i-lucide-paintbrush',
    text: '[text]{.class}',
    caret: 1,
  },
]
