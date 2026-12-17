import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  discoverContentComponents,
  mergePaletteComponents,
} from '../src/palette-discovery'
import { parseComponentSource } from '../src/runtime/app/utils/component-source'
import { componentBlock, findMdcProblems } from '../src/runtime/app/utils/mdc'
import type { PaletteComponent } from '../src/runtime/app/utils/palette'

describe('parseComponentSource', () => {
  it('reads type-only props, their optionality and their kinds', () => {
    const { name, props } = parseComponentSource(
      'SmokeNote.vue',
      `<script setup lang="ts">
defineProps<{
  title: string
  count?: number
  flag: boolean
  kind: 'a' | 'b'
  items: string[]
  cover: string
  extra: Record<string, string> | undefined
}>()
</script>
<template><div><slot /></div></template>`,
    )

    expect(name).toBe('smoke-note')
    expect(props).toEqual([
      { name: 'title', type: 'string', required: true },
      { name: 'count', type: 'number', required: false },
      { name: 'flag', type: 'boolean', required: true },
      { name: 'kind', type: 'string', required: true, options: ['a', 'b'] },
      { name: 'items', type: 'json', required: true },
      { name: 'cover', type: 'image', required: true },
      { name: 'extra', type: 'json', required: false },
    ])
  })

  it('reads runtime props', () => {
    const { props } = parseComponentSource(
      'Alert.vue',
      `<script setup>
defineProps({
  title: { type: String, required: true },
  count: Number,
  flag: { type: Boolean, default: false },
})
</script>`,
    )

    expect(props).toEqual([
      { name: 'title', type: 'string', required: true },
      { name: 'count', type: 'number', required: false },
      { name: 'flag', type: 'boolean', required: false },
    ])
  })

  it('reads props through withDefaults', () => {
    const { props } = parseComponentSource(
      'Hero.vue',
      `<script setup lang="ts">
const props = withDefaults(defineProps<{ title: string; size?: 'sm' | 'lg' }>(), { size: 'lg' })
</script>`,
    )

    expect(props).toEqual([
      { name: 'title', type: 'string', required: true },
      { name: 'size', type: 'string', required: false, options: ['sm', 'lg'] },
    ])
  })

  it('reads named slots in source order and detects default slot', () => {
    const { slots, hasDefaultSlot } = parseComponentSource(
      'Hero.vue',
      `<template>
  <section>
    <slot mdc-unwrap="p" />
    <slot name="description" />
    <slot name="footer" />
    <slot name="description" />
  </section>
</template>`,
    )

    expect(slots).toEqual(['description', 'footer'])
    expect(hasDefaultSlot).toBe(true)
  })

  it('reads ContentSlot and MDCSlot tags', () => {
    const { slots, hasDefaultSlot } = parseComponentSource(
      'Banner.vue',
      `<template>
  <div>
    <ContentSlot :use="$slots.title" unwrap="p" />
    <MDCSlot name="actions" />
    <ContentSlot />
  </div>
</template>`,
    )

    expect(slots).toEqual(['title', 'actions'])
    expect(hasDefaultSlot).toBe(true)
  })

  it('returns no props and no slots for a component it cannot read', () => {
    expect(parseComponentSource('Plain.vue', '<template><div /></template>')).toEqual({
      name: 'plain',
      label: 'Plain',
      props: [],
      slots: [],
      hasDefaultSlot: false,
    })
  })

  it.each([
    ['SmokeNote.vue', 'smoke-note', 'SmokeNote'],
    ['CardGroup.vue', 'card-group', 'CardGroup'],
    ['ProseA.vue', 'prose-a', 'ProseA'],
    ['note-card.vue', 'note-card', 'NoteCard'],
    ['marketing/Hero.vue', 'marketing-hero', 'MarketingHero'],
    ['blog/BlogCard.vue', 'blog-card', 'BlogCard'],
  ])('turns %s into ::%s (%s)', (file, name, label) => {
    const parsed = parseComponentSource(file, '')
    expect(parsed.name).toBe(name)
    expect(parsed.label).toBe(label)
  })
})

function entry(overrides: Partial<PaletteComponent> = {}): PaletteComponent {
  return {
    name: 'alert',
    label: 'Alert',
    props: [],
    slots: [],
    source: 'content',
    ...overrides,
  }
}

