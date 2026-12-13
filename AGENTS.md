# AGENTS.md

Operating manual for an AI agent working in this repo. Everything here was
verified against the files in the repo; if something is not here, check the repo
before assuming it.

## What this is

`nuxt-content-dashboard` is a Nuxt module: a CMS dashboard at `/admin` for
sites built on Nuxt Content (edit Markdown documents, media uploads, draft /
publish). `playground/` is a Nuxt app that runs the module against real
content; it started life as `nuxtcms`, a small file-based content browser whose
sample content is branded "DayDeskr".

Read `docs/SPEC.md` for the agreed module spec and `docs/BRIEF.md` for the
original app brief.

## Stack

- Nuxt 4 (`nuxt` `^4.7.1`) with Vue 3 and Vue Router.
- `@nuxt/content` `^3.17.0` for the content layer of the playground.
- `better-sqlite3` `^13.2.0` as the local SQLite driver behind Nuxt Content
  (optional peer of `@nuxt/content`, kept as a dev dependency).
- `@nuxt/module-builder` `^1.0.4` to build the module into `dist/`.
- Plain hand-written CSS in `playground/app/assets/main.css` (no Tailwind, no UI
  library).
- ESLint (`@nuxt/eslint` + `@nuxt/eslint-config`), Prettier, Vitest,
  `vue-tsc`, TypeScript 5.9.
- pnpm (`pnpm-lock.yaml`, lockfileVersion 9.0). No `packageManager` field pins a
  pnpm version.

## Commands

| Command | What it does |
|---|---|
| `pnpm install` | Install dependencies |
| `pnpm dev` | Playground dev server on http://localhost:3000 |
| `pnpm dev:build` | Production (SSR) build of the playground |
| `pnpm generate` | Static generation of the playground (currently **fails**, see Gotchas) |
| `pnpm build` | Build the module into `dist/` (`nuxt-module-build build`) |
| `pnpm prepack` | Same as `pnpm build`, run before publishing |
| `pnpm lint` | ESLint over the repo |
| `pnpm lint:fix` | ESLint with `--fix` |
| `pnpm typecheck` | `vue-tsc --noEmit` for `src/` and `test/` |
| `pnpm test` | Vitest unit tests |

`pnpm typecheck` needs the generated `.nuxt/tsconfig.json`; run
`pnpm nuxt-module-build prepare` (or `pnpm build`) once after installing.

## Directory map

| Path | Purpose |
|---|---|
| `src/module.ts` | Module definition, options and runtime config wiring |
| `src/runtime/` | Module runtime code (dashboard pages, server routes) - empty for now |
| `test/module.test.ts` | Unit tests for the module options and runtime config |
| `playground/app/app.vue` | Playground shell: header, sidebar content tree, `<NuxtPage />` |
| `playground/app/pages/index.vue` | Overview page listing every `content` document |
| `playground/app/pages/[...slug].vue` | Catch-all: renders one document by route path, 404 if missing |
| `playground/app/assets/main.css` | All playground styles and design tokens |
| `playground/content/**/*.md` | Markdown documents (`content` collection, type `page`) |
| `playground/content/landing/*.json` | Structured landing data (`landing` collection, type `data`) |
| `playground/content.config.ts` | Collection definitions and frontmatter schema |
| `playground/nuxt.config.ts` | Registers `../src/module` and `@nuxt/content`, CSS, head metadata |
| `playground/.data/content/contents.sqlite` | Generated content database (gitignored) |
| `.nuxt/`, `dist/`, `playground/.nuxt/`, `playground/.output/`, `playground/.data/` | Generated build artifacts (gitignored) |
| `README.md` | Module install, usage, options and playground commands |
| `docs/SPEC.md` | Agreed module spec |
| `docs/BRIEF.md` | Original app brief |

There is no `playground/package.json`: the playground resolves dependencies from
the root `node_modules`. There are no `playground/server/` routes,
`components/`, `composables/`, `stores/`, `middleware/`, `plugins/` or `public/`
directories yet. Do not invent them.

## Content model (playground)

`playground/content.config.ts` defines two collections:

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

## Module options and environment

`src/module.ts` uses `configKey: 'contentDashboard'`:

| Option | Default |
|---|---|
| `adminPath` | `/admin` |
| `password` | `undefined` |
| `sessionSecret` | `undefined` |
| `uploadsDir` | `public/uploads` |
| `maxUploadSize` | `10485760` (10MB) |

`NUXT_CONTENT_DASHBOARD_PASSWORD` and `NUXT_CONTENT_DASHBOARD_SESSION_SECRET`
are read as fallbacks for `password` / `sessionSecret`. `adminPath` is exposed
in public runtime config; `uploadsDir` and the credentials only in private
runtime config. The playground itself needs no environment variables.

## Conventions the code follows

- Vue SFCs use `<script setup lang="ts">` first, then `<template>`.
- Data loading uses top-level `await useAsyncData('<stable-key>', () => ...)`
  with Nuxt Content helpers: `queryCollection('content')...` and
  `queryCollectionNavigation('content')`.
- TypeScript style: 2-space indent, single quotes, **no semicolons**, trailing
  commas in multiline objects (enforced by `.prettierrc`; ESLint stylistic rules
  are off).
- CSS class names are kebab-case with BEM-like modifiers
  (`.side-link`, `.side-link--child`, `.title--doc`). Colours, fonts and sizes
  come from CSS custom properties in `:root`.
- Collections are lowercase singular names (`content`, `landing`).

## Verifying a change

1. `pnpm build` completes without errors.
2. `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
3. `pnpm dev:build` completes without errors.
4. `pnpm dev`, then load `/` and the affected document path; the sidebar entry
   appears with the expected title and the page renders (HTTP 200, correct
   `<title>`).
5. For content changes: the file is in the right place
   (`playground/content/<path>.md` maps to `/<path>`), frontmatter is valid
   YAML, and internal links resolve to pages that exist.
6. `pnpm generate` passes if the change touches navigation or links (it does
   not pass today; see below).

Done means: build, lint, typecheck and tests pass, the page is reachable in dev
with no 404 and no console/server errors, and no generated directory (`.nuxt`,
`dist`, `.output`, `.data`) was hand-edited.

## Gotchas

- **`pnpm generate` fails today** (verified): prerendering fails for `/pages`,
  `/pages/design-system` (sidebar links to directory paths with no
  `index.md`) and `/browse` (linked from `content/homepage/index.md`, no such
  page). `pnpm dev:build` and `pnpm dev` are fine.
- **The `landing` collection is unused.** `playground/content/landing/*.json`
  is indexed, but no page queries it; only the `content` collection is
  rendered. The `/early-access`, `/hosts` and `/concept` URLs referenced inside
  those JSON files do not exist in the app.
- **Brand mismatch.** The playground chrome says "Nuxt CMS"; all sample
  content is DayDeskr marketing copy.
- **Stale design-system doc.** `playground/content/pages/design-system/ucard.md`
  documents a `UCardFlexible` component (props, animations, Tailwind classes)
  that does not exist anywhere in this repo.
- **Fonts are never loaded.** `main.css` references Instrument Sans, IBM Plex
  Mono and Archivo, but there is no `@font-face`, `@import` or font module, so
  the browser falls back to system fonts.
- **Sidebar limitations.** `app.vue` renders only two levels and duplicates
  entries for index documents (e.g. `/faq` twice); deeper docs such as
  `/pages/design-system/ucard` are not listed.
- Generated directories are gitignored: never edit `.nuxt/`, `dist/`,
  `.output/` or `.data/`; change the source files instead.
