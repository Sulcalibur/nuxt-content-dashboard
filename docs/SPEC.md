# Spec: nuxt-content-dashboard

Status: updated with the owner on 2026-12-15. It replaces the 2026-12-13 spec,
which is kept in Git history. `docs/BRIEF.md` is the original project brief and
stays as history.

## Problem

Editing the Markdown files that feed Nuxt Content normally means a text editor, a
commit and a deploy. The owner wants a small, reusable Nuxt module that puts a
content dashboard at `/admin`: it edits the content files, saves through Git,
triggers a redeploy, and stays minimal enough that someone who does not write
code can use it.

## Position

Nuxt Studio is the official free, open-source editor for Nuxt Content. This
module is deliberately not a copy of it. The differences the owner wants to keep:

- **One shared password** instead of OAuth or a Git-provider login.
- **Plain `git`** on the server, against any remote including self-hosted and
  SSH remotes, instead of the GitHub or GitLab API.
- **A smaller surface**: a focused editor, not a visual page builder.
- **R2 and S3 media**, so uploads do not have to live in the repository.

## Decisions

Carried from 2026-12-13 and still true:

- **Module name:** `nuxt-content-dashboard` (free on npm).
- **Scope:** dashboard UI + HTTP API. Public site rendering stays in the
  playground.
- **Admin location:** `/admin` by default (`adminPath` module option).
- **Auth:** one shared password (`NUXT_CONTENT_DASHBOARD_PASSWORD`), signed
  httpOnly cookie session. No accounts.
- **Saving:** write the file, then `git add <file>`, `git commit`, and `git push`
  when a remote is configured. If Git fails, the file is still saved and the
  error is shown; nothing is silently lost.
- **Redeploy:** after a successful push, POST to `deployHookUrl` when set.
  Otherwise the push itself is the deploy trigger.
- **Deployment:** both. The public site can be static (`pnpm generate`); admin
  writes and Git pushes need a Node server with a checkout.
- **Sample content:** the playground uses the imported Sulcalibur content.

Added on 2026-12-15:

- **Media never goes to `content/`.** The site does not serve that directory, so
  uploads go to configured destinations: folders under `public/`, or
  S3-compatible object storage (Cloudflare R2 first, Amazon S3 by the same
  driver).
- **The preview renders MDC with the host's own components** (`@nuxtjs/mdc` and
  `ContentRenderer`), not a generic Markdown renderer.
- **The editor offers a component palette** built from the host's
  `components/content/` directory plus module options.
- **Everything listed under "Polish" is in scope.**

## Baseline: built and verified

- List, view, create, rename, edit and delete documents under one content
  directory; `.md`, `.mdx`, `.json`, `.yml`, `.yaml` only.
- Tabbed editor: edit, preview (styled draft or live page), changes against the
  saved version, frontmatter form, Git history with revision restore.
- Draft/published toggle, save status (saved, committed, pushed, deployed),
  unsaved-changes guard, `Cmd`/`Ctrl`+`S`.
- Sidebar tree grouped by folder, with a filter, full-text search and
  jump-to-line.
- Optimistic concurrency: a content hash is sent on save and a stale editor gets
  a 409 instead of overwriting.
- Rate-limited sign-in, same-origin writes, path safety (no `..`, absolute paths,
  null bytes, symlink escapes or unknown extensions).
- Media library with configurable destinations: folders under `public/`
  (committed to Git) or S3-compatible buckets such as Cloudflare R2.
- Vitest unit tests and a GitHub Actions workflow (lint, typecheck, test, build,
  generate).

## Work stream

Each phase ships on its own: spec, tests, README, decision log entry.

### Phase 1: media destinations

Uploads go to a destination the site owner configures; the editor picks one in
the media library and inserts the resulting public URL into the Markdown.

Status: built on 2026-12-15 and verified against a local folder and a fake S3
endpoint. A real Cloudflare R2 bucket has not been tried yet.

Done when:

- With no `media` option, an upload lands in `public/uploads/<folder>/<name>`,
  is committed to Git, and its inserted URL (`/uploads/...`) returns 200 from
  the public site.
- With an `s3` destination pointing at R2, an upload is stored under the bucket
  prefix, is not committed to Git, and its inserted URL is
  `<publicUrl>/<prefix>/<file>`.
- `GET /media?destination=<id>` lists one destination's files as
  `{ path, url, size }`; an unknown id is a 400.
- `DELETE /media?destination=<id>&path=<path>` removes the file, and commits the
  deletion for a local destination.
- File names are slugified and made unique; only allow-listed extensions are
  accepted; an upload over `media.maxSize` is a 413.
- S3 credentials come from `NUXT_CONTENT_DASHBOARD_MEDIA_<ID>_ACCESS_KEY_ID` and
  `NUXT_CONTENT_DASHBOARD_MEDIA_<ID>_SECRET_ACCESS_KEY` and never reach the
  browser.
- Unit tests cover destination resolution, path safety, naming and URL building.

### Phase 2: split preview

Status: built on 2026-12-15 and checked in headless Chromium, against the
playground and against a minimal app without `@nuxt/content`.

