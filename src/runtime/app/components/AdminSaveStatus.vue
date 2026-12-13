<script setup lang="ts">
import { computed } from 'vue'
import type { ContentDashboardSaveResult } from '../composables/useContentDashboardApi'

const props = defineProps<{
  result: ContentDashboardSaveResult | null
  error?: string
}>()

const notPushed = computed(
  () => Boolean(props.result?.committed) && !props.result?.pushed,
)
</script>

<template>
  <div role="status" aria-live="polite" class="min-h-6 text-sm">
    <UAlert v-if="error" color="error" variant="soft" :title="error" />
    <template v-else-if="result">
      <p class="flex flex-wrap items-center gap-2">
        <UBadge :color="result.saved ? 'success' : 'error'" variant="subtle">
          {{ result.saved ? 'Saved' : 'Not saved' }}
        </UBadge>
        <UBadge v-if="result.committed" color="success" variant="subtle">
          Committed {{ result.commit ?? '' }}
        </UBadge>
        <UBadge v-if="result.pushed" color="success" variant="subtle">
          Pushed
        </UBadge>
        <UBadge v-if="result.deployed" color="success" variant="subtle">
          Deployed
        </UBadge>
        <UBadge v-if="notPushed" color="warning" variant="subtle">
          Not pushed
        </UBadge>
      </p>
      <ul v-if="result.warnings.length" class="mt-2 space-y-1">
        <li v-for="(warning, index) in result.warnings" :key="index">
          <UAlert color="warning" variant="soft" :title="warning" />
        </li>
      </ul>
    </template>
  </div>
</template>
