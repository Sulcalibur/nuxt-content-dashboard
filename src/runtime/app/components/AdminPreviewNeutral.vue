<template>
  <div class="ncd-formatted">
    <slot />
  </div>
</template>

<style scoped>
/* A neutral reading style for the "Formatted" preview: semantic HTML with
   plain typography, independent of the host site's prose design. */
.ncd-formatted {
  max-width: 72ch;
  margin: 0 auto;
  padding: 1.5rem 1.75rem;
  font-size: 0.9375rem;
  line-height: 1.7;
}

.ncd-formatted :deep(> *:first-child) {
  margin-top: 0;
}

.ncd-formatted :deep(h1),
.ncd-formatted :deep(h2),
.ncd-formatted :deep(h3),
.ncd-formatted :deep(h4),
.ncd-formatted :deep(h5),
.ncd-formatted :deep(h6) {
  font-weight: 600;
  line-height: 1.3;
}

.ncd-formatted :deep(h1) {
  font-size: 1.75rem;
  margin: 1.5em 0 0.5em;
}

.ncd-formatted :deep(h2) {
  font-size: 1.375rem;
  margin: 1.5em 0 0.5em;
}

.ncd-formatted :deep(h3) {
  font-size: 1.125rem;
  margin: 1.25em 0 0.4em;
}

.ncd-formatted :deep(h4),
.ncd-formatted :deep(h5),
.ncd-formatted :deep(h6) {
  font-size: 1rem;
  margin: 1.25em 0 0.4em;
}

.ncd-formatted :deep(p) {
  margin: 0.75em 0;
}

.ncd-formatted :deep(a) {
  color: var(--ui-primary, #2563eb);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.ncd-formatted :deep(ul),
.ncd-formatted :deep(ol) {
  margin: 0.75em 0;
  padding-inline-start: 1.5em;
}

.ncd-formatted :deep(ul) {
  list-style: disc;
}

.ncd-formatted :deep(ol) {
  list-style: decimal;
}

.ncd-formatted :deep(li) {
  margin: 0.25em 0;
}

.ncd-formatted :deep(blockquote) {
  margin: 1em 0;
  padding-inline-start: 1em;
  border-inline-start: 3px solid var(--ui-border, #d4d4d8);
  opacity: 0.85;
}

.ncd-formatted :deep(code) {
  padding: 0.15em 0.35em;
  border-radius: 0.25rem;
  background: var(--ui-bg-elevated, rgb(0 0 0 / 0.06));
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.875em;
}

.ncd-formatted :deep(pre) {
  margin: 1em 0;
  padding: 0.875rem 1rem;
  overflow-x: auto;
  border-radius: 0.5rem;
  background: var(--ui-bg-elevated, rgb(0 0 0 / 0.06));
}

.ncd-formatted :deep(pre code) {
  padding: 0;
  background: none;
  font-size: 0.85em;
}

.ncd-formatted :deep(img) {
  max-width: 100%;
  height: auto;
  margin: 1em 0;
  border-radius: 0.375rem;
}

.ncd-formatted :deep(hr) {
  margin: 1.5em 0;
  border: 0;
  border-top: 1px solid var(--ui-border, #d4d4d8);
}

.ncd-formatted :deep(table) {
  width: 100%;
  margin: 1em 0;
  border-collapse: collapse;
  font-size: 0.9em;
}

.ncd-formatted :deep(th),
.ncd-formatted :deep(td) {
  padding: 0.4em 0.6em;
  border: 1px solid var(--ui-border, #d4d4d8);
  text-align: start;
}
</style>
