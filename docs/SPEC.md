# Spec: nuxt-content-dashboard

Status: agreed with the owner on 2026-12-13. This spec supersedes the open
questions in `docs/BRIEF.md`.

## Problem

`nuxtcms` started as a one-off content browser on Nuxt Content. The owner wants
a reusable **Nuxt module**: a CMS dashboard at `/admin` that reads and writes the
Markdown files Nuxt Content already indexes, plus a playground app that proves
it on real content. Editing a file should no longer require a text editor and a
deploy.

## Decisions

- **Module name:** `nuxt-content-dashboard` (checked free on npm; `nuxt-cms` and
  `nuxt-content-editor` are taken).
- **Module scope:** dashboard UI + HTTP API. Public site rendering stays in the
  playground (it is app-specific).
- **Admin location:** `/admin` by default, configurable with the `adminPath`
  module option.
- **Auth:** shared password from `NUXT_CONTENT_DASHBOARD_PASSWORD` (module
  option fallback for local dev), signed httpOnly cookie session. No accounts.
- **Admin v1 features:** list + view documents, edit Markdown body and
  frontmatter, create / delete / rename, media uploads, draft / publish status.
- **Deployment:** both. The public site must work as a static build
  (`pnpm generate`); the admin writes to disk and therefore needs a Node server.
- **Sample content:** import the current Sulcalibur Directus content once into
  the playground (blog posts + categories, photos, micro posts, site settings /
  home). DayDeskr copy is replaced. Comments, users and the game leaderboard
  are not imported.
- **Git:** initialise a repository in this checkout.

## Architecture

Standard Nuxt module layout (`@nuxt/module-builder`):

```
src/module.ts                  # module definition + options
src/runtime/app/pages/admin/    # dashboard pages (login, index, editor, media)
src/runtime/app/components/admin/
src/runtime/app/composables/
src/runtime/server/api/        # admin API handlers
src/runtime/server/utils/      # auth, path safety, frontmatter helpers
playground/
  nuxt.config.ts
  content.config.ts
  app/                         # public site
  content/                     # imported Sulcalibur content
  public/uploads/              # imported images + media uploads
docs/SPEC.md
```

### Module options

| Option | Default | Purpose |
|---|---|---|
| `adminPath` | `/admin` | Where the dashboard is mounted |
| `password` | `undefined` | Fallback when the env var is missing (dev only) |
| `sessionSecret` | derived | Cookie signing; `NUXT_CONTENT_DASHBOARD_SESSION_SECRET` overrides |
| `uploadsDir` | `public/uploads` | Where media uploads are written |
| `maxUploadSize` | `10MB` | Upload limit |

Environment variables: `NUXT_CONTENT_DASHBOARD_PASSWORD`,
`NUXT_CONTENT_DASHBOARD_SESSION_SECRET`.

### API

All routes under `/api/content-dashboard`, JSON, cookie auth except login.

| Method | Route | Purpose |
|---|---|---|
| POST | `/login` | `{ password }` → session cookie |
| POST | `/logout` | Clear session |
| GET | `/session` | `{ authenticated: boolean }` |
| GET | `/documents` | List documents from the content tree |
| GET | `/documents/[...path]` | Raw file + parsed frontmatter + body |
| PUT | `/documents/[...path]` | Save frontmatter + body |
| POST | `/documents` | Create `{ path, frontmatter, body }` |
| DELETE | `/documents/[...path]` | Delete file |
| POST | `/documents/[...path]/rename` | `{ to }` |
| GET | `/media` | List uploaded files |
| POST | `/media` | Multipart upload |
| DELETE | `/media/[...path]` | Delete upload |

Security rules:

- Every path is normalised and resolved; `..`, absolute paths, null bytes and
  symlink escapes outside the content/uploads directory are rejected (403).
- Only `.md`, `.json`, `.yml`, `.yaml` are editable as documents; uploads are
  limited to image types (png, jpg, jpeg, gif, webp, svg, avif) and the size
  limit.
- Password comparison is constant-time; cookie is httpOnly, sameSite=lax,
  secure in production, 7-day expiry signed with HMAC.
- API returns 401 when unauthenticated; admin pages redirect to the login page.

### Document format

Markdown with YAML frontmatter (`title`, `description`, `draft`, plus arbitrary
fields). Saving preserves unknown frontmatter keys, normalises newlines to LF and
keeps a trailing newline.

## Playground

Content imported from the Sulcalibur Directus instance (`cms.sulcalibur.com`):

- `content/blog/<slug>.md` from `blog_posts` (HTML → Markdown; excerpt →
  `description`; `published_at` → `date`; categories → `categories` array;
  status → `draft`). Inline images downloaded into `public/uploads/blog/` and
  rewritten to local paths.
- `content/categories/<slug>.md` or a categories data file from
  `blog_categories` (name, slug, description, color).
- `content/photos/<slug>.md` from `photos` + the image file.
- `content/micro-posts/<date>-<slug>.md` from `micro_posts`.
- `content/landing/site-settings.json` and `content/landing/home.json` from
  `site_settings` and `home_page`.

Public pages: home (hero from site settings), blog index, blog post, category,
photos, micro posts, search, and a `/landing/[slug]` renderer for the JSON
collection. Sidebar from the content tree with full depth and no duplicate index
entries.

Public features: `@nuxt/fonts` loading the declared typefaces, Content search
page, tags/categories, RSS feed, sitemap and robots. `pnpm generate` must pass
(no dead links, no missing index documents, admin routes excluded from
prerender).

## Quality bar

- ESLint (`@nuxt/eslint`) + Prettier, `vue-tsc` typecheck, Vitest unit tests
  (path safety, session signing, frontmatter round-trip, module options).
- GitHub Actions CI: install, lint, typecheck, test, build, generate.
- `README.md` documents install, options, env vars, and the Node requirement
  for admin writes.
- Verified manually in `pnpm dev`: log in, edit, create, rename, delete, upload,
  toggle draft; public pages render imported content.

## Out of scope

- User accounts/roles, revision history, comments, i18n, real-time collaboration.
- Keeping Directus in sync (this is a one-off import, not a feature).
- Editing binary/non-content files from the dashboard.

## Open questions (later, not blocking)

- Production hosting for the admin (HTTPS, password rotation).
- Whether the module should ever support remote content databases.