Done when:

- The editor shows the document and its preview side by side (Write / Split /
  Preview) with a draggable divider.
- The preview has three modes: **Formatted** (parsed Markdown, no site CSS),
  **Site style** (rendered through `ContentRenderer` with the host's components
  and CSS inside a configurable wrapper) and **Live page** (the saved route in
  an iframe).
- Frontmatter is not rendered, and `{{ $doc.x }}` resolves from it.
- The preview follows the unsaved text as it is typed.
- Without `@nuxt/content`, the module falls back to a plain Markdown renderer.

### Phase 3: component palette

Status: built on 2026-12-15 and checked in headless Chromium against a host
component with props and a named slot.

Done when:

- A toolbar button (and `/`) opens a searchable list of insertable components.
- The list is built from the host's `components/content/*.vue` (name and props)
  plus module-option entries, and includes built-in snippets for common
  Markdown and MDC constructs.
- Choosing a component with props shows a form and inserts valid MDC at the
  cursor; image props open the media picker.
- The editor flags unknown component names and unclosed blocks.

### Phase 4: polish

Each item is its own change. Built on 2026-12-15 and checked in headless
Chromium: drag, drop and paste; draft recovery; conflict dialog; commit
options; link and image check; SVG upload policy; self-contained styles.

Still to build: JSON and YAML files (validated and formatted, with a
structured view). Collection-aware "New document" and schema-driven
frontmatter were superseded by page types (Phase 5).

- **Drag, drop and paste:** dropping or pasting an image into the editor uploads
  it to the default destination and inserts it.
- **Draft recovery:** unsaved text is kept in `localStorage` per document and
  offered back after a reload.
- **Conflict dialog:** a 409 offers reload, overwrite or compare instead of an
  error line.
- **Collection-aware "New document":** the templates come from the host's
  collections and their schema, not four fixed choices.
- **Schema-driven frontmatter:** dates, enums, arrays and image fields, with
  comments preserved.
- **JSON and YAML files:** validated and formatted, with a structured view.
- **Link and image check:** internal links and image URLs are checked before
  saving.
- **Commit options:** a custom message, commit-only or commit-and-push, and an
  author name.
- **Self-contained styles:** the module adds its own components to Tailwind's
  sources, so consumers do not add a Tailwind `@source` line.
- **SVG uploads:** sanitised, or restricted by an upload policy.

### Phase 5: page types

Influenced by Kirby's blueprints: a page type is the editing blueprint of a
kind of document — the fields the Frontmatter tab shows, how they are laid
out, what a new document starts as, and which key the draft toggle reads.
Types are written in `nuxt.config.ts` (`contentDashboard.types`); they are
developer configuration, not something edited from the dashboard.

Status: built on 2026-12-16 and checked in headless Chromium against the
playground (blog post, micro post and the New dialog).

Done when:

- `contentDashboard.types` takes a map of type ids to `{ label, icon, match,
  create, fields, layout, draftField }`; invalid configuration fails at module
  setup with an error naming the type and key.
- A document belongs to the first type whose `match` globs (relative to
  `contentDir`) match its path; a type with a `create.path` and no `match`
  matches the folder that path writes to; with no type the generic form
  driven by the Nuxt Content collection schema is used.
- The Frontmatter tab renders one widget per field type — text, textarea,
  number, toggle, select, tags, date, media (with the media library), json —
  grouped in the type's `layout` tabs, with unlisted fields in a final tab and
  frontmatter keys no field describes under "Other frontmatter".
- Editing a field writes only that key: YAML comments, key order and
  undescribed keys survive.
- The New dialog lists the types that have a `create` template, fills the
  path from `{title}`, `{slug}`, `{today}` and `{type}`, and writes
  frontmatter, body or a full content template (JSON/YAML too); without any
  create template the built-in four remain.
- `draftField` chooses the key of the Draft/Published toggle (default
  `draft`); `false` hides it for that type.
- No value in the resolved types is `null` or `undefined` when it reaches the
  browser (Nuxt's runtime config rewrites both to `""` and module options
  arrive already rewritten); a test replays that rewrite and asserts the
  resolved types are unchanged by it.

### Phase 6: asset previews and drag-to-insert

Status: built on 2026-12-16 and checked in headless Chromium against the
playground: media grid, filter, click-to-insert, frontmatter thumbnail, and
dragging a snippet, a component with props and the Image snippet onto the
editor.

Done when:

- The media library is a searchable grid of tiles (up to four columns in a
  wide modal): images shown as loaded thumbnails, other files as a type icon
  and extension, each with its name, folder, size and delete action, plus a
  file count that reflects the filter. Upload, destination and folder controls
  stay.
- Clicking a tile inserts Markdown at the cursor — an image tag for pictures,
  a link for anything else — or sets the field when the library was opened for
  one.
- A media field in the Frontmatter form shows a small thumbnail when its value
  is an image URL that loads; broken URLs fall back to the plain input.
