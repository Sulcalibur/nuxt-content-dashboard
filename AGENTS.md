# AGENTS.md

Operating manual for an AI agent working in this repo. Everything here was
verified against the files in the repo; if something is not here, check the repo
before assuming it.

## What this is

`nuxt-content-dashboard` is a Nuxt module that adds a Markdown CMS dashboard to
a Nuxt Content app. The dashboard is mounted at `/admin` (configurable), lists
and edits the Markdown/JSON documents under the app's content directory, and
saves through Git: it writes the file, commits it, pushes when a remote is
configured, then optionally pings a deploy hook. Uploads go to media
destinations: folders under `public/`, or S3-compatible buckets such as
Cloudflare R2.

`playground/` is a demo Nuxt app using the module. Its content is an import of
the Sulcalibur Directus site.

Read `docs/SPEC.md` for the agreed scope and work stream, `docs/BRIEF.md` for
the original project brief, and `docs/decisions/DECISION-LOG.md` for why things
are the way they are.

## Stack

- Nuxt 4 (`nuxt` `^4.7.1`) with Vue 3.
- `@nuxt/content` `^3.17.0` for the content layer and `better-sqlite3` as its
  local SQLite driver.
- `@nuxt/ui` v4 for the dashboard UI (Tailwind CSS based).
- `@aws-sdk/client-s3` as a dependency, imported dynamically by the S3 media
  driver so it stays out of the server bundle until an S3 destination is used.
- Playground extras: `@nuxtjs/seo`, `@nuxt/fonts`, `@nuxt/image`.
- pnpm (`pnpm-lock.yaml`), TypeScript 5.9 (pinned: newer majors are not yet
  supported by vue-tsc/typescript-eslint), Vitest, ESLint + Prettier.

## Commands

| Command | What it does |
|---|---|
| `pnpm install` | Install deps (the package has no lifecycle scripts) |
| `pnpm dev` | Prepare the module's types, then the playground dev server on http://localhost:3000 |
| `pnpm dev:build` | Prepare the module's types, then an SSR build of the playground |
| `pnpm dev:prepare` | Write the module's `.nuxt` types (`nuxt-module-build prepare`) |
| `pnpm generate` | Prepare the module's types, then static generation of the playground (verified passing) |
| `pnpm build` | Build the module into `dist/` |
| `pnpm lint` / `pnpm lint:fix` | ESLint / ESLint with fixes |
| `pnpm typecheck` | `nuxt-module-build prepare`, then `vue-tsc --noEmit` |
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
| `src/runtime/app/components/` | Admin UI components (shell, document tree, save status, diff, frontmatter, history, preview, palette) |
| `src/runtime/app/mdc/` | MDC preview, registered only in apps with `@nuxt/content` |
| `src/runtime/app/composables/` | Typed API client |
| `src/runtime/app/utils/` | Pure helpers: page types (blueprints) and their resolver, MDC blocks and checks, palette entries, component source parsing, snippets, asset classification and drag payloads |
| `src/palette-discovery.ts` | Reads the host's `components/content/` for the palette |
| `src/runtime/server/api/` | Admin API handlers under `/api/content-dashboard` |
| `src/runtime/server/utils/` | Session auth, path safety, document IO, Git/deploy, media destinations and drivers |
| `playground/app/` | Demo public site (pages, layout, styles) |
| `playground/content/` | Imported content: `blog/`, `categories/`, `photos/`, `micro-posts/`, `landing/` |
| `playground/public/uploads/` | Imported/uploaded assets (the default media destination) |
| `playground/content.config.ts` | Content collections and schemas |
| `playground/nuxt.config.ts` | Playground config (registers the module) |
| `test/` | Vitest unit tests |
| `docs/SPEC.md`, `docs/BRIEF.md`, `docs/decisions/DECISION-LOG.md` | Scope and work stream, background, decisions |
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
- Media: uploads go to `contentDashboard.media.destinations`; the first is the
  default. A `local` destination is a folder (usually under `public/`) whose
  uploads are committed; an `s3` destination is an S3-compatible bucket (R2
  first) whose uploads are not. `utils/media.ts` holds the drivers,
  `utils/media-path.ts` and `utils/media-config.ts` are pure and unit tested.
- Page types: `contentDashboard.types` (resolved by `utils/page-types.ts`)
  decide the Frontmatter form, the New dialog and the draft toggle per
  document. The playground's types are in `playground/page-types.ts` and a
  test resolves them, so keep that file valid. The form edits YAML through
  `yaml`'s document API (never re-stringify the parsed object) so comments
  and key order survive.
