# nuxt-content-dashboard

A CMS dashboard for [Nuxt Content](https://content.nuxt.com): edit the Markdown
files your site already indexes from the browser, at `/admin`.

The module adds dashboard pages and an HTTP API on top of a Nuxt Content site:
list and edit documents (body + frontmatter), create, delete and rename them,
upload media and toggle draft/publish status. There are no user accounts - the
dashboard is protected by one shared password and a signed session cookie.

> Status: scaffold only (`0.0.1`). The dashboard UI and API are being built;
> the module options and runtime config are already in place.

## Install

```bash
pnpm add nuxt-content-dashboard
```

Requires a Nuxt 4 app that already uses `@nuxt/content`.

## Usage

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@nuxt/content', 'nuxt-content-dashboard'],
  contentDashboard: {
    adminPath: '/admin',
  },
})
```

Then open `/admin` in your app.

## Options

| Option | Default | Purpose |
|---|---|---|
| `adminPath` | `/admin` | Where the dashboard is mounted |
| `password` | `undefined` | Fallback when the env var is missing (dev only) |
| `sessionSecret` | `undefined` | Cookie signing; `NUXT_CONTENT_DASHBOARD_SESSION_SECRET` overrides |
| `uploadsDir` | `public/uploads` | Where media uploads are written |
| `maxUploadSize` | `10MB` (10485760 bytes) | Upload limit |

## Environment variables

| Variable | Purpose |
|---|---|
| `NUXT_CONTENT_DASHBOARD_PASSWORD` | Shared dashboard password |
| `NUXT_CONTENT_DASHBOARD_SESSION_SECRET` | Secret used to sign the session cookie |

```bash
NUXT_CONTENT_DASHBOARD_PASSWORD=change-me \
NUXT_CONTENT_DASHBOARD_SESSION_SECRET=$(openssl rand -hex 32) \
node .output/server/index.mjs
```

## Deployment

The public site can be prerendered (`nuxt generate`). The admin writes files to
disk, so it needs a **Node server** (`node .output/server/index.mjs`, or any
Node-compatible host) - not a static host. Keep the content and uploads
directories writable by that process.

## Repository layout

```
src/module.ts        module definition and options
src/runtime/         dashboard pages, composables and server routes (later)
playground/          Nuxt app used to develop the module (public site)
test/                unit tests
docs/                project brief and agreed spec
```

## Playground

The `playground/` app runs the module against real content:

```bash
pnpm install
pnpm dev          # playground dev server, http://localhost:3000
pnpm dev:build    # production build of the playground
pnpm generate     # static generation of the playground (see note)
pnpm build        # build the module into dist/
pnpm lint         # ESLint
pnpm lint:fix     # ESLint with --fix
pnpm typecheck    # vue-tsc
pnpm test         # Vitest
```

`pnpm generate` currently fails: the sample playground content links to
`/pages`, `/pages/design-system` and `/browse`, which do not exist yet. The
public site build (`pnpm dev:build`) and the module build (`pnpm build`) pass.