- Palette components and snippets can be dragged onto the editor. Dropping
  inserts at the cursor position from when the drag started: a snippet or a
  prop-less component inserts directly, a component with props or slots opens
  its form and inserts at the drop spot, and the Image snippet opens the media
  library and inserts the pick there. The palette closes after a drop; the
  editor shows a dashed drop outline while dragging.
- The drag payload has its own MIME type and is decoded defensively; ordinary
  text drags and file drops behave as before (files still upload).
- Unit tests cover asset classification, Markdown for assets, and the drag
  payload encoding/decoding.

## Out of scope, for now

Slice 2 (custom dashboard sections as in Kirby's `site.yml`) and slice 3
(extension points such as custom field components and file-based blueprints)
are discussed but not specified. A runtime type builder inside the dashboard
is not planned: blueprints are developer files.

## Architecture

Nuxt module layout (`@nuxt/module-builder`):

```
src/module.ts                  module definition, options, runtime config, registration
src/runtime/app/pages/admin/   dashboard pages (index, login)
src/runtime/app/components/    AdminShell, document tree, save status, diff,
                               frontmatter editor, history
src/runtime/app/composables/   typed API client
src/runtime/app/utils/         pure helpers: page types (blueprints), palette,
                               MDC checks, snippets
src/runtime/server/api/        admin API handlers
src/runtime/server/utils/      auth, session, path safety, documents, git,
                               media destinations and drivers
playground/                    demo app: public site + content
test/                          Vitest unit tests
docs/                          this spec, the original brief, the decision log
```

## Module options

| Option | Default | Purpose |
|---|---|---|
| `adminPath` | `/admin` | Where the dashboard is mounted |
| `contentDir` | `<root>/content` | Directory of documents to edit |
| `password` | env `NUXT_CONTENT_DASHBOARD_PASSWORD` | Shared password (option is a dev fallback) |
| `sessionSecret` | env `NUXT_CONTENT_DASHBOARD_SESSION_SECRET` | Cookie signing |
| `deployHookUrl` | env `NUXT_CONTENT_DASHBOARD_DEPLOY_HOOK` | POSTed after a successful push |
| `gitPush` | `true` | Push after commit when a remote exists |
| `media.destinations` | one local destination, `public/uploads` | Where uploads can go |
| `media.maxSize` | `10485760` | Largest upload accepted, in bytes |
| `media.svg` | `block` | Whether SVG uploads are accepted (`allow`) |
| `preview.wrapperClass` | `prose` | Wrapper class of the site-style preview |
| `components` | `[]` | Extra palette entries for components the dashboard cannot discover |
| `types` | `{}` | Page types: fields, layout, create templates and draft key per kind of document |

## API

All routes under `/api/content-dashboard`, JSON, cookie auth except login.

| Method | Route | Purpose |
|---|---|---|
| POST | `/login` | `{ password }` → session cookie |
| POST | `/logout` | Clear session |
| GET | `/session` | `{ authenticated }` |
| GET | `/search?q=` | Full-text matches across documents |
| GET | `/media?destination=` | Destinations and one destination's files |
| POST | `/media` | Upload one file (`file`, `destination`, optional `directory`) |
| DELETE | `/media?destination=&path=` | Delete one file |
| GET | `/documents` | List document paths |
| GET | `/documents/<path>` | `{ path, content, version }` |
| PUT | `/documents/<path>` | Save `{ content, version? }`; 409 when stale |
| POST | `/documents` | Create `{ path, content }` |
| DELETE | `/documents/<path>` | Delete |
| POST | `/documents/<path>/rename` | `{ to }` |
| GET | `/documents/<path>/history` | Git history of the file |
| GET | `/documents/<path>/revision?commit=` | The file at one commit |
| GET | `/schema?path=` | Collection and indexed fields (only with `@nuxt/content`) |

Security rules:

- Every document and media path is normalised and resolved; `..`, absolute
  paths, null bytes and symlink escapes outside the destination are rejected.
- Only the listed document extensions and the media extensions are accepted.
- Password comparison is constant-time; the cookie is httpOnly, `sameSite=lax`,
  secure in production, 7-day expiry, HMAC signed.
- API returns 401 when unauthenticated; admin pages redirect to login.
- The Git work tree is found by walking up from the edited directory; only the
  edited file is staged, never `git add -A`.

## Playground

Content imported from the Sulcalibur Directus instance: blog posts, categories,
a photo, a micro post, and site settings / home as JSON. Public pages: home,
blog index and post, category, photos, micro posts, search, and
`/landing/[slug]`. `pnpm generate` must pass.

## Quality bar

- ESLint + Prettier, `vue-tsc` typecheck, Vitest unit tests for every server
  util, GitHub Actions CI (install, lint, typecheck, test, build, generate).
- `README.md` documents install, options, env vars, media destinations and the
  Node requirement for admin writes.
- Each phase is verified in `pnpm dev` before it is called done.

## Out of scope

- User accounts and roles, comments, i18n of the dashboard UI.
- Revision history beyond Git.
- A visual page builder or a Notion-style editor.
- OAuth or Git-provider logins (the point of this module is one password).
- Directus sync (one-off import only).
