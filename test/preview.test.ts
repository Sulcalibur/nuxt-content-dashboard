import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '@nuxtjs/mdc/runtime'

// What the preview relies on: the same parser Nuxt Content uses keeps
// frontmatter out of the body, exposes it as data for `{{ $doc.x }}`, and
// turns `::name{prop="value"}` blocks into component nodes.

const document = `---
title: Hello
tags:
  - a
---

# {{ $doc.title }}

::card{type="warning"}
The **card**.
::
`

function tags(nodes: readonly unknown[]): Array<string | undefined> {
  return nodes.map((node) => (node as { tag?: string }).tag)
}

describe('MDC preview parsing', () => {
  it('keeps frontmatter out of the body and exposes it as data', async () => {
    const { data, body } = await parseMarkdown(document, { highlight: false })

    expect(data).toMatchObject({ title: 'Hello', tags: ['a'] })
    expect(JSON.stringify(body)).not.toContain('title: Hello')
    expect(tags(body.children)).toEqual(['h1', 'card'])
  })

  it('keeps a data binding for the renderer to resolve', async () => {
    const { body } = await parseMarkdown(document, { highlight: false })

    expect(JSON.stringify(body.children[0])).toContain('$doc.title')
  })

  it('keeps a component block with its props and slot content', async () => {
    const { body } = await parseMarkdown(document, { highlight: false })
    const card = body.children[1] as { props?: Record<string, unknown> }

    expect(card.props).toMatchObject({ type: 'warning' })
    expect(JSON.stringify(body.children[1])).toContain('card')
  })
})
