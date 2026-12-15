---
title: Welcome to the content dashboard
description: A short example post to show how documents appear in the dashboard and on the site.
date: 2026-01-10
categories:
  - general
tags:
  - example
draft: false
---

This post lives in `content/blog/welcome.md`. Open `/admin`, sign in, and edit it: the dashboard saves the file and commits it with Git.

## Writing

The editor is a plain Markdown editor with a split preview. The preview follows the text as you type, so you always see what the published page will look like.

You can write the usual Markdown:

- **bold** and *italic* text,
- [links](https://content.nuxt.com) to other pages,
- lists, quotes, tables and code blocks.

```ts
const posts = await queryCollection('content').all()
```

## Saving

Every save is a Git commit. Only the file you edited is staged, so nothing else in the repository is touched. When the branch has a remote, the commit is pushed and a deploy hook can be called.

> A failed commit or push never loses the edit: the file is written to disk first.
