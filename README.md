# Nuxt CMS

A small, file-based CMS built on **Nuxt 4 + Nuxt Content**.

Every document lives in `content/` as Markdown or JSON, is indexed by Nuxt
Content, and is rendered by the app. There is no database to run and no admin
panel to maintain: editing a file is editing the CMS.

## Run

```bash
pnpm install
pnpm dev        # http://localhost:3000
```

## Build / preview

```bash
pnpm build
pnpm preview
```

Static output:

```bash
pnpm generate
```

## Where things live

| Path | Purpose |
|---|---|
| `content/**/*.md` | Documents rendered as pages |
| `content/landing/*.json` | Structured landing-page data |
| `content.config.ts` | Collections and schemas |
| `app/pages/index.vue` | Content overview |
| `app/pages/[...slug].vue` | Renders any document by path |

## Adding content

Create a Markdown file under `content/`, for example
`content/pages/new-note.md`:

```md
---
title: New note
description: Optional summary
---

# New note

Your content here.
```

It appears in the sidebar and is served at `/pages/new-note`.
