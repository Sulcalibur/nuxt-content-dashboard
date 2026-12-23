# nuxt-content-dashboard

A small content dashboard for [Nuxt Content](https://content.nuxt.com) sites:
edit the Markdown, MDX, JSON and YAML files your site already indexes from the
browser, at `/admin`, and save through Git.

The module adds the dashboard pages, a Nuxt UI layout and an HTTP API:

- list, view, create, rename, edit and delete documents under one content
  directory;
- a frontmatter form editor (typed fields, draft/published toggle), a split
  preview (formatted, site style, live page), a component palette that inserts
  MDC blocks, a changes diff and the Git history with revision restore;
- a media library with full-text search beside it: upload to a folder under
  `public/`, to Cloudflare R2, to Amazon S3 or to any S3-compatible bucket, and
  insert the file into the document;
- every save is written to disk first, then committed with Git (and pushed, and
  optionally deployed) - a Git failure never loses the edit, and a stale editor
  never overwrites a newer file;
- dropping or pasting an image into the editor uploads it, unsaved text is kept
  in the browser and offered back after a reload, and a file that changed on
  disk offers compare, take or overwrite;
- commit options (message, push or not, author) and a check of internal links
  and images;
- one shared password protects the dashboard with a signed, httpOnly session
  cookie, rate-limited sign-in and same-origin writes. There are no user
  accounts.

> Status: `0.0.1`. The dashboard UI is built with
> [Nuxt UI v4](https://ui.nuxt.com), which the host app must install.

## Install

```bash
pnpm add nuxt-content-dashboard
npx nuxi module add ui   # @nuxt/ui, required by the dashboard UI
```

Requires a Nuxt 4 app and `@nuxt/content` if you want the edited files indexed
by your site.

## Usage

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@nuxt/ui', '@nuxt/content', 'nuxt-content-dashboard'],
  contentDashboard: {
    adminPath: '/admin',
    contentDir: 'content',
  },
})
```

Then open `/admin` and sign in with the configured password.

```bash
NUXT_CONTENT_DASHBOARD_PASSWORD=change-me pnpm dev
```

Your app's CSS must load Tailwind and Nuxt UI:

```css
/* assets/css/main.css */
@import 'tailwindcss';
@import '@nuxt/ui';
```

Tailwind only scans the host app by default. The module adds its own
components to Tailwind's sources itself (a small Vite plugin appends a
`@source` line to the stylesheet that imports Tailwind), so there is nothing
to declare.

The module warns (it does not fail) when `@nuxt/ui` is not registered, when no
password is configured, and the admin UI then has no styling or behaviour.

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
},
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
// nuxt.config.ts — the playground's own types are in playground/page-types.ts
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

There are two repository modes.

### Local Git (default)

The default mode writes to `contentDir` and runs Git, so the admin needs a Node
server with a writable checkout:

- Node 22 (or another Node-compatible host with `node:fs` and
  `node:child_process`),
- `git` installed with a configured user and push credentials,
- `contentDir` writable by the server process.

```bash
NUXT_CONTENT_DASHBOARD_PASSWORD=change-me \
NUXT_CONTENT_DASHBOARD_SESSION_SECRET=$(openssl rand -hex 32) \
node .output/server/index.mjs
```

### GitHub repository (Cloudflare Workers or Pages Functions)

Use the GitHub driver when the dashboard must be available in a browser without
a server checkout. The dashboard reads and commits Markdown through the GitHub
Contents API; a GitHub commit then starts the connected Cloudflare Pages build.
The browser never receives the GitHub token.

```ts
export default defineNuxtConfig({
  modules: ['nuxt-content-dashboard', '@nuxt/ui', '@nuxt/content'],
  contentDashboard: {
    contentDir: 'content',
    repository: {
      driver: 'github',
      owner: 'your-github-account',
      repository: 'your-site',
      branch: 'main',
      contentPath: 'content',
    },
    media: {
      destinations: [{
        id: 'r2',
        label: 'Cloudflare R2',
        driver: 's3',
        bucket: 'your-bucket',
        endpoint: 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com',
        region: 'auto',
        publicUrl: 'https://media.example.com',
      }],
    },
  },
})
```

Set these as server-side Cloudflare variables/secrets:

```text
NUXT_CONTENT_DASHBOARD_PASSWORD=change-me
NUXT_CONTENT_DASHBOARD_SESSION_SECRET=<random secret>
NUXT_CONTENT_DASHBOARD_REPOSITORY_TOKEN=<fine-grained GitHub token>
NUXT_CONTENT_DASHBOARD_MEDIA_R2_ACCESS_KEY_ID=<R2 access key>
NUXT_CONTENT_DASHBOARD_MEDIA_R2_SECRET_ACCESS_KEY=<R2 secret>
```

A GitHub token needs repository Contents read/write permission. For a
multi-site hosted service, use a GitHub App installation token instead of one
personal token; the repository driver keeps the credential server-side either
way. Configure the Nuxt app as a Cloudflare Worker/Pages Function so the
`/admin` page and `/api/content-dashboard/*` routes execute at runtime. A
static `nuxt generate` deployment can serve the public site but cannot run the
editor API.

Cloudflare's current Nuxt guide recommends Workers with Static Assets for new
full-stack deployments. A separate Pages project can serve the public static
site: the dashboard Worker commits to GitHub, and the Pages project rebuilds the
branch. Pages Deploy Hooks are optional when the project is already connected to
GitHub; set `NUXT_CONTENT_DASHBOARD_DEPLOY_HOOK` only when an explicit hook is
needed. The free Pages plan currently allows 500 builds per month, so frequent
saves should be batched or the plan/build target reviewed.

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
playground/                    Nuxt app used to develop the module (public site)
test/                          unit tests (paths, sessions, documents, requests, media, module)
```

## Playground

The `playground/` app runs the module against real content:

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
