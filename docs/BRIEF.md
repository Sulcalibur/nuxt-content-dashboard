# Project brief: nuxtcms

## Summary

`nuxtcms` ("Nuxt CMS") is a minimal, file-based content site built on Nuxt 4 and
Nuxt Content 3. Documents are Markdown or JSON files under `content/`; Nuxt
Content indexes them into a local SQLite database; two pages render an overview
list and any document by path. There is no admin UI, no external CMS and no
database server to operate. The bundled content is DayDeskr marketing copy for
an hourly workspace-booking concept.

## Purpose and users

What the code shows:

- The app is a generic content browser: a sidebar built from the content tree,
  an overview page listing every document, and a catch-all document page.
- The content is aimed at DayDeskr's two audiences: people who need a desk by
  the hour (`early-access.json`) and spaces with spare hours (`hosts.json`),
  plus a concept-validation page (`concept.json`).
- The README frames the project as "A small, file-based CMS" where "editing a
  file is editing the CMS", which suggests the primary user is whoever authors
  the `content/` folder, not an admin logging into a panel.

What is not stated anywhere and remains an open question: whether this is a
template/demo meant to be generalised, or the actual DayDeskr marketing site in
an early state.

## Current scope

Implemented and verified:

- Nuxt 4 app with `@nuxt/content`; SSR rendering of Markdown documents.
- `app/app.vue`: shell with brand header and a sidebar built from
  `queryCollectionNavigation('content')`.
- `app/pages/index.vue`: overview list of all content documents, ordered by path
  with title, path, arrow and optional description.
- `app/pages/[...slug].vue`: renders a document found by `route.path`;
  throws a 404 when no document matches.
- Two collections (`content` for Markdown pages, `landing` for JSON data) with
  optional `title`/`description` frontmatter schema.
- Sample content: homepage, FAQ, about page, design-system note, and three
  landing JSON files.
- All styling in one hand-written stylesheet with CSS custom-property tokens,
  a desktop sidebar layout and a single mobile breakpoint at 760px.

Not present:

- No admin/editor UI, no authentication, no forms backend (landing JSON points
  at external `forms.sulei.uk` iframes, which are not rendered anywhere).
- No search, pagination, tags, RSS, sitemap or SEO beyond `useSeoMeta` on the
  document page and static head metadata.
- No components, composables, stores, server routes, middleware or plugins.
- No tests, linter, formatter, type checker, CI or Docker setup.
- No rendering of the `landing` collection.

## Architecture and data flow

```
content/**/*.md ──┐
                  ├─> Nuxt Content (content.config.ts collections)
content/landing/*.json ─┘        │
                                ▼
                 .data/content/contents.sqlite  (better-sqlite3)
                                │
                ┌───────────────┴────────────────┐
                ▼                                ▼
  app.vue: queryCollectionNavigation     pages: queryCollection('content')
        (sidebar tree)                 index.vue (all, path ASC)
                                       [...slug].vue (path = route.path)
                                                │
                                                ▼
                                       ContentRenderer (Markdown -> HTML)
                                                │
                                                ▼
                                    app/assets/main.css (.prose styles)
```

- `nuxt.config.ts` registers only `@nuxt/content`, the global stylesheet and
  head metadata (`title: 'Nuxt CMS'`, viewport, description).
- The content database is generated at dev/build time into `.data/` and is
  gitignored. No remote content database is configured.
- `[...slug].vue` keys its `useAsyncData` by `doc-${route.path}`, so each route
  gets its own cache entry. The 404 is thrown during setup, so unknown paths
  produce a real error page.
- Because Nuxt's default rendering is SSR, the app runs on a server; static
  output is available via `nuxt generate` but currently fails (see below).

## Content model

`content.config.ts`:

| Collection | Type | Source | Schema |
|---|---|---|---|
| `content` | `page` | `**/*.md` (excludes `landing/*.json`, redundant since only `.md` is included) | `title?`, `description?` strings |
| `landing` | `data` | `landing/*.json` | none declared |

Routing follows file paths: `content/faq/index.md` → `/faq`,
`content/pages/about.md` → `/pages/about`,
`content/pages/design-system/ucard.md` → `/pages/design-system/ucard`.

