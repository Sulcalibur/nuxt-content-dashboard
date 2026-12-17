# Adding the dashboard to a Nuxt site

This walks through adding `nuxt-content-dashboard` to a Nuxt 4 site and
setting it up. If you already have a Nuxt Content site, skip to
[Install the module](#2-install-the-module).

## 1. Have a Nuxt 4 site with Nuxt Content

If you're starting from nothing:

```bash
npx nuxi@latest init my-site
cd my-site
pnpm install
```

Add Nuxt Content:

```bash
npx nuxi module add content
```

You need a `content.config.ts` and a `content/` folder. A minimal setup:

```ts
// content.config.ts
import { defineContentConfig, defineCollection, z } from '@nuxt/content'

export default defineContentConfig({
  collections: {
    content: defineCollection({
      type: 'page',
      source: '**/*.md',
      schema: z.object({
        title: z.string(),
        description: z.string().optional(),
        date: z.string().optional(),
        draft: z.boolean().default(false),
      }),
    }),
  },
})
```

Create `content/welcome.md`:

```md
---
title: Welcome
description: A first page
date: 2026-01-01
draft: false
---

# Welcome

This is the first page.
```

`pnpm dev` and check the page renders on your site before adding the
dashboard. If Nuxt Content isn't set up, the dashboard still edits files, but
you lose the site-style preview and the collection-driven form.

## 2. Install the module

You need `@nuxt/ui` as well as the dashboard module. Nuxt UI provides the
dashboard's interface.

```bash
pnpm add github:Sulcalibur/nuxt-content-dashboard
npx nuxi module add ui
```

Once published to npm, you can install via `pnpm add nuxt-content-dashboard`. If
you're installing from a local checkout, build the module repo and add it by
path:

```bash
# in the module repo
pnpm install
pnpm build

# in your site
pnpm add file:../nuxt-content-dashboard
```

## 3. Add it to `nuxt.config.ts`

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@nuxt/ui', '@nuxt/content', 'nuxt-content-dashboard'],
  contentDashboard: {
    contentDir: 'content',
  },
})
```

That's the minimum. The dashboard is mounted at `/admin` and edits the files in
`content/`.

If your site has no stylesheet that imports Tailwind already, the module adds
one for you. If you do have `assets/css/main.css`, keep it as it is; the
dashboard's own components are added to Tailwind's sources automatically.

## 4. Set a password

Put the password in the site's `.env` file (don't commit it):

```bash
NUXT_CONTENT_DASHBOARD_PASSWORD=change-me
```

Make sure `.env` is in `.gitignore`.

Start the dev server:

```bash
pnpm dev
```

Open `http://localhost:3000/admin`, sign in with the password, and open a
document. It opens in the **Studio** view: Markdown on the left, fields on the
right. If the document has cover or image fields those are in the sidebar too.
Edit it, press Save, and check `git log` in the site's repo. You should see a
commit like `content: update welcome.md`.

