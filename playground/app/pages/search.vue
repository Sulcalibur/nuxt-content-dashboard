<script setup lang="ts">
const route = useRoute()
const router = useRouter()
const query = computed(() => String(route.query.q ?? '').trim())

const { data: results, pending } = await useAsyncData(
  () => `search-${query.value}`,
  () =>
    query.value
      ? queryCollection('content')
          .where('title', 'LIKE', `%${query.value}%`)
          .limit(20)
          .all()
      : Promise.resolve([]),
  { watch: [query] },
)

useSeoMeta({ title: 'Search' })
</script>

<template>
  <section>
    <p class="kicker">Find</p>
    <h1 class="title">Search</h1>
    <form class="search-form" role="search" @submit.prevent>
      <label class="visually-hidden" for="q">Search documents</label>
      <input
        id="q"
        :value="query"
        name="q"
        type="search"
        placeholder="Search titles"
        @input="(event) => router.replace({ query: { q: (event.target as HTMLInputElement).value } })"
      >
    </form>

    <p v-if="pending" class="muted">Searching…</p>
    <ul v-else class="post-list">
      <li v-for="doc in results ?? []" :key="doc.path" class="post">
        <NuxtLink :to="doc.path" class="post-link">
          <span class="post-title">{{ doc.title }}</span>
          <span class="post-date">{{ doc.path }}</span>
        </NuxtLink>
      </li>
      <li v-if="query && !results?.length" class="muted">Nothing matches “{{ query }}”.</li>
    </ul>
  </section>
</template>