If frontmatter is missing, Nuxt Content derives `title` and `description` from
the document's first H1 and first paragraph. Verified in the running app: the
frontmatter-less `content/homepage/index.md` appears in the sidebar as
"Welcome to DayDeskr".

The page template renders `doc.title` as an `<h1 class="title">` and CSS hides
the H1 inside rendered prose, so a Markdown H1 is not doubled.

## Key decisions inferred from the code

- **Filesystem over a headless CMS.** No Directus/Strapi/API client, no
  `runtimeConfig`, no database service. Nuxt Content plus SQLite was chosen to
  keep the whole CMS in the repo.
- **Two collections, one renderer.** Markdown pages share one catch-all route;
  structured landing data is modelled separately as a `data` collection,
  anticipating a custom landing template that was never built.
- **One global stylesheet, no utility framework.** `main.css` defines tokens
  (`--paper`, `--ink`, `--signal`, `--font-display`, ...) and component-ish
  classes, with a single media query for mobile.
- **Minimal dependency surface.** Only three direct dependencies: `nuxt`,
  `@nuxt/content`, `better-sqlite3`.
- **SSR by default, static generation intended.** The README documents
  `pnpm generate` for static output, implying static hosting was the goal, even
  though the app currently builds as SSR and generation fails.
- **pnpm** is the package manager (lockfile v9), though no version is pinned.

## Unfinished / risky

1. **Static generation is broken.** `pnpm generate` fails prerendering
   `/pages`, `/pages/design-system` and `/browse`:
   - `/pages` and `/pages/design-system` are sidebar links to directory paths
     that have no `index.md`.
   - `/browse` is linked from `content/homepage/index.md` and does not exist.
   This directly contradicts the README's "Static output" section. Fix by
   adding index documents, changing the sidebar to link only real pages, or
   removing/fixing dead links (or ignoring routes during prerender).
2. **Unused landing collection.** Three substantial JSON files are indexed but
   never displayed; their internal links (`/early-access`, `/hosts`,
   `/concept`) are also dead in this app. Either a landing page template is
   missing or the files are parked content.
3. **Mixed identities.** "Nuxt CMS" chrome around DayDeskr marketing copy, and
   a design-system document describing a `UCardFlexible` component that does
   not exist here (with Tailwind classes, while the project uses plain CSS).
   These read like content imported from other projects.
4. **No font loading.** The typography tokens name Instrument Sans, IBM Plex
   Mono and Archivo, but nothing loads them; the visual design silently
   degrades to system fonts.
5. **Sidebar quality.** Only two levels render, and index documents appear
   twice (parent + child with the same path). Deeper documents are unreachable
   from the sidebar.
6. **No automated checks.** No tests, lint, typecheck or CI; "done" is manual
   verification only.
7. **Not a git repository.** The checkout has no `.git`, so there is no history,
   no diff and no commit workflow here, despite being described as a worktree.
8. **Native dependency.** `better-sqlite3` compiles/downloads a native binary;
   installs on unusual platforms can need build tooling. (Not exercised beyond
   this machine.)

## Verified facts

- `pnpm dev`: serves `/` (200) and `/pages/about` with title "About DayDeskr".
- `pnpm build`: succeeds (Nuxt 4.7.1, @nuxt/content 3.17.0).
- `pnpm generate`: fails with 3 prerender 404s (listed above).
- No `.env`, `.env.example`, Dockerfile, CI config, test or lint config exists.
- `docs/`, `AGENTS.md` and `CLAUDE.md` did not exist before this brief.

## Open questions for the owner

1. Is this repo meant to be a reusable file-based CMS starter, or the DayDeskr
   site specifically? Which name/brand should win?
2. Should `content/landing/*.json` be rendered? If so, what should the
   `/early-access`, `/hosts` and `/concept` pages look like?
3. Is `content/pages/design-system/ucard.md` wanted here, or should it move to
   the project that owns `UCardFlexible`?
4. Where is the real git repository (or should one be initialised here)?
5. What is the deployment target: static hosting (`generate` must be fixed) or
   a Node server (`build`/`preview`)?
6. Should the fonts be self-hosted or added with a module such as `@nuxt/fonts`?
7. Should `/homepage` become the site root instead of the generic overview at
   `/`, and should `/browse` be created or the link removed?
8. Is a remote content database (e.g. for production) planned, or is the
   gitignored local SQLite file the whole story?
