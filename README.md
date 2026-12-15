# nuxt-content-dashboard

A small content dashboard for [Nuxt Content](https://content.nuxt.com) sites:
edit the Markdown, MDX, JSON and YAML files your site already indexes from the
browser, at `/admin`, and save through Git.

The module adds the dashboard pages, a Nuxt UI layout and an HTTP API:

- list, view, create, rename, edit and delete documents under one content
  directory;
- a frontmatter form editor (typed fields, draft/published toggle), a styled
  draft preview and the live page, a changes diff and the Git history with
  revision restore;
- media library (list, upload, insert, delete) and full-text search;
- every save is written to disk first, then committed with Git (and pushed, and
  optionally deployed) - a Git failure never loses the edit, and a stale editor
  never overwrites a newer file;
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

Your app's CSS must load Tailwind and Nuxt UI, and tell Tailwind to scan this
module's components (they live in `node_modules`, which Tailwind skips by
default):

```css
/* assets/css/main.css */
@import 'tailwindcss';
@import '@nuxt/ui';

@source "../../node_modules/nuxt-content-dashboard/dist/runtime";
```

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

## Environment variables

| Variable | Purpose |
|---|---|
| `NUXT_CONTENT_DASHBOARD_PASSWORD` | Shared dashboard password |
| `NUXT_CONTENT_DASHBOARD_SESSION_SECRET` | Secret used to sign the session cookie |
| `NUXT_CONTENT_DASHBOARD_DEPLOY_HOOK` | URL POSTed after a successful Git push |

They override the matching module options at runtime.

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

## Security

- One shared password, compared in constant time; the session cookie is HMAC
  signed, httpOnly, `sameSite=lax`, `secure` in production, and expires after
  7 days.
- Every client-supplied path is resolved and checked: absolute paths, `..`
  segments, null bytes, symlink escapes outside `contentDir` and extensions
  other than `.md`, `.mdx`, `.json`, `.yml`, `.yaml` are rejected with a 403.
- All API routes except `/login` require a valid session (401 otherwise), and
  `/admin` redirects to `/admin/login` without one.
- Credentials live in private `runtimeConfig` only; the browser never sees the
  password, the session secret or the deploy hook URL.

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
| PUT | `/documents/<path>` | Save `{ content, version? }`; 409 when `version` is stale |
| POST | `/documents` | Create `{ path, content }` |
| DELETE | `/documents/<path>` | Delete |
| POST | `/documents/<path>/rename` | Rename `{ to }` |
| GET | `/documents/<path>/history` | Git history of the file |
| GET | `/documents/<path>/revision?commit=` | The file at one commit |
| GET | `/search?q=` | Full-text matches across documents |
| GET | `/media` | Media files in the content directory |
| POST | `/media` | Upload one file (multipart `file`, optional `directory`) |
| DELETE | `/media?path=` | Delete one media file |
| GET | `/schema?path=` | Collection and indexed fields (only with `@nuxt/content`) |

## Repository layout

```
src/module.ts                  module definition and options
src/runtime/app/               dashboard pages, shell component, components, composable
src/runtime/server/            API handlers and (auth, paths, Git, documents) utils
playground/                    Nuxt app used to develop the module (public site)
test/                          unit tests (paths, sessions, documents, requests, module)
docs/                          project brief and agreed spec
```

## Playground

The `playground/` app runs the module against real content:

```bash
pnpm install
pnpm dev          # playground dev server, http://localhost:3000
pnpm dev:build    # production build of the playground
pnpm build        # build the module into dist/
pnpm lint         # ESLint
pnpm typecheck    # vue-tsc
pnpm test         # Vitest
```

Set `NUXT_CONTENT_DASHBOARD_PASSWORD` before `pnpm dev` to sign in at
`http://localhost:3000/admin`.