Click a folder in the sidebar to see its collection view (a table for articles,
a card grid for image-led types). The buttons along the top switch between
Studio, Split, Preview, Changes and History, switch canvas widths (**Standard**,
**Wide**, **Full**), and the page type button (for example "Blog post ·
Editorial") opens the Layout editor.

## 5. Optional: page types

A page type gives one kind of document its own form: fields, tabs, the New
document template, and which frontmatter key means draft. Without one, the
Frontmatter form is built from the Nuxt Content collection schema.

Keep types in a file and import it in `nuxt.config.ts`:

```ts
// page-types.ts
export const pageTypes = {
  'blog-post': {
    label: 'Blog post',
    match: ['blog/**/*.md'],
    editorLayout: 'editorial',
    components: ['content-callout', 'content-quote'],
    create: {
      path: 'blog/{slug}.md',
      frontmatter: { title: '{title}', date: '{today}', draft: true },
      body: '# {title}\n',
    },
    fields: {
      title: { required: true },
      date: { type: 'date' },
      cover: { type: 'media' },
      tags: { type: 'tags' },
      draft: { type: 'toggle' },
    },
    layout: [
      { label: 'Post', fields: ['title', 'date', 'cover'] },
      { label: 'Organise', fields: ['tags', 'draft'] },
    ],
  },
}
```

```ts
// nuxt.config.ts
import { pageTypes } from './page-types'

export default defineNuxtConfig({
  contentDashboard: {
    contentDir: 'content',
    types: pageTypes,
  },
})
```

Field types are `text`, `textarea`, `number`, `toggle`, `select`, `tags`,
`date`, `media`, `color` and `json`. Add `width: 'half'` to put two fields on
one row. Unknown frontmatter keys stay editable under **Other frontmatter**. A
layout lists fields in tab order; anything left out goes into a final tab.

`editorLayout` picks the Studio layout for the type: `editorial` (writing canvas
plus sidebar), `media` (hero image plus details), `form` (tabbed fields) or
`split`. `components` limits the component gallery and chips to those component
names. `sidebar: 'overview'` gives the type its own top-level sidebar entry; its
form then gets a **Media storage** tab where the default upload destination and
R2/S3 settings can be edited from the dashboard (saved to the app's `.env`).

## 6. Optional: uploads

With no media config, uploads go to `public/uploads`, are committed to Git and
inserted into the document as `/uploads/<file>`. That's fine for a site whose
repo can hold its images.

To put uploads on Cloudflare R2 (or S3), add a destination in `nuxt.config.ts`
and the credentials in `.env`:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  contentDashboard: {
    contentDir: 'content',
    media: {
      destinations: [
        { id: 'uploads', label: 'Site uploads', driver: 'local', dir: 'public/uploads' },
        {
          id: 'r2',
          label: 'Cloudflare R2',
          driver: 's3',
          bucket: 'my-site-media',
          endpoint: 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com',
          region: 'auto',
          publicUrl: 'https://media.example.com',
        },
      ],
    },
  },
})
```

```bash
# .env
NUXT_CONTENT_DASHBOARD_MEDIA_R2_ACCESS_KEY_ID=your-access-key
NUXT_CONTENT_DASHBOARD_MEDIA_R2_SECRET_ACCESS_KEY=your-secret-key
```

The first destination in the list is the default. An R2 bucket has no ACLs, so
`publicUrl` needs to be a custom domain or the bucket's `r2.dev` URL, and the
bucket must be publicly readable for images to show and for links to work.

SVG uploads are blocked unless you set `media.svg: 'allow'`. Media destinations
can also be configured from the dashboard when a page type has the
`sidebar: 'overview'` option (its form gets a Media storage tab).

## 7. Optional: insertable components

Any `.vue` file in `components/content/` (including nested folders) appears in
the dashboard's Insert palette and Blocks gallery, with its props and slots
read from the file. Put one there:

```vue
<!-- components/content/Callout.vue -->
<script setup lang="ts">
defineProps<{ title?: string }>()
</script>

<template>
  <aside class="callout">
    <strong v-if="title">{{ title }}</strong>
    <slot />
  </aside>
</template>
```

Restart the dev server. The palette now lists `Callout`; clicking it (or
dragging it into the editor) inserts an MDC block, asking for the title first.

## 8. Production

The dashboard writes files and runs Git, so the site needs a **Node server with
a checkout** — not static hosting. The public site can still be prerendered;
just serve `/admin` and its API from the Node server.

On the server:

- `git` installed and able to commit (user name and email set) and push if you
  want pushes,
- the content directory writable by the Node process,
- these environment variables set:

```bash
NUXT_CONTENT_DASHBOARD_PASSWORD=change-me
NUXT_CONTENT_DASHBOARD_SESSION_SECRET=$(openssl rand -hex 32)
# optional
NUXT_CONTENT_DASHBOARD_DEPLOY_HOOK=https://deploy.example.com/hook
```

Build and start:

```bash
pnpm build
node .output/server/index.mjs
```

If the server runs a deploy hook, pushes made by the dashboard trigger it.
Otherwise the push itself is your deploy trigger.

## Troubleshooting

- **Warning: no dashboard password is set** — `NUXT_CONTENT_DASHBOARD_PASSWORD`
  wasn't visible when the server started. Put it in `.env` for local dev or in
  the process environment in production.
- **Warning: media destination "r2" has no credentials** — the access key or
  secret env var for that destination id is missing.
- **Dashboard has no styling** — `@nuxt/ui` isn't registered. Add it to
  `modules` and run `npx nuxi module add ui` if it isn't installed.
- **Save works but Git fails** — the file is still written. Check the warning
  in the editor: usually there is no Git repo above `contentDir`, no commit
  identity configured, or no remote/credentials for pushing.
- **422/500 saving a page** — two editors tried to save the same file; reload
  and merge. The dashboard refuses to overwrite a newer file.
- **Uploaded image 404s** — uploads can't live under `content/`.
  Nuxt Content doesn't serve that folder. Use the default `public/uploads` or
  an object-storage destination.
