<script setup lang="ts">
import { computed } from 'vue'
import type { ContentDashboardSaveResult } from '../composables/useContentDashboardApi'

const props = defineProps<{
  result: ContentDashboardSaveResult | null
  error?: string
}>()

interface Step {
  label: string
  icon: string
  done: boolean
  /** Skipped because nothing before it succeeded. */
  idle: boolean
  hint?: string
}

const steps = computed<Step[]>(() => {
  const result = props.result
  const notPushed = Boolean(result?.committed) && !result?.pushed
  return [
    { label: 'Saved', icon: 'i-lucide-hard-drive', done: Boolean(result?.saved), idle: false },
    { label: result?.commit ? `Committed ${result.commit}` : 'Committed', icon: 'i-lucide-git-commit-horizontal', done: Boolean(result?.committed), idle: !result?.saved },
    { label: 'Pushed', icon: 'i-lucide-cloud-upload', done: Boolean(result?.pushed), idle: !result?.committed, hint: notPushed ? 'Not pushed' : undefined },
    { label: 'Deployed', icon: 'i-lucide-rocket', done: Boolean(result?.deployed), idle: !result?.pushed },
  ]
})
</script>

<template>
  <div role="status" aria-live="polite">
    <UAlert v-if="error" color="error" variant="soft" icon="i-lucide-triangle-alert" :title="error" />
    <template v-else-if="result">
      <ol class="flex flex-wrap items-center gap-1">
        <li v-for="(step, index) in steps" :key="step.label" class="flex items-center gap-1">
          <span
            class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] tracking-wide"
            :class="step.done
              ? 'border-success/40 bg-success/10 text-success'
              : step.idle
                ? 'border-muted/40 text-dimmed'
                : 'border-warning/40 bg-warning/10 text-warning'"
          >
            <UIcon :name="step.done ? 'i-lucide-check' : step.icon" class="size-3" aria-hidden="true" />
            {{ step.label }}
            <span v-if="step.hint && !step.done" class="text-warning/80">· {{ step.hint }}</span>
          </span>
          <UIcon v-if="index < steps.length - 1" name="i-lucide-chevron-right" class="size-3 text-dimmed" aria-hidden="true" />
        </li>
      </ol>
      <ul v-if="result.warnings.length" class="mt-3 space-y-1.5">
        <li v-for="(warning, index) in result.warnings" :key="index">
          <UAlert color="warning" variant="soft" icon="i-lucide-info" :title="warning" />
        </li>
      </ul>
    </template>
  </div>
</template>
