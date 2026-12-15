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

  it('reads named slots in source order, without the default one', () => {
    const { slots } = parseComponentSource(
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
  })

  it('returns no props and no slots for a component it cannot read', () => {
    expect(parseComponentSource('Plain.vue', '<template><div /></template>')).toEqual({
      name: 'plain',
      label: 'Plain',
      props: [],
      slots: [],
    })
  })

  it.each([
    ['SmokeNote.vue', 'smoke-note'],
    ['CardGroup.vue', 'card-group'],
    ['ProseA.vue', 'prose-a'],
    ['note-card.vue', 'note-card'],
  ])('turns %s into ::%s', (file, name) => {
    expect(parseComponentSource(file, '').name).toBe(name)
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
  const alert = entry({
    props: [
      { name: 'type', type: 'string', required: false },
      { name: 'count', type: 'number', required: false },
      { name: 'flag', type: 'boolean', required: false },
      { name: 'items', type: 'json', required: false },
    ],
  })

  it('writes every prop kind in MDC form', () => {
    const { text } = componentBlock(
      alert,
      { type: 'warn "ing"', count: 3, flag: true, items: '["a","b"]' },
      {},
    )

    expect(text).toBe(
      '::alert{type="warn \\"ing\\"" count=3 flag :items=\'["a","b"]\'}\n\n::\n',
    )
  })

  it('leaves out empty, false and non-numeric values', () => {
    const { text } = componentBlock(alert, { type: '', count: 'x', flag: false }, {})
    expect(text).toBe('::alert\n\n::\n')
  })

  it('keeps a single quote inside a JSON prop valid', () => {
    const { text } = componentBlock(alert, { items: "['a']" }, {})
    expect(text).toBe("::alert{:items='[\\u0027a\\u0027]'}\n\n::\n")
  })

  it('puts the caret on the blank line of an empty block', () => {
    const { text, caret } = componentBlock(entry(), {}, {})
    expect(text.slice(0, caret)).toBe('::alert\n')
    expect(text.slice(caret)).toBe('\n::\n')
  })

  it('writes named slots and puts the caret at the end of the first one', () => {
    const hero = entry({ name: 'hero', slots: ['title', 'description'] })
    const { text, caret } = componentBlock(hero, {}, { title: 'Hello' })

    expect(text).toBe('::hero\n#title\nHello\n\n#description\n\n::\n')
    expect(text.slice(0, caret)).toBe('::hero\n#title\nHello')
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

  it('matches nested blocks by their marker', () => {
    expect(findMdcProblems(':::hero\n::card\n::\n:::\n', known)).toEqual([])
    expect(findMdcProblems(':::hero\n::\n', known)).toEqual([
      { line: 1, kind: 'unclosed', message: '::hero is not closed' },
      { line: 2, kind: 'unclosed', message: 'A closing :: has no component to close' },
    ])
  })

  it('reads props on an opening line', () => {
    expect(findMdcProblems('::card{type="warning"}\n::\n', known)).toEqual([])
  })

  it('ignores markers inside fenced code', () => {
    expect(findMdcProblems('```md\n::card\n::\n```\n', known)).toEqual([])
    expect(findMdcProblems('~~~\n::foo\n~~~\n', known)).toEqual([])
  })

  it('ignores inline components', () => {
    expect(findMdcProblems('Text with :card{type="info"} inline.\n', known)).toEqual([])
  })
})

describe('discoverContentComponents', () => {
  function srcDir(): string {
    const root = mkdtempSync(join(tmpdir(), 'content-dashboard-palette-'))
    const directory = join(root, 'components', 'content')
    mkdirSync(directory, { recursive: true })
    writeFileSync(
      join(directory, 'SmokeNote.vue'),
      '<script setup lang="ts">\ndefineProps<{ type?: string }>()\n</script>\n<template><div><slot name="footer" /></div></template>',
    )
    writeFileSync(join(directory, 'CardGroup.vue'), '<template><div><slot /></div></template>')
    writeFileSync(join(directory, 'notes.txt'), 'not a component')
    return root
  }

  it('lists the components in the directory, sorted, with their props and slots', async () => {
    await expect(discoverContentComponents([srcDir()])).resolves.toEqual([
      {
        name: 'card-group',
        label: 'CardGroup',
        props: [],
        slots: [],
        source: 'content',
      },
      {
        name: 'smoke-note',
        label: 'SmokeNote',
        props: [{ name: 'type', type: 'string', required: false }],
        slots: ['footer'],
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
        source: 'option',
      },
      {
        name: 'u-button',
        label: 'u-button',
        description: undefined,
        props: [{ name: 'to', type: 'string', required: false }],
        slots: [],
        source: 'option',
      },
    ])
  })

  it('tolerates a missing option list', () => {
    const discovered = [entry()]
    expect(mergePaletteComponents(discovered, undefined as never)).toEqual(discovered)
  })
})
