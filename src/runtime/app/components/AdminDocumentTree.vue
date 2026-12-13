<script setup lang="ts">
import { computed } from 'vue'

interface DocumentGroup {
  folder: string
  documents: string[]
}

const props = defineProps<{
  documents: string[]
  selected: string | null
}>()

const emit = defineEmits<{ select: [path: string] }>()

const groups = computed<DocumentGroup[]>(() => {
  const byFolder = new Map<string, string[]>()
  for (const document of props.documents) {
    const separator = document.lastIndexOf('/')
    const folder = separator === -1 ? '' : document.slice(0, separator)
    const bucket = byFolder.get(folder)
    if (bucket) bucket.push(document)
    else byFolder.set(folder, [document])
  }
  return [...byFolder.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([folder, documents]) => ({ folder, documents }))
})

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}
</script>

<template>
  <nav aria-label="Content documents" class="min-w-0">
    <div class="flex items-center justify-between gap-2">
      <h2 class="text-sm font-semibold text-muted">Documents</h2>
      <slot name="actions" />
    </div>

    <p v-if="!documents.length" class="mt-2 text-sm text-muted">
      No documents yet.
    </p>

    <section v-for="group in groups" :key="group.folder" class="mt-4">
      <h3 class="text-xs font-semibold tracking-wide text-muted uppercase">
        {{ group.folder || 'Root' }}
      </h3>
      <ul class="mt-1 space-y-1">
        <li v-for="document in group.documents" :key="document">
          <UButton
            variant="ghost"
            color="neutral"
            block
            class="justify-start text-left"
            :aria-current="document === selected ? 'true' : undefined"
            @click="emit('select', document)"
          >
            <span class="truncate font-mono text-xs">{{ fileName(document) }}</span>
          </UButton>
        </li>
      </ul>
    </section>
  </nav>
</template>
