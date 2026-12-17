# nuxt-content-dashboard

A small admin dashboard for Nuxt Content. It edits the Markdown, MDX, JSON and
YAML files your site already uses, keeps media in one place, and saves
everything through Git.

No database, no user accounts. One module and one shared password.

![The Studio view: writing canvas, fields and blocks in the sidebar](docs/screenshots/studio-light.png)

I built this so I could give someone a browser editor for a Nuxt Content site
without running a separate CMS or a database. The files stay the source of
truth, and every save is a Git commit.

## What you get

- **Studio view** (the default): a writing canvas with 3 selectable widths
  (**Standard**, **Wide**, **Full**), a Markdown toolbar, component chips,
  the page type's fields in the sidebar, and a **Blocks** gallery of your site
  components, Markdown blocks, and inline `$doc` frontmatter bindings. Click
  a block to insert it or drag it into the editor.
- Four editor layouts per page type: **editorial** (2/3 writing + 1/3
  sidebar), **media** (hero image + details), **form** (tabbed fields, good for
  JSON and data pages) and **split** (source + preview). The layout button
  opens the Layout editor to change fields, widgets, widths, tabs and sections;
  changes are saved in the browser and can be copied as blueprint JSON. Page
  types and layouts can also be auto-discovered from your content folders and
  Nuxt `layouts/`.
- Root-level documents (`/slug.md`), folder creation, and a folder collection
  view: a filterable table for articles and data, or a card grid for image-heavy
  types, with New, Open, Duplicate and Delete.
- **Split** and **Preview** tabs: preview as formatted Markdown, rendered with
  your own `ContentRenderer` and components (**Site style**), or the live saved
  page in an iframe.
