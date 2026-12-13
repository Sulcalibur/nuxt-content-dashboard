<script setup lang="ts">
const { data: docs } = await useAsyncData('nav', () =>
  queryCollectionNavigation('content'),
)
</script>

<template>
  <div class="shell">
    <header class="head">
      <NuxtLink to="/" class="brand" aria-label="Nuxt CMS home">
        <span class="brand-mark" aria-hidden="true" />
        <span class="brand-name">Nuxt CMS</span>
      </NuxtLink>
      <p class="head-note">File-based · Nuxt Content</p>
    </header>

    <div class="body">
      <aside class="side" aria-label="Content tree">
        <p class="side-kicker">Content</p>
        <nav>
          <NuxtLink to="/" class="side-link">Overview</NuxtLink>
          <template v-for="item in docs ?? []" :key="item.path">
            <NuxtLink :to="item.path" class="side-link">{{ item.title }}</NuxtLink>
            <NuxtLink
              v-for="child in item.children ?? []"
              :key="child.path"
              :to="child.path"
              class="side-link side-link--child"
            >
              {{ child.title }}
            </NuxtLink>
          </template>
        </nav>
      </aside>

      <main class="main">
        <NuxtPage />
      </main>
    </div>
  </div>
</template>
