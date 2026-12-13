<script setup lang="ts">
const { data: docs } = await useAsyncData('nav', () => queryCollectionNavigation('content'))
</script>

<template>
  <UApp>
    <div class="shell">
      <header class="head">
        <NuxtLink to="/" class="brand" aria-label="Sulcalibur home">
          <span class="brand-mark" aria-hidden="true" />
          <span class="brand-name">Sulcalibur</span>
        </NuxtLink>
        <p class="head-note">Writing · Photos · Notes</p>
      </header>

      <div class="body">
        <aside class="side" aria-label="Content tree">
          <p class="side-kicker">Content</p>
          <nav>
            <NuxtLink to="/" class="side-link">Home</NuxtLink>
            <NuxtLink to="/blog" class="side-link">Blog</NuxtLink>
            <NuxtLink to="/categories" class="side-link">Categories</NuxtLink>
            <NuxtLink to="/photos" class="side-link">Photos</NuxtLink>
            <NuxtLink to="/micro-posts" class="side-link">Micro posts</NuxtLink>
            <NuxtLink to="/search" class="side-link">Search</NuxtLink>
          </nav>
          <p class="side-kicker side-kicker--second">Documents</p>
          <nav>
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
          <slot />
        </main>
      </div>
    </div>
  </UApp>
</template>
