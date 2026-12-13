# AGENTS.md

Operating manual for an AI agent working in this repo. Everything here was
verified against the files in the repo; if something is not here, check the repo
before assuming it.

## What this is

`nuxtcms` ("Nuxt CMS") is a small file-based CMS: Markdown and JSON live in
`content/`, Nuxt Content indexes them into SQLite, and two Nuxt pages render
them. There is no admin panel, no external CMS and no database server. The
sample content is branded "DayDeskr" (hourly workspace booking), but the app
itself is a generic content browser.

Read `docs/BRIEF.md` for purpose, data flow, known gaps and open questions.

## Stack

- Nuxt 4 (`nuxt` `^4.7.0`, resolved 4.7.1) with Vue 3 and Vue Router.
- `@nuxt/content` `^3.16.0` (resolved 3.17.0) for the content layer.
- `better-sqlite3` `^13.2.0` as the local SQLite driver behind Nuxt Content.
- Plain hand-written CSS in `app/assets/main.css` (no Tailwind, no UI library).
- pnpm (`pnpm-lock.yaml`, lockfileVersion 9.0). No `packageManager` field pins a
  pnpm version.

No Docker, CI, lint, formatter or test tooling exists in the repo.

## Commands

Only these scripts exist (`package.json`):

| Command | What it does |
|---|---|
| `pnpm install` | Install deps; `postinstall` runs `nuxt prepare` |
| `pnpm dev` | Dev server on http://localhost:3000 (verified working) |
| `pnpm build` | SSR build into `.output/` (verified working) |
| `pnpm preview` | Preview the built output |
| `pnpm generate` | Static generation (currently **fails**, see Gotchas) |

There is no `test`, `lint` or `typecheck` script. Do not claim to have run one.
`nuxi typecheck` is not usable out of the box because `vue-tsc` is not installed.

## Directory map

| Path | Purpose |
|---|---|
| `app/app.vue` | Root layout: header, sidebar content tree, `<NuxtPage />` |
| `app/pages/index.vue` | Overview page listing every `content` document |
| `app/pages/[...slug].vue` | Catch-all: renders one document by route path, 404 if missing |
| `app/assets/main.css` | All styles and design tokens (single stylesheet) |
| `content/**/*.md` | Markdown documents (`content` collection, type `page`) |
| `content/landing/*.json` | Structured landing data (`landing` collection, type `data`) |
| `content.config.ts` | Collection definitions and frontmatter schema |
| `nuxt.config.ts` | Module list, global CSS, head metadata |
| `README.md` | Short human-facing overview |
| `docs/BRIEF.md` | Detailed project brief |
| `.data/content/contents.sqlite` | Generated content database (gitignored) |
| `.nuxt/`, `.output/` | Generated build artifacts (gitignored) |

There are no `server/` routes, `components/`, `composables/`, `stores/`,
`middleware/`, `plugins/`, `public/` or `tests/` directories. Do not invent them.

## Content model

`content.config.ts` defines two collections:

- `content` (`type: 'page'`, source `**/*.md`): optional frontmatter
  `title` and `description` (both `z.string().optional()`).
- `landing` (`type: 'data'`, source `landing/*.json`): no explicit schema.

Routing is path-based: `content/faq/index.md` is served at `/faq`,
`content/pages/about.md` at `/pages/about`. When frontmatter `title` or
`description` is absent, Nuxt Content derives them from the first H1 and first
paragraph (verified: `content/homepage/index.md` renders as "Welcome to
DayDeskr" in the sidebar).

Markdown is rendered with `ContentRenderer`; the page template prints
`doc.title` as the H1 and CSS hides the H1 inside rendered prose
(`.prose h1 { display: none }`).

## CMS / backend and environment variables

The "CMS" is the filesystem: `content/` is the source of truth, indexed by Nuxt
Content into `.data/content/contents.sqlite` through `better-sqlite3`. It does
**not** talk to Directus or any other external backend.

No environment variables are required for local dev or build. `.env` is
gitignored, and the repo contains no `.env` file or `.env.example`, so none can
be verified or should be invented. `nuxt.config.ts` sets no `runtimeConfig`.

## Conventions the code follows

- Vue SFCs use `<script setup lang="ts">` first, then `<template>`.
- Data loading uses top-level `await useAsyncData('<stable-key>', () => ...)`
  with Nuxt Content helpers: `queryCollection('content')...` and
  `queryCollectionNavigation('content')`.
- TypeScript style in the repo: 2-space indent, single quotes, **no
  semicolons**, trailing commas in multiline objects.
- CSS class names are kebab-case with BEM-like modifiers
  (`.side-link`, `.side-link--child`, `.title--doc`). Colours, fonts and sizes
  come from CSS custom properties in `:root`.
- Collections are lowercase singular names (`content`, `landing`).
- There is no commit history to inspect: this checkout has no `.git` directory,
  so a commit style cannot be verified.

## Verifying a change

There is no automated test suite. A change is verified by:

1. `pnpm build` completes without errors.
2. `pnpm dev`, then load `/` and the affected document path; the sidebar entry
   appears with the expected title and the page renders (HTTP 200, correct
   `<title>`).
3. For content changes: the file is in the right place (`content/<path>.md`
   maps to `/<path>`), frontmatter is valid YAML, and internal links resolve to
   pages that exist.
4. `pnpm generate` passes if the change touches navigation or links (it does
   not pass today; see below).

Done means: build passes, the page is reachable in dev with no 404 and no
console/server errors, and no generated directory (`.nuxt`, `.output`, `.data`)
was hand-edited.

## Gotchas

- **Not a git repository.** Despite being described as a git worktree, this
  checkout has no `.git`; `git status` fails. Do not assume git history, and do
  not try to commit.
- **`pnpm generate` fails today** (verified): prerendering fails for `/pages`,
  `/pages/design-system` (sidebar links to directory paths with no
  `index.md`) and `/browse` (linked from `content/homepage/index.md`, no such
  page). `pnpm build` and `pnpm dev` are fine.
- **The `landing` collection is unused.** `content/landing/*.json` is indexed,
  but no page queries it; only the `content` collection is rendered. The
  `/early-access`, `/hosts` and `/concept` URLs referenced inside those JSON
  files do not exist in the app.
- **Brand mismatch.** The app chrome says "Nuxt CMS"; all sample content is
  DayDeskr marketing copy.
- **Stale design-system doc.** `content/pages/design-system/ucard.md` documents
  a `UCardFlexible` component (props, animations, Tailwind classes) that does
  not exist anywhere in this repo.
- **Fonts are never loaded.** `main.css` references Instrument Sans, IBM Plex
  Mono and Archivo, but there is no `@font-face`, `@import` or font module, so
  the browser falls back to system fonts.
- **Sidebar limitations.** `app.vue` renders only two levels and duplicates
  entries for index documents (e.g. `/faq` twice); deeper docs such as
  `/pages/design-system/ucard` are not listed.
- Generated directories are gitignored: never edit `.nuxt/`, `.output/` or
  `.data/`; change the source files instead.