- Redeploy: after a successful push, POST to `deployHookUrl` when configured.
- Preview: Write / Split / Preview layouts. The preview parses the unsaved text
  with `@nuxtjs/mdc` and renders it through the host's `ContentRenderer` (Site
  style), as plain HTML in a neutral wrapper (Formatted), or shows the saved
  route in an iframe (Live page). The module registers one component under the
  name `AdminPreviewMdc`: the MDC renderer, or `AdminPreviewBasic` (`marked`)
  when the host has no `@nuxt/content`.
- Palette: `src/palette-discovery.ts` reads the host's `components/content/`
  at build time and `contentDashboard.components` adds manual entries; both go
  into public runtime config. The editor inserts MDC blocks built by
  `utils/mdc.ts` and lists problems found by `findMdcProblems`. Palette rows
  are also draggable: `drag.ts` defines the payload and `index.vue` handles
  the drop on the editor (`onDrop`/`dropBlock`). A prop-less component or
  snippet travels as `{ kind: 'insert' }`; a component with props travels as
  `{ kind: 'component', name }` and the page opens the palette form through
  `paletteRef.chooseByName`, inserting at the saved drop range. The media
  library is a grid of tiles built with `utils/assets.ts` (image previews,
  type icons, asset Markdown); `dropRange` is what makes a drop insert where
  the cursor was.
- Media library: `index.vue`'s media modal is a searchable grid; clicking a
  tile inserts image Markdown for pictures and a link for anything else, or
  fills the waiting field when `mediaPick` is set. Frontmatter media fields
  show a thumbnail for image URLs that load (`isImageUrl`).
- Checks: MDC problems are computed in the browser; links and images are
  checked by `POST /check` (`utils/links.ts`) against the content directory
  and the local media destinations.
- Commit options: a save may carry `message`, `push` and `author`; they are
  validated by `utils/commit-options.ts` and applied in `utils/git.ts`.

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
- Media never goes to `content/`: Nuxt Content does not serve that directory, so
  a file there 404s on the site. The default destination is `public/uploads`.
- The root `tsconfig.json` extends `.nuxt/tsconfig.json`, which
  `nuxt-module-build prepare` generates. The playground commands and
  `pnpm typecheck` run it first, because without it Vite cannot transform the
  module's own `src/` files on a fresh checkout. After changing what the module
  writes to `runtimeConfig`, run `pnpm dev:prepare` or the types stay stale.
  Nuxt widens unions in those types, so the media options are asserted once, in
  `utils/media-options.ts`.
- SVG uploads are blocked unless `contentDashboard.media.svg` is `'allow'`:
  an SVG is served from the site's own origin and can carry scripts.
- Nuxt rewrites every `null` and `undefined` in runtime config to `""`
  (`provideFallbackValues` in `@nuxt/schema`), and module options in
  `nuxt.config` reach `setup` already rewritten the same way. Leave optional
  keys out instead of setting them to `null`; read options by type or
  truthiness. `test/page-types.test.ts` replays the rewrite (DR-028).
- The module's frontmatter form stores fields in a `yaml` document, so editing
  one field rewrites only that key; do not go back to `parse`/`stringify` of
  the whole object or comments and key order are lost.
- The dashboard's own stylesheet (`src/dashboard-css.ts`, generated as
  `nuxt-content-dashboard.css`) is scoped by the class the admin pages put on
  `<html>`. It paints the surface with `--ui-bg`/`--ui-text` (a host's `body`
  background must not show through in dark mode), sets `color-scheme`, raises
  dark `--ui-text-dimmed` for contrast and hides DevTools. Do not use a bare
  `<code>` element in dashboard markup: a host's unlayered `code` rule beats
  Tailwind utilities, which live in `@layer utilities`, so the chip goes white
  in dark mode (DR-029).
- Nuxt Content registers `components/content/` when the server starts: a
  component added to a directory that did not exist yet needs a dev-server
  restart.
- The playground dev server does not restart when `src/module.ts` changes (the
  file is outside the playground): restart `pnpm dev` after changing module
  options, routes or Vite plugins. Runtime components and server utils
  hot-reload.
- The module's Tailwind source is added by a Vite plugin
  (`src/tailwind-source.ts`) that must stay first in `config.plugins`:
  Tailwind's own Vite plugin is a `pre` plugin and reads the stylesheet before
  later plugins in dev.
- A content component whose name matches another global component (Nuxt UI's
  `Card`, for example) may resolve to the other one.
- No Git remote is configured in this checkout yet, so saves commit locally
  and report `pushed: false` with a warning.
- The imported blog images point at `cms.sulcalibur.com`; those files are not
  publicly readable, so they may not render.
- `playground/content/landing/site-settings.json` is authored with an inline
  `<span>` in `heroTitle`; the homepage parses that one tag rather than using
  `v-html`.
- Generated directories are gitignored: never edit `.nuxt/`, `.output/`,
  `.data/` or `dist/`; change the source files instead.