describe('componentBlock', () => {
  const button = entry({
    name: 'badge',
    label: 'Badge',
    props: [
      { name: 'type', type: 'string', required: false },
      { name: 'count', type: 'number', required: false },
      { name: 'flag', type: 'boolean', required: false },
      { name: 'items', type: 'json', required: false },
    ],
  })

  const callout = entry({
    name: 'callout',
    label: 'Callout',
    hasDefaultSlot: true,
    props: [{ name: 'type', type: 'string', required: false }],
  })

  it('uses inline MDC syntax for slot-less components with scalar props', () => {
    const { text, caret } = componentBlock(
      button,
      { type: 'warn "ing"', count: 3, flag: true },
      {},
    )

    expect(text).toBe(':badge{type="warn \\"ing\\"" count=3 flag}\n')
    expect(text.slice(0, caret)).toBe(':badge{type="warn \\"ing\\"" count=3 flag}')
  })

  it('uses a YAML prop block when json props are present', () => {
    const { text } = componentBlock(
      button,
      { type: 'info', items: '["a","b"]' },
      {},
    )

    expect(text).toBe('::badge\n---\ntype: info\nitems:\n  - a\n  - b\n---\n::\n')
  })

  it('leaves out empty, false and non-numeric values', () => {
    const { text } = componentBlock(button, { type: '', count: 'x', flag: false }, {})
    expect(text).toBe(':badge\n')
  })

  it('falls back cleanly on invalid JSON prop input', () => {
    const { text } = componentBlock(button, { items: "['a']" }, {})
    expect(text).toBe("::badge\n---\nitems: \"['a']\"\n---\n::\n")
  })

  it('writes default slot content inside block components and puts caret in the body', () => {
    const { text, caret } = componentBlock(callout, { type: 'tip' }, { default: 'Note here' })
    expect(text).toBe('::callout{type="tip"}\nNote here\n\n::\n')
    expect(text.slice(0, caret)).toBe('::callout{type="tip"}\nNote here')

    const empty = componentBlock(callout, {}, {})
    expect(empty.text.slice(0, empty.caret)).toBe('::callout\n')
    expect(empty.text.slice(empty.caret)).toBe('\n::\n')
  })

  it('writes named slots and puts the caret at the end of the first one', () => {
    const hero = entry({ name: 'hero', slots: ['title', 'description'] })
    const { text, caret } = componentBlock(hero, {}, { title: 'Hello' })

    expect(text).toBe('::hero\n#title\nHello\n\n#description\n\n::\n')
    expect(text.slice(0, caret)).toBe('::hero\n#title\nHello')
  })

  it('appends #default when named slots and a default slot are both present', () => {
    const hero = entry({ name: 'hero', slots: ['title'], hasDefaultSlot: true })
    const { text } = componentBlock(hero, {}, { title: 'Hello', default: 'Body text' })

    expect(text).toBe('::hero\n#title\nHello\n\n#default\nBody text\n\n::\n')
  })
})

