# AGENTS.md

Operating manual for an AI agent working in this repo. Everything here was
verified against the files in the repo; if something is not here, check the repo
before assuming it.

## What this is

`nuxt-content-dashboard` is a Nuxt module that adds a Markdown CMS dashboard to
a Nuxt Content app. The dashboard is mounted at `/admin` (configurable), lists
and edits the Markdown/JSON documents under the app's content directory, and
saves through Git: it writes the file, commits it, pushes when a remote is
configured, then optionally pings a deploy hook.

`playground/` is a demo Nuxt app using the module. Its content is an import of
the Sulcalibur Directus site.

Read `docs/SPEC.md` for the agreed scope and `docs/BRIEF.md` for the original
project brief.

## Stack

- Nuxt 4 (`nuxt` `^4.7.1`) with Vue 3.
- `@nuxt/content` `^3.17.0` for the content layer and `better-sqlite3` as its
  local SQLite driver.
- `@nuxt/ui` v4 for the dashboard UI (Tailwind CSS based).
- Playground extras: `@nuxtjs/seo`, `@nuxt/fonts`, `@nuxt/image`.
- pnpm (`pnpm-lock.yaml`), TypeScript 5.9 (pinned: newer majors are not yet
  supported by vue-tsc/typescript-eslint), Vitest, ESLint + Prettier.

## Commands

| Command | What it does |
|---|---|
| `pnpm install` | Install deps; `postinstall` runs `nuxt prepare` |
| `pnpm dev` | Dev server for the playground on http://localhost:3000 |
| `pnpm dev:build` | SSR build of the playground |
| `pnpm generate` | Static generation of the playground (verified passing) |
| `pnpm build` | Build the module into `dist/` |
| `pnpm lint` / `pnpm lint:fix` | ESLint / ESLint with fixes |
| `pnpm typecheck` | `vue-tsc --noEmit` |
| `pnpm test` | Vitest unit tests |

The dashboard needs a password. For local dev:

```bash
NUXT_CONTENT_DASHBOARD_PASSWORD=dev pnpm dev   # then open /admin
```

Optional: `NUXT_CONTENT_DASHBOARD_SESSION_SECRET`,
`NUXT_CONTENT_DASHBOARD_DEPLOY_HOOK`. See `.env.example`.

## Directory map

| Path | Purpose |
|---|---|
| `src/module.ts` | Module definition, options, runtimeConfig, page/API registration |
| `src/runtime/app/pages/admin/` | Dashboard pages (`index.vue`, `login.vue`) |
| `src/runtime/app/components/` | Admin UI components (document tree, save status) |
| `src/runtime/app/composables/` | Typed API client |
| `src/runtime/app/layouts/` | Admin layout (wraps pages in `UApp`) |
| `src/runtime/server/api/` | Admin API handlers under `/api/content-dashboard` |
| `src/runtime/server/utils/` | Session auth, path safety, document IO, Git/deploy |
| `playground/app/` | Demo public site (pages, layout, styles) |
| `playground/content/` | Imported content: `blog/`, `categories/`, `photos/`, `micro-posts/`, `landing/` |
| `playground/public/uploads/` | Imported/uploaded assets |
| `playground/content.config.ts` | Content collections and schemas |
| `playground/nuxt.config.ts` | Playground config (registers the module) |
| `test/` | Vitest unit tests |
| `docs/SPEC.md`, `docs/BRIEF.md` | Scope and background |
| `.data/`, `.nuxt/`, `.output/`, `dist/` | Generated, gitignored |

## Content model (playground)

`playground/content.config.ts` defines:

- `content` (`type: 'page'`, source `**/*.md`): title, description, date,
  categories, tags, draft, cover, post type/colour fields, photo fields
  (`image`, `alt`, `location`, `camera`), micro-post fields (`bluesky`).
- `landing` (`type: 'data'`, source `landing/*.json`): site settings and home.
- `categories` (`type: 'data'`, source `categories/*.json`): one JSON per
  category (`name`, `slug`, `description`, `color`).

Data collections wrap their JSON payload in `meta`; query them with
`queryCollection(name).all()` and read `entry.meta` (they have no `path`
column). Page collections do have `path`, `title`, etc.

## Admin architecture

- Auth: shared password (`NUXT_CONTENT_DASHBOARD_PASSWORD`), HMAC-signed
  httpOnly cookie, constant-time comparison.
- API: `/api/content-dashboard/{login,logout,session,documents,...}`; all but
  login require the session.
- Path safety: every client path is normalised and must stay inside the content
  directory; only `.md`, `.mdx`, `.json`, `.yml`, `.yaml` are editable.
- Git save: the work tree is found by walking up from the content directory;
  only the edited file is staged (`git add -- <file>`, never `-A`). If Git fails
  the file is still saved and the API returns warnings.
- Redeploy: after a successful push, POST to `deployHookUrl` when configured.

## Conventions

- Vue SFCs: `<script setup lang="ts">` first, then `<template>`.
- TypeScript: 2-space indent, single quotes, no semicolons, trailing commas in
  multiline objects.
- Use Nuxt UI components and semantic colours (`text-muted`, `bg-default`, …),
  never raw palette colours, for dashboard UI.
- Keep module runtime code framework-agnostic of the playground: it must work
  in any host app with `@nuxt/ui` and `@nuxt/content`.

## Verifying a change

1. `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
2. `pnpm dev`, then check `/admin` (login, edit, save) and the affected public
   page; for content changes confirm the page renders and links resolve.
3. `pnpm generate` must pass (it is the static deployment path).
4. Done means all of the above pass and no generated directory was hand-edited.

## Gotchas

- Admin writes and Git commits need a Node server with a real checkout; a
  static deployment serves the public site read-only.
- No Git remote is configured in this checkout yet, so saves commit locally
  and report `pushed: false` with a warning.
- The imported blog images point at `cms.sulcalibur.com`; those files are not
  publicly readable, so they may not render.
- `playground/content/landing/site-settings.json` is authored with an inline
  `<span>` in `heroTitle`; the homepage parses that one tag rather than using
  `v-html`.
- Generated directories are gitignored: never edit `.nuxt/`, `.output/`,
  `.data/` or `dist/`; change the source files instead.
