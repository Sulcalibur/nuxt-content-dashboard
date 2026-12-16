<div align="center">

# nuxt-content-dashboard

**A Git-backed CMS dashboard for Nuxt Content.** Edit the Markdown, JSON and
YAML files your site already indexes — right in the browser — and save every
change as a Git commit.

[![npm version](https://img.shields.io/badge/version-0.0.1-blue)](./package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](./LICENSE)
[![Nuxt 4](https://img.shields.io/badge/Nuxt-4-00DC82?logo=nuxt&logoColor=white)](https://nuxt.com)
[![Nuxt UI v4](https://img.shields.io/badge/Nuxt%20UI-v4-00DC82?logo=nuxt&logoColor=white)](https://ui.nuxt.com)
[![Nuxt Content v3](https://img.shields.io/badge/Nuxt%20Content-v3-00DC82?logo=nuxt&logoColor=white)](https://content.nuxt.com)

</div>

![The editor with a split preview](docs/screenshots/editor.png)

<p align="center"><i>Edit on the left, the rendered page on the right. Every save is a Git commit.</i></p>

## Why

Your content already lives in Git. A CMS that stores it somewhere else adds a
second source of truth, a database to back up and a way for the two to drift.

**nuxt-content-dashboard** keeps Git as the only store. The dashboard is a
thin editing layer over the files Nuxt Content reads, so:

- **No database.** The repository is the database. Clone it and you have everything.
- **Every edit is a commit**, with a diff you can review and a history you can restore.
- **Your existing site is the preview.** The dashboard renders through your own components and prose styles.
- **Deploys stay the same.** A push, then whatever build pipeline you already run.
- **Nothing to learn for collaborators.** The files are plain Markdown; edit them however you like.

It is a single Nuxt module — `pnpm add`, one config line, one password — with no
accounts, roles or database migrations.

## Features

| | |
|---|---|
| **Document tree** | Browse, filter and search every document under your content directory. Create, rename and delete files. |
| **Split editor** | Markdown on the left, the rendered page on the right, with a draggable divider. |
| **Site-style preview** | Rendered with your own `ContentRenderer`, so components, prose styles and `{{ $doc.x }}` bindings all work. |
| **Frontmatter form** | A typed form for each document's frontmatter: fields, tabs and widgets come from your [page types](#page-types), or from your Nuxt Content schema when no type matches. Draft/published toggle included. |
| **Insert palette** | `/` or **Insert** opens a searchable palette of Markdown snippets and your `components/content/` components, with a form for their props. |
| **Changes diff** | See exactly what you are about to commit before you save. |
| **Git history** | Every revision of a file, with one-click restore. |
| **Media library** | Upload to `public/` or to S3-compatible storage (Cloudflare R2, Amazon S3), then insert the file where the cursor is. |
| **Drop and paste images** | Drop or paste an image into the editor; it uploads and inserts. |
| **Link and image checks** | Internal links and images are checked against your content directory before you save. |
| **Dark mode** | Follows the system, or set it yourself. |

| | |
|---|---|
| ![The frontmatter form](docs/screenshots/frontmatter.png) | ![The insert palette](docs/screenshots/insert.png) |
| *Frontmatter, edited as a form* | *The insert palette* |
| ![The changes diff](docs/screenshots/changes.png) | ![Dark mode](docs/screenshots/dark.png) |
| *Review the diff before saving* | *Dark mode* |

## Quick start

### 1. Install

```bash
pnpm add nuxt-content-dashboard
npx nuxi module add ui
```

`@nuxt/ui` provides the dashboard's interface and must be installed by the host
app. Requires Nuxt 4, and `@nuxt/content` if you want the edited files indexed.

### 2. Register the module

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@nuxt/ui', '@nuxt/content', 'nuxt-content-dashboard'],
  contentDashboard: {
    contentDir: 'content',
  },
})
```

If your app has no stylesheet that imports Tailwind yet, the module adds one
for you, so the dashboard is styled from the start. If you already have a
stylesheet that imports Tailwind, keep it as it is: the dashboard's own
components are added to Tailwind's sources automatically.

```css
/* assets/css/main.css — only needed if you want to customise the dashboard's theme */
@import 'tailwindcss';
@import '@nuxt/ui';
```

### 3. Set a password and sign in

```bash
NUXT_CONTENT_DASHBOARD_PASSWORD=change-me pnpm dev
```

Open `http://localhost:3000/admin`. That's it — every save is now a Git commit.

![The sign-in page](docs/screenshots/login.png)

## How saving works

1. The file is written to `contentDir` (created if missing). The edit is safe
   from here on.
2. The module finds the Git work tree by walking up from `contentDir` to the
   nearest `.git`, stages **only the edited file** (`git add -- <file>`; never
   `git add -A`), and commits it as `content: update <path>` (or `create`,
   `rename`, `delete`).
3. If `gitPush` is enabled and the branch has a remote upstream, it runs
   `git push`.
4. If the push succeeded and `deployHookUrl` is set, it POSTs to that URL.

Every save returns exactly how far it got, so the editor can show it:

```json
{
  "saved": true,
  "committed": true,
  "pushed": false,
  "deployed": false,
  "commit": "a1b2c3d",
  "warnings": ["No Git remote is configured; the commit stays local."]
}
```

A missing Git repository, a failed commit, a rejected push or a failing deploy
hook become entries in `warnings`; the file stays saved.

Renames and deletes use `git mv` / `git rm` when the content directory is in a
repository, then commit (and push) under the same rules.

### Commit options

The button next to **Save** sets, for the next save or new document:

- **Commit message**: the default is `content: update <path>` (or `create`).
- **Push after committing**: on by default; the module's `gitPush` option sets
  the initial value.
- **Author name and email**: optional, and remembered in the browser. Both are
  needed, or neither; empty uses the repository's configured Git user. The
  author applies to that one commit only (`git -c user.name=… -c user.email=…`);
  the repository configuration is not changed.

## Security

- One shared password, compared in constant time; the session cookie is HMAC
  signed, httpOnly, `sameSite=lax`, `secure` in production, and expires after
  7 days.
- Every client-supplied path is resolved and checked: absolute paths, `..`
  segments, null bytes, symlink escapes outside `contentDir` (or outside a
  local media destination) and extensions other than `.md`, `.mdx`, `.json`,
  `.yml`, `.yaml` for documents and the media extensions for uploads are
  rejected with a 403.
- All API routes except `/login` require a valid session (401 otherwise), and
  `/admin` redirects to `/admin/login` without one.
- Credentials live in private `runtimeConfig` and environment variables only;
  the browser never sees the password, the session secret, the deploy hook URL
  or any storage key.

## Deployment

The public site can be prerendered (`nuxt generate`). The admin writes files and
runs Git, so it needs a **Node server** with a checkout - not a static host:

- Node 22 (or any Node-compatible host with `node:fs` and `node:child_process`),
- `git` installed and able to commit (user name and email configured) and push
  (credentials or an SSH key) if you want pushes,
- `contentDir` writable by the server process.

```bash
NUXT_CONTENT_DASHBOARD_PASSWORD=change-me \
NUXT_CONTENT_DASHBOARD_SESSION_SECRET=$(openssl rand -hex 32) \
node .output/server/index.mjs
```

## Options

| Option | Default | Purpose |
|---|---|---|
| `adminPath` | `/admin` | Where the dashboard is mounted |
| `contentDir` | `<rootDir>/content` | Directory of documents to edit (relative to the Nuxt root or absolute) |
| `password` | `undefined` | Shared password; `NUXT_CONTENT_DASHBOARD_PASSWORD` is the better place for it |
| `sessionSecret` | `undefined` | Cookie signing secret; when absent it is derived from the password (fine for dev, set it in production) |
| `deployHookUrl` | `undefined` | POSTed after a successful push, e.g. a Coolify deploy webhook |
| `gitPush` | `true` | Push the content commit when the branch has a remote upstream |
| `media.destinations` | one local destination: `public/uploads` | Where uploads can go; the first is the default. See [Media](#media) |
| `media.maxSize` | `10485760` | Largest upload accepted, in bytes |
| `media.svg` | `block` | Whether SVG files may be uploaded (`allow` to accept them) |
| `preview.wrapperClass` | `prose` | Class on the element that wraps the site-style preview. See [Preview](#preview) |
| `components` | `[]` | Extra palette entries for components the dashboard cannot discover. See [Components](#components) |
| `types` | `{}` | Page types (blueprints): fields, layout and create templates per kind of document. See [Page types](#page-types) |

## Environment variables

| Variable | Purpose |
|---|---|
| `NUXT_CONTENT_DASHBOARD_PASSWORD` | Shared dashboard password |
| `NUXT_CONTENT_DASHBOARD_SESSION_SECRET` | Secret used to sign the session cookie |
| `NUXT_CONTENT_DASHBOARD_DEPLOY_HOOK` | URL POSTed after a successful Git push |
| `NUXT_CONTENT_DASHBOARD_MEDIA_<ID>_ACCESS_KEY_ID` | Access key of the S3-compatible destination `<ID>` |
| `NUXT_CONTENT_DASHBOARD_MEDIA_<ID>_SECRET_ACCESS_KEY` | Secret key of that destination |

They override the matching module options at runtime. `<ID>` is the
destination's `id`, upper-cased, with `-` and `.` replaced by `_`.

## Media

Uploads never go to `content/`: Nuxt Content does not serve that directory, so
a file there would 404 on the site. They go to a **destination** instead. With
no configuration there is one: `public/uploads`, committed to Git like any
other content change, and inserted into the document as `/uploads/<file>`.

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@nuxt/ui', '@nuxt/content', 'nuxt-content-dashboard'],
  contentDashboard: {
    media: {
      destinations: [
        { id: 'uploads', label: 'Site uploads', driver: 'local', dir: 'public/uploads' },
        { id: 'images', label: 'Site images', driver: 'local', dir: 'public/images', git: false },
        {
          id: 'r2',
          label: 'Cloudflare R2',
          driver: 's3',
          bucket: 'site-media',
          prefix: 'images',
          endpoint: 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com',
          publicUrl: 'https://media.example.com',
        },
        {
          id: 'aws',
          label: 'Amazon S3',
          driver: 's3',
          bucket: 'site-media',
          region: 'eu-west-1',
          publicUrl: 'https://site-media.s3.eu-west-1.amazonaws.com',
        },
      ],
      maxSize: 10 * 1024 * 1024,
    },
  },
})
```

With more than one destination the media library shows a picker; the first
entry is the default.

**Local destinations** write to `dir` (relative to the Nuxt root). When `dir`
is inside `public/`, the URL prefix is derived (`public/images` → `/images`);
otherwise set `publicPath` yourself. `git: false` keeps uploads out of the
repository.

**S3-compatible destinations** cover Cloudflare R2, Amazon S3 and anything
else that speaks the S3 API:

- `endpoint` and `region`: R2 uses `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`
  with region `auto` (the default when an endpoint is set). Amazon S3 uses no
  endpoint and needs the bucket's region.
- `publicUrl`: the base URL objects are served from. R2 has no ACLs, so make
  the bucket public through a custom domain (or its `r2.dev` development URL)
  and use that. The inserted URL is `<publicUrl>/<prefix>/<file>`.
- Credentials: an R2 API token gives an access key id and a secret access key.
  Put them in `NUXT_CONTENT_DASHBOARD_MEDIA_<ID>_ACCESS_KEY_ID` and
  `NUXT_CONTENT_DASHBOARD_MEDIA_<ID>_SECRET_ACCESS_KEY`; the module options
  accept them too, for local development only.
- `forcePathStyle: true` is only needed by services that address buckets as a
  path.

Uploads are sent through the dashboard API, so the bucket needs no CORS
configuration. File names are slugified and made unique, the content type comes
from the extension, and only image, PDF, video and audio extensions are
accepted. Object-storage uploads are not committed to Git.

The media library — opened from the image button in the header, the **Insert**
palette's Image entry, or any image/media field — is a searchable grid. Images
show as thumbnails, other files (PDF, audio, video, archives) show a type icon,
and the filter box matches file paths. Clicking a tile inserts it at the
cursor: an image tag for pictures (`![name](url)`), a link for anything else
(`[name](url)`). When the library was opened to fill a field (a component prop
or a frontmatter media field), clicking a tile sets the field instead. Deleting
a file from the library commits the deletion for local destinations.

A media field in the Frontmatter form shows a small thumbnail beside its URL
when the value names an image that loads.

SVG uploads are **off by default**: an SVG is served from the site's own origin
and can carry scripts. Set `media.svg: 'allow'` to accept them.

If the site uses `@nuxt/image`, allow the destination's domain in
`image.domains`.

## Preview

The editor has three layouts: **Write** (editor only), **Split** (editor and
preview side by side, with a divider you can drag or move with the arrow keys)
and **Preview**. The preview follows the unsaved text and has three modes:

- **Formatted**: the document as plain HTML in a neutral reading style,
  independent of the site's design.
- **Site style**: the document parsed with the MDC parser and rendered through
  Nuxt Content's `ContentRenderer`, so the site's own components, prose
  components and CSS apply. The wrapper element gets the `prose` class; set
  `preview.wrapperClass` to whatever your article markup uses.
- **Live page**: the saved page in an iframe. It does not show unsaved edits.

Frontmatter is not rendered, and `{{ $doc.x }}` resolves from it. Code blocks
are not syntax-highlighted in the preview.

Without `@nuxt/content` the preview falls back to plain Markdown: no MDC
components and no `{{ $doc.x }}` bindings.

Two things to know about content components:

- Nuxt Content registers `components/content/` when the server starts, so
  restart the dev server after creating that directory.
- Give content components names that do not collide with other global
  components. `Card` is also a Nuxt UI component, for example, and MDC may
  resolve that one instead.

## Components

The **Insert** button (or a `/` at the start of a line) opens a searchable
palette. It lists every `.vue` file in the host's `components/content/`
directory, with the props and named slots read from each file, plus plain
Markdown snippets (heading, image, link, table, code block, quote, list,
divider, excerpt divider, frontmatter value, styled text).

Palette rows can be **clicked** or **dragged onto the editor**:

- Clicking inserts at the cursor (or replaces the `/text` slash command).
- Dragging a row onto the editor inserts it where the cursor was when the drag
  started. A snippet or a component without props goes in straight away; a
  component with props or slots opens its form and inserts at that same spot;
  the **Image** snippet opens the media library and puts the chosen file there.
  While dragging over the editor, a dashed outline says where the block will go.

Choosing a component with props or slots shows a small form and inserts a
valid MDC block at the cursor:

```mdc
::smoke-note{title="Hello" type="warning"}
#footer
From the footer slot
::
```

A prop named `src`, `image`, `img`, `cover`, `thumbnail`, `photo` or `poster`
is treated as an image: its field has a button that opens the media library.
A union of string literals becomes a select; arrays and objects are passed as
JSON.

Components the dashboard cannot discover (global components, for example) can
be listed by hand:

```ts
contentDashboard: {
  components: [
    { name: 'u-button', label: 'Button', props: { to: 'string', color: 'string' } },
  ],
}
```

While a Markdown document is open, the editor also shows **Markdown checks**:
component blocks that are never closed, closing markers with nothing to close,
component names that are not in the palette, internal links with no document
behind them, and images that are not in a local media destination. Clicking a
check jumps to the line. External links and images outside the configured
destinations are not checked.

The prop and slot reading is deliberately light. Anything it cannot read is
simply not offered; the block can still be inserted and edited by hand.

## Page types

A **page type** describes one kind of document: which files belong to it
(`match`), which fields the Frontmatter tab shows and how they are grouped
(`fields`, `layout`), what a new document of that kind starts as (`create`),
and which frontmatter key the Draft/Published toggle reads (`draftField`).

```ts
// nuxt.config.ts — the playground ships an example in `playground/page-types.ts`
const pageTypes = {
  'blog-post': {
    label: 'Blog post',
    icon: 'i-lucide-newspaper',
    match: ['blog/**/*.md'],
    create: {
      path: 'blog/{slug}.md',
      frontmatter: { title: '{title}', date: '{today}', draft: true, tags: [] },
      body: '# {title}\n',
    },
    fields: {
      title: { required: true },
      description: { type: 'textarea' },
      date: { type: 'date' },
      cover: { type: 'media' },
      tags: { type: 'tags' },
      draft: { type: 'toggle' },
    },
    layout: [
      { label: 'Post', fields: ['title', 'description', 'date', 'cover'] },
      { label: 'Organise', fields: ['tags', 'draft'] },
    ],
  },
  category: {
    label: 'Category',
    icon: 'i-lucide-tag',
    match: ['categories/*.json'],
    create: {
      path: 'categories/{slug}.json',
      content: '{\n  "name": "{title}",\n  "slug": "{slug}"\n}\n',
    },
    fields: { name: { required: true }, slug: {} },
  },
}

export default defineNuxtConfig({
  contentDashboard: {
    types: pageTypes,
  },
})
```

Types are written in `nuxt.config.ts` (or a file it imports), so they are
type-checked and versioned with the app. They are not edited from the
dashboard.

**Which type a document has.** `match` is a list of globs relative to
`contentDir` (`*` and `?` stay inside one folder, `**` crosses folders). The
first type in configuration order whose glob matches the document path wins.
When `match` is left out, a type matches the folder its `create.path` writes
to (`blog/{slug}.md` matches `blog/**`). A document no type matches keeps the
generic form driven by its Nuxt Content collection schema.

**Fields.** Each key of `fields` is a frontmatter key. An empty object `{}`
means a plain text field; the other options are:

| Field type | Renders as | Notes |
|---|---|---|
| `text` (default) | single-line input | |
| `textarea` | multi-line input | |
| `number` | number input | |
| `toggle` | switch | |
| `select` | select | needs `options`: a list of values or an object of value → label |
| `tags` | tag input | stored as a list of strings |
| `date` | date input | stored as a string |
| `media` | URL input + media library button | `destination` names a configured media destination; the default is the first one |
| `json` | monospace textarea | parsed as JSON before it is written |

Every field also takes `label`, `help`, `placeholder` and `required`. Clearing
a field removes the key from the frontmatter rather than writing an empty
value. Frontmatter keys that no field describes are kept and edited under
**Other frontmatter**; they are never dropped. The YAML is edited as a
document, so comments and key order survive.

`layout` is the tabs of the form, in order. Fields not listed go into a final
**More fields** tab, so nothing is hidden.

**Creating documents.** The **New** dialog lists the types with a `create`
option. The file path is filled from `create.path`, where `{title}`,
`{slug}` (the title as a slug), `{today}` (YYYY-MM-DD) and `{type}` (the type
id) are replaced. For Markdown files `frontmatter` is written as YAML (string
values, including inside lists, get the same variables) followed by `body`.
For JSON and YAML files `frontmatter` becomes the file, or `content` — a full
file template — replaces both. Without any `create` option, the New dialog
falls back to the four built-in templates (page, blog post, data file, blank
file).

**Draft toggle.** `draftField` names the frontmatter key the Draft/Published
toggle reads and writes; it defaults to `draft`. `draftField: false` hides the
toggle for that type (use it for JSON files or pages without drafts).

**Mistakes fail at startup** with a message naming the type and key: an
unknown field type, a `select` without options, a layout that names a field
that does not exist or lists it twice, a `create.path` outside `contentDir`
or one with `..`, a nested object in create frontmatter, or a `media` field
pointing at a media destination that is not configured.

## API

All routes are under `/api/content-dashboard` and return JSON. Cookie auth is
required except where noted.

| Method | Route | Purpose |
|---|---|---|
| POST | `/login` | `{ password }` → session cookie (no auth, rate limited) |
| POST | `/logout` | Clear the session |
| GET | `/session` | `{ authenticated }` (no auth: answers `false`) |
| GET | `/documents` | List relative document paths |
| GET | `/documents/<path>` | `{ path, content, version }` |
| PUT | `/documents/<path>` | Save `{ content, version?, message?, push?, author? }`; 409 when `version` is stale |
| POST | `/documents` | Create `{ path, content, message?, push?, author? }` |
| DELETE | `/documents/<path>` | Delete |
| POST | `/documents/<path>/rename` | Rename `{ to }` |
| GET | `/documents/<path>/history` | Git history of the file |
| GET | `/documents/<path>/revision?commit=` | The file at one commit |
| GET | `/search?q=` | Full-text matches across documents |
| POST | `/check` | `{ path, content }` → internal links and images that do not resolve |
| GET | `/media?destination=` | Destinations and one destination's files (the default when omitted) |
| POST | `/media` | Upload one file (multipart `file`, `destination`, optional `directory`) |
| DELETE | `/media?destination=&path=` | Delete one file |
| GET | `/schema?path=` | Collection and indexed fields (only with `@nuxt/content`) |

## Repository layout

```
src/module.ts                  module definition and options
src/runtime/app/               dashboard pages, shell component, components, composable
src/runtime/server/            API handlers and (auth, paths, Git, documents, media) utils
playground/                    a minimal Nuxt app used to develop the module
test/                          unit tests (paths, sessions, documents, requests, media, module)
docs/                          project brief, agreed spec and decision log
```

## Development

```bash
pnpm install
pnpm dev          # playground dev server, http://localhost:3000
pnpm dev:build    # production build of the playground
pnpm dev:prepare  # write the module's .nuxt types on their own
pnpm build        # build the module into dist/
pnpm lint         # ESLint
pnpm typecheck    # vue-tsc
pnpm test         # Vitest
```

`pnpm dev`, `pnpm dev:build`, `pnpm generate` and `pnpm typecheck` write the
module's `.nuxt` types first (`nuxt-module-build prepare`): the root
`tsconfig.json` extends them, and a fresh checkout has none.

Set `NUXT_CONTENT_DASHBOARD_PASSWORD` before `pnpm dev` to sign in at
`http://localhost:3000/admin`.

## License

MIT