describe('findMdcProblems', () => {
  const known = ['card', 'hero']

  it('finds nothing in a well-formed document', () => {
    expect(findMdcProblems('::card\ntext\n::\n', known)).toEqual([])
  })

  it('finds a block that is never closed', () => {
    expect(findMdcProblems('# Title\n\n::card\ntext\n', known)).toEqual([
      { line: 3, kind: 'unclosed', message: '::card is not closed' },
    ])
  })

  it('finds a closing marker with nothing to close', () => {
    expect(findMdcProblems('::card\n::\n::\n', known)).toEqual([
      { line: 3, kind: 'unclosed', message: 'A closing :: has no component to close' },
    ])
  })

  it('finds a component name the palette does not know', () => {
    expect(findMdcProblems('::card\n::\n::foo\n::\n', known)).toEqual([
      { line: 3, kind: 'unknown', message: '::foo is not in the component palette' },
    ])
  })

  it('matches nested and indented blocks by their marker', () => {
    expect(findMdcProblems(':::hero\n  ::card\n  ::\n:::\n', known)).toEqual([])
    expect(findMdcProblems(':::hero\n::\n', known)).toEqual([
      { line: 1, kind: 'unclosed', message: '::hero is not closed' },
      { line: 2, kind: 'unclosed', message: 'A closing :: has no component to close' },
    ])
  })

  it('ignores YAML prop blocks inside components', () => {
    expect(
      findMdcProblems('::card\n---\nitems:\n  - one\n---\ntext\n::\n', known),
    ).toEqual([])
  })

  it('reads props on an opening line', () => {
    expect(findMdcProblems('::card{type="warning"}\n::\n', known)).toEqual([])
  })

  it('ignores markers inside fenced code and inline backticks', () => {
    expect(findMdcProblems('```md\n::card\n::\n```\n', known)).toEqual([])
    expect(findMdcProblems('~~~\n::foo\n~~~\n', known)).toEqual([])
    expect(findMdcProblems('Use `:unknown{a="b"}` safely.\n', known)).toEqual([])
  })

  it('validates inline components against known names', () => {
    expect(findMdcProblems('Text with :card{type="info"} inline.\n', known)).toEqual([])
    expect(findMdcProblems('Text with :unknown{type="info"} inline.\n', known)).toEqual([
      { line: 1, kind: 'unknown', message: ':unknown is not in the component palette' },
    ])
  })
})

describe('discoverContentComponents', () => {
  function srcDir(): string {
    const root = mkdtempSync(join(tmpdir(), 'content-dashboard-palette-'))
    const directory = join(root, 'components', 'content')
    mkdirSync(join(directory, 'marketing'), { recursive: true })
    writeFileSync(
      join(directory, 'SmokeNote.vue'),
      '<script setup lang="ts">\ndefineProps<{ type?: string }>()\n</script>\n<template><div><slot name="footer" /></div></template>',
    )
    writeFileSync(join(directory, 'CardGroup.vue'), '<template><div><slot /></div></template>')
    writeFileSync(
      join(directory, 'marketing', 'Hero.vue'),
      '<template><section><ContentSlot :use="$slots.title" /></section></template>',
    )
    writeFileSync(join(directory, 'notes.txt'), 'not a component')
    return root
  }

  it('lists components recursively, sorted, with props and default/named slots', async () => {
    await expect(discoverContentComponents([srcDir()])).resolves.toEqual([
      {
        name: 'card-group',
        label: 'CardGroup',
        props: [],
        slots: [],
        hasDefaultSlot: true,
        source: 'content',
      },
      {
        name: 'marketing-hero',
        label: 'MarketingHero',
        props: [],
        slots: ['title'],
        hasDefaultSlot: false,
        source: 'content',
      },
      {
        name: 'smoke-note',
        label: 'SmokeNote',
        props: [{ name: 'type', type: 'string', required: false }],
        slots: ['footer'],
        hasDefaultSlot: false,
        source: 'content',
      },
    ])
  })

  it('lists nothing when the directory does not exist', async () => {
    await expect(discoverContentComponents([join(tmpdir(), 'no-such-dir')])).resolves.toEqual([])
  })
})

describe('mergePaletteComponents', () => {
  it('adds option entries and lets them win on a name clash', () => {
    const discovered = [entry({ name: 'smoke-note', label: 'SmokeNote' })]
    const merged = mergePaletteComponents(discovered, [
      {
        name: 'smoke-note',
        label: 'Note',
        description: 'A note',
        props: { type: 'string', cover: 'image' },
        slots: ['footer'],
        hasDefaultSlot: true,
      },
      { name: 'u-button', props: { to: 'string' } },
      { name: '' },
    ])

    expect(merged).toEqual([
      {
        name: 'smoke-note',
        label: 'Note',
        description: 'A note',
        props: [
          { name: 'type', type: 'string', required: false },
          { name: 'cover', type: 'image', required: false },
        ],
        slots: ['footer'],
        hasDefaultSlot: true,
        source: 'option',
      },
      {
        name: 'u-button',
        label: 'u-button',
        description: undefined,
        props: [{ name: 'to', type: 'string', required: false }],
        slots: [],
        hasDefaultSlot: false,
        source: 'option',
      },
    ])
  })

  it('tolerates a missing option list', () => {
    const discovered = [entry()]
    expect(mergePaletteComponents(discovered, undefined as never)).toEqual(discovered)
  })
})
