# Spec: nuxt-content-dashboard

Status: agreed with the owner on 2026-12-13, simplified the same day: the tool
must "just work as a markdown editor that edits the markdown files and then
redeploys the updates whilst saving through Git". This supersedes the open
questions in `docs/BRIEF.md`.

## Problem

Editing the Markdown files that feed Nuxt Content requires a text editor, a
commit and a deploy. The owner wants a small, reusable Nuxt module that puts a
Markdown editor at `/admin`: it edits the content files, saves through Git, and
triggers a redeploy.

## Decisions

- **Module name:** `nuxt-content-dashboard` (free on npm; `nuxt-cms` and
  `nuxt-content-editor` are taken).
- **Scope:** dashboard UI + HTTP API. Public site rendering stays in the
  playground.
- **Admin location:** `/admin` by default (`adminPath` module option).
- **Auth:** one shared password (`NUXT_CONTENT_DASHBOARD_PASSWORD`), signed
  httpOnly cookie session. No accounts.
- **Editor v1:** list, view, edit, create, rename and delete Markdown documents.
  No media uploads, no publish workflow UI — `draft` is just a frontmatter key
  you can type.
- **Saving:** write the file, then `git add <file>`, `git commit`, and `git push`
  when a remote is configured. If Git fails, the file is still saved and the
  error is shown; nothing is silently lost.
- **Redeploy:** after a successful push, POST to `deployHookUrl` when set
  (`NUXT_CONTENT_DASHBOARD_DEPLOY_HOOK`, e.g. a Coolify deploy webhook).
  Otherwise the push itself is the deploy trigger.
- **Deployment:** both. The public site can be static (`pnpm generate`); admin
  writes and Git pushes need a Node server with a checkout.
- **Sample content:** the playground uses the current Sulcalibur Directus
  content, imported once (blog posts + categories, photos, micro posts, site
  settings / home). DayDeskr copy is replaced.
- **Git:** this checkout is a repository with a baseline commit.

## Architecture

Nuxt module layout (`@nuxt/module-builder`):

```
src/module.ts                  # module definition + options
src/runtime/app/pages/admin/    # dashboard pages (login, list, editor)
src/runtime/app/components/admin/
src/runtime/app/composables/
src/runtime/server/api/        # admin API handlers
src/runtime/server/utils/      # auth, path safety, git, frontmatter
playground/                    # demo app: public site + content
  app/ content/ public/uploads/ content.config.ts nuxt.config.ts
docs/
```

### Module options

| Option | Default | Purpose |
|---|---|---|
| `adminPath` | `/admin` | Where the dashboard is mounted |
| `contentDir` | `<root>/content` | Directory of Markdown documents to edit |
| `password` | env `NUXT_CONTENT_DASHBOARD_PASSWORD` | Shared password (option fallback is dev only) |
| `sessionSecret` | env `NUXT_CONTENT_DASHBOARD_SESSION_SECRET` | Cookie signing |
| `deployHookUrl` | env `NUXT_CONTENT_DASHBOARD_DEPLOY_HOOK` | POSTed after a successful push |
| `gitPush` | `true` | Push after commit when a remote exists |

### API

All routes under `/api/content-dashboard`, JSON, cookie auth except login.

| Method | Route | Purpose |
|---|---|---|
| POST | `/login` | `{ password }` → session cookie |
| POST | `/logout` | Clear session |
| GET | `/session` | `{ authenticated }` |
| GET | `/documents` | List Markdown documents |
| GET | `/documents/[...path]` | Raw file content |
| PUT | `/documents/[...path]` | Save → git commit/push → deploy hook |
| POST | `/documents` | Create `{ path, content }` |
| DELETE | `/documents/[...path]` | Delete (git rm) |
| POST | `/documents/[...path]/rename` | `{ to }` (git mv) |

Security rules:

- Every path is normalised and resolved; `..`, absolute paths, null bytes and
  symlink escapes outside `contentDir` are rejected (403).
- Only `.md`, `.mdx`, `.json`, `.yml`, `.yaml` are editable.
- Password comparison is constant-time; cookie is httpOnly, sameSite=lax,
  secure in production, 7-day expiry, HMAC signed.
- API returns 401 when unauthenticated; admin pages redirect to login.
- The Git work tree is found by walking up from `contentDir` to the nearest
  `.git`; only the edited file is staged, never `git add -A`.

### Save result

`{ saved: true, committed: true|false, pushed: true|false, deployed: true|false,
commit: 'abc1234', warnings: [] }` so the editor can show exactly how far the
save got.

## Playground

Content imported from the Sulcalibur Directus instance (`cms.sulcalibur.com`):

- `content/blog/<slug>.md` (7 posts; categories, cover, dates, style fields in
  frontmatter). Inline images keep their source URLs: the CMS files are not
  publicly readable, so their bytes cannot be fetched.
- `content/categories/<slug>.json` (5 categories).
- `content/photos/test-photo.md` and `content/micro-posts/*.md`.
- `content/landing/site-settings.json` and `home.json`.

Public pages: home with the site-settings hero, blog index and post, category,
photos, micro posts, search, and `/landing/[slug]` for the JSON collection.
Sidebar from the content tree, full depth, no duplicate index entries.

Public features: `@nuxt/fonts`, Content search page, categories, RSS feed,
sitemap and robots. `pnpm generate` must pass (no dead links, index documents
for directory links, admin routes excluded from prerender).

## Quality bar

- ESLint + Prettier, `vue-tsc` typecheck, Vitest unit tests (path safety,
  session signing, frontmatter handling, module options).
- GitHub Actions CI: install, lint, typecheck, test, build, generate.
- `README.md`: install, options, env vars, Node requirement for admin writes.
- Verified in `pnpm dev`: log in, edit, save, create, rename, delete; the Git
  commit appears; public pages render imported content.

## Out of scope

- User accounts/roles, revision history beyond Git, comments, i18n.
- Media uploads in the admin (v1).
- Directus sync (one-off import only).