- Frontmatter edited as a form. Fields, tabs and widgets come from your
  [page types](#page-types), or from your Nuxt Content schema when a document
  has no type. Draft/published toggle and a collapsible SEO and social preview
  in the sidebar.
- Saves write the file, commit only that file with Git, push when the branch
  has an upstream, then optionally call a deploy hook.
- Diff against disk before saving, and per-file Git history with restore.
- Dedicated **Media library** workspace (plus an insert picker) with
  thumbnails, a filter, folder creation/renaming/deletion, drag-and-drop
  uploading and moving files between folders, and document usage tracking.
  Uploads go to a local folder or an S3-compatible bucket (Cloudflare R2,
  Amazon S3). Page types placed in the sidebar overview get a Media storage tab
  for changing the default destination and R2/S3 settings from the dashboard.
- Internal link and image checks.
- Dark mode.

![The same Studio view in dark mode](docs/screenshots/studio-dark.png)

![The collection view for a folder](docs/screenshots/collection-light.png)

## Install

For a step-by-step walkthrough of a fresh Nuxt Content site, see
[docs/SETUP.md](docs/SETUP.md).

You need a Nuxt 4 app and `@nuxt/ui`. `@nuxt/content` is optional, but most of
the useful bits (schema-driven forms, the site-style preview) need it.

```bash
pnpm add github:Sulcalibur/nuxt-content-dashboard
npx nuxi module add ui
```

Once published to npm, you can also install via `pnpm add nuxt-content-dashboard`.

If you don't have Nuxt Content yet:

```bash
npx nuxi module add content
```

Then add the module to `nuxt.config.ts`:

```ts
export default defineNuxtConfig({
  modules: ['@nuxt/ui', '@nuxt/content', 'nuxt-content-dashboard'],
  contentDashboard: {
    contentDir: 'content',
  },
})
```

Set a password and start the dev server:

```bash
NUXT_CONTENT_DASHBOARD_PASSWORD=change-me pnpm dev
```

Open `http://localhost:3000/admin`.

If your app has no stylesheet that imports Tailwind already, the module adds
one for you. If you do have one, leave it alone: the dashboard's components are
added to Tailwind's sources automatically.

## Saving

Every save does the same thing:

1. Writes the file to `contentDir` (creating it if needed).
2. Finds the Git work tree by walking up from the content directory, stages
   **only the edited file** (`git add -- <file>`, never `git add -A`) and
   commits it. Default message: `content: update <path>` (or `create`,
   `rename`, `delete`).
3. Pushes if `gitPush` is on and the branch has a remote upstream.
4. Calls `deployHookUrl` if one is set and the push worked.

If Git fails, the file is still saved and the warning is shown in the editor.
Renames and deletes use `git mv` / `git rm` and follow the same rules.

The button next to **Save** sets a custom commit message, whether to push, and
an optional author name and email for that commit. The Git config itself is not
changed.

![Reviewing changes before saving](docs/screenshots/diff.png)

## Configuration

| Option | Default | What it does |
|---|---|---|
| `adminPath` | `/admin` | Where the dashboard is mounted |
| `contentDir` | `<rootDir>/content` | Directory of documents to edit |
| `password` | `undefined` | Shared password. Prefer `NUXT_CONTENT_DASHBOARD_PASSWORD` |
| `sessionSecret` | `undefined` | Cookie signing secret. When missing it is derived from the password; set it in production |
| `deployHookUrl` | `undefined` | POSTed after a successful push |
| `gitPush` | `true` | Push after committing when a remote upstream exists |
| `media.destinations` | one local destination: `public/uploads` | Where uploads can go. The first one is the default |
| `media.maxSize` | `10485760` | Largest upload in bytes |
| `media.svg` | `block` | Set to `allow` to accept SVG uploads |
| `preview.wrapperClass` | `prose` | Class on the element that wraps the site-style preview |
| `components` | `[]` | Extra entries for the insert palette |
| `types` | `{}` | Page types. See [Page types](#page-types) |

### Environment variables

| Variable | What it's for |
|---|---|
| `NUXT_CONTENT_DASHBOARD_PASSWORD` | Shared dashboard password |
| `NUXT_CONTENT_DASHBOARD_SESSION_SECRET` | Cookie signing secret |
| `NUXT_CONTENT_DASHBOARD_DEPLOY_HOOK` | URL called after a successful push |
| `NUXT_CONTENT_DASHBOARD_MEDIA_<ID>_ACCESS_KEY_ID` | Access key for the S3-compatible destination `<ID>` |
| `NUXT_CONTENT_DASHBOARD_MEDIA_<ID>_SECRET_ACCESS_KEY` | Secret key for that destination |

`<ID>` is the destination's `id`, upper-cased, with `-` and `.` replaced by
`_`. Environment variables override the matching module options at runtime.

## Media

Uploads don't go in `content/`. Nuxt Content doesn't serve that directory, so a
file there would 404 on the site. Uploads go to a **destination** instead.

With no config there is one destination: `public/uploads`. Uploads there are
committed to Git and inserted as `/uploads/<file>`.

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  contentDashboard: {
    media: {
      destinations: [
        { id: 'uploads', label: 'Site uploads', driver: 'local', dir: 'public/uploads' },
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

**Local destinations** write to `dir`, relative to the Nuxt root. If `dir` is
inside `public/`, the URL prefix is worked out for you (`public/images` →
`/images`); otherwise set `publicPath`. Set `git: false` to keep uploads out of
the repository.

**S3-compatible destinations** cover Cloudflare R2, Amazon S3 and anything else
that speaks the S3 API:

- `endpoint` and `region`: for R2, `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`
  with region `auto` (the default when an endpoint is set). Amazon S3 needs no
  endpoint, just the bucket's region.
- `publicUrl`: where the objects are served from. R2 has no ACLs, so expose the
  bucket through a custom domain or its `r2.dev` development URL and use that.
  An uploaded file's URL is `<publicUrl>/<prefix>/<file>`.
- Credentials: put the R2/S3 access key in
  `NUXT_CONTENT_DASHBOARD_MEDIA_<ID>_ACCESS_KEY_ID` and the secret in
  `NUXT_CONTENT_DASHBOARD_MEDIA_<ID>_SECRET_ACCESS_KEY`. The module options also
  accept them for local development.
- `forcePathStyle: true` is only needed for services that address buckets by
  path.

Uploads go through the dashboard API, so the bucket needs no CORS setup. File
names are slugified and made unique, and only image, PDF, video and audio
extensions are accepted. Object-storage uploads are not committed to Git.

![The media library](docs/screenshots/media-library-new.png)

The media library is a searchable grid. Images show as thumbnails; PDFs, audio,
video and archives get a type icon. Clicking a file inserts it at the cursor:
image Markdown for pictures, a link for anything else. If you opened the
library from a field, clicking a file fills that field instead.

SVG uploads are blocked by default, since an SVG served from your own origin
can carry scripts. Set `media.svg: 'allow'` if you need them.

If your site uses `@nuxt/image`, add the destination's domain to
`image.domains`.

## Components

The **Insert** button (or `//` while typing in the editor) opens the palette.
It recursively scans your `components/content/` directory (including nested
folders), reading props, default `<slot />`, `<ContentSlot />` / `<MDCSlot />`,
and named slots, plus Markdown snippets and `{{ $doc.<field> }}` bindings for
the open document's frontmatter.

Rows can be clicked or dragged into the editor:

- Clicking inserts at the cursor, replacing a `//text` command if you typed one.
- Dragging inserts where the cursor was when the drag started. Snippets and
  components with no props or slots go in straight away. Components with props
  or slots open their form (with a live preview) and insert at that spot. The
  Image snippet opens the media library.
- Dropping ordinary image files still uploads them, as does pasting an image.

In the Studio view the **Blocks** tab is a visual gallery of your content
components, Markdown blocks, and **Document fields** (`$doc`). When a page type
sets `components`, the gallery only offers those components for that type.

![The Blocks gallery](docs/screenshots/gallery-light.png)

![The Insert palette](docs/screenshots/insert-palette.png)

Choosing a component with a default slot or named slots opens a form and inserts
a valid MDC block (`::name ... ::`). Slot-less components with simple props use
inline MDC syntax (`:name{...}`), and `json` or multiline props use a YAML
prop block (`--- ... ---`):

```mdc
::smoke-note{title="Hello" type="warning"}
#footer
From the footer slot
::
```

A prop named `src`, `image`, `img`, `cover`, `thumbnail`, `photo` or `poster`
is treated as an image and gets a button that opens the media library. A union
of string literals becomes a select; arrays and objects are passed as JSON.

Global components the dashboard can't discover can be listed by hand:

```ts
contentDashboard: {
  components: [
    { name: 'u-button', label: 'Button', props: { to: 'string', color: 'string' } },
  ],
}
```

The editor also checks Markdown while you type: unclosed components, closing
markers with nothing to close, component names that aren't in the palette,
internal links with no document behind them, and images that aren't in a local
media destination. Click a check to jump to the line.

The prop and slot reading is deliberately simple. Anything it can't read is
not offered in the form; the block can still be inserted and edited by hand.

## Page types

A page type describes one kind of document: which files it covers, which fields
the editor shows, how they are laid out, what a new document starts as, and
which key the Draft/Published toggle reads.

```ts
// nuxt.config.ts
const pageTypes = {
  'blog-post': {
    label: 'Blog post',
    match: ['blog/**/*.md'],
    editorLayout: 'editorial',
    components: ['content-callout', 'content-quote'],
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
      accent: { type: 'color', width: 'half' },
      tags: { type: 'tags' },
      draft: { type: 'toggle' },
    },
    layout: [
      { label: 'Post', fields: ['title', 'description', 'date', 'cover'] },
      { label: 'Organise', fields: ['tags', 'draft'] },
    ],
  },
}

export default defineNuxtConfig({
  contentDashboard: {
    types: pageTypes,
  },
})
```

![The layout editor for a page type](docs/screenshots/layout-editor.png)

**Which type a document has.** `match` is a list of globs relative to
`contentDir`. `*` and `?` stay in one folder, `**` crosses folders. The first
type whose glob matches wins. If `match` is left out, a type matches the folder
its `create.path` writes to. A document with no matching type gets the generic
form based on its Nuxt Content collection schema.

**Fields.** Each key of `fields` is a frontmatter key. `{}` is a plain text
field. The available types:

| Field type | Renders as | Notes |
|---|---|---|
| `text` (default) | single-line input | |
| `textarea` | multi-line input | |
| `number` | number input | |
| `toggle` | switch | |
| `select` | select | needs `options`: a list, or an object of value → label |
| `tags` | tag input | stored as a list of strings |
| `date` | Nuxt UI calendar date picker | stored as a `YYYY-MM-DD` string |
| `media` | URL input plus media library button | `destination` names a configured destination; defaults to the first |
| `color` | colour field | stored as a string |
| `json` | monospace textarea | parsed as JSON before writing |

Every field also takes `label`, `help`, `placeholder`, `required` and `width`
(`full` or `half`). Clearing a field removes the key from the frontmatter
instead of writing an empty value. Frontmatter keys no field describes stay
editable under **Other frontmatter**, and comments and key order in the YAML
are kept.

`layout` sets the order of the form's tabs and fields. Fields not listed go in a
final **More fields** tab, so nothing is hidden.

**Layout and components.** `editorLayout` picks the Studio layout for the type:
`editorial`, `media`, `form` or `split`. `components` limits the Blocks gallery
and component chips to the named components. `sidebar: 'overview'` promotes a
type (such as site settings) to its own top-level entry, and its form gets a
**Media storage** tab for choosing the default upload destination and filling in
the R2/S3 settings. The **Layout editor** in the toolbar changes layout, field
order, widgets, widths and tabs in the browser and can copy the updated
blueprint JSON back into your config.

**Creating documents.** The **New** dialog lists types that have a `create`
option. The file path comes from `create.path`, with `{title}`, `{slug}`
(the title as a slug), `{today}` (YYYY-MM-DD) and `{type}` (the type id)
replaced. For Markdown, `frontmatter` is written as YAML (string values,
including inside lists, get the same variables) followed by `body`. For JSON
and YAML files, `frontmatter` becomes the file, or `content` replaces the whole
file. Without any `create` option, the New dialog uses its built-in templates.

**Draft toggle.** `draftField` is the frontmatter key the Draft/Published
toggle reads and writes. It defaults to `draft`; `draftField: false` hides the
toggle for that type.

Mistakes fail at startup with the type and key named: unknown field types, a
`select` without options, a layout that names a missing field or lists one
twice, a `create.path` outside `contentDir` or with `..`, a nested object in
create frontmatter, and a `media` field pointing at an unknown destination.

## Preview

The editor has three tabs besides the Studio: **Split** (source and preview side
by side, draggable divider), **Preview**, and **Changes**. The preview pane has
three modes:

- **Formatted**: parsed Markdown in a neutral wrapper, no site CSS.
- **Site style**: rendered through your own `ContentRenderer` and components.
  Use `preview.wrapperClass` to match your article markup (default `prose`).
- **Live page**: the saved route in an iframe.

Frontmatter is not rendered; `{{ $doc.x }}` values resolve from it. The preview
follows unsaved text as you type.

## Security

- One shared password, compared in constant time. The session cookie is HMAC
  signed, httpOnly, `sameSite=lax`, `secure` in production, and lasts 7 days.
- Every path from the client is resolved and checked. Absolute paths, `..`,
  null bytes, symlinks escaping `contentDir` or a media destination, and
  extensions other than `.md`, `.mdx`, `.json`, `.yml`, `.yaml` for documents
  are rejected with a 403.
- Every API route except login requires a valid session; `/admin` redirects to
  `/admin/login` without one.
- Passwords, session secrets, deploy hook URLs and storage credentials stay in
  private runtime config and environment variables. The browser never sees
  them.

## Deployment

The public site can be static (`nuxt generate`), but the dashboard writes files
and runs Git, so it needs a Node server with a checkout:

- Node 22 (or another Node host with `node:fs` and `node:child_process`),
- `git` installed, committing, and able to push if you want pushes,
- `contentDir` writable by the server process.

```bash
NUXT_CONTENT_DASHBOARD_PASSWORD=change-me \
NUXT_CONTENT_DASHBOARD_SESSION_SECRET=$(openssl rand -hex 32) \
node .output/server/index.mjs
```

## Development

The repo is the module plus a small playground app:

```
src/                 the module
playground/          example Nuxt Content site using the module
test/                Vitest unit tests
docs/                brief, spec, decision log
```

```bash
pnpm install
NUXT_CONTENT_DASHBOARD_PASSWORD=dev pnpm dev   # playground at localhost:3000
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm generate
```

## License

MIT
