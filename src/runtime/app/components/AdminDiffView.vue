<script setup lang="ts">
import { computed } from 'vue'

interface Props {
  /** The content as loaded from disk. */
  original: string
  /** The content in the editor. */
  current: string
}

interface Row {
  kind: 'context' | 'added' | 'removed'
  text: string
  oldLine?: number
  newLine?: number
}

/** Longest common subsequence is quadratic; large files are clipped. */
const MAX_LINES = 1500

const props = defineProps<Props>()

const rows = computed<Row[]>(() => {
  const a = props.original.split('\n').slice(0, MAX_LINES)
  const b = props.current.split('\n').slice(0, MAX_LINES)
  const n = a.length
  const m = b.length
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j]
        ? dp[i + 1]![j + 1]! + 1
        : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
    }
  }
  const out: Row[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ kind: 'context', text: a[i]!, oldLine: i + 1, newLine: j + 1 })
      i++
      j++
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      out.push({ kind: 'removed', text: a[i]!, oldLine: i + 1 })
      i++
    } else {
      out.push({ kind: 'added', text: b[j]!, newLine: j + 1 })
      j++
    }
  }
  while (i < n) out.push({ kind: 'removed', text: a[i]!, oldLine: ++i })
  while (j < m) out.push({ kind: 'added', text: b[j]!, newLine: ++j })
  return out
})

const added = computed(() => rows.value.filter((row) => row.kind === 'added').length)
const removed = computed(() => rows.value.filter((row) => row.kind === 'removed').length)
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div class="flex items-center gap-4 border-b border-default px-4 py-2 text-xs">
      <span class="font-mono text-success tabular-nums">+{{ added }}</span>
      <span class="font-mono text-error tabular-nums">-{{ removed }}</span>
      <span class="text-dimmed">against the version on disk</span>
    </div>
    <p v-if="added === 0 && removed === 0" class="p-6 text-sm text-muted">
      No changes yet.
    </p>
    <ol v-else class="min-h-0 flex-1 overflow-auto py-2 font-mono text-[12px] leading-6">
      <li
        v-for="(row, index) in rows"
        :key="index"
        class="flex gap-3 px-4 whitespace-pre-wrap"
        :class="row.kind === 'added'
          ? 'bg-success/10 text-success'
          : row.kind === 'removed'
            ? 'bg-error/10 text-error'
            : 'text-muted'"
      >
        <span class="w-8 shrink-0 text-right text-dimmed select-none">{{ row.oldLine ?? '' }}</span>
        <span class="w-8 shrink-0 text-right text-dimmed select-none">{{ row.newLine ?? '' }}</span>
        <span class="w-4 shrink-0 select-none">{{ row.kind === 'added' ? '+' : row.kind === 'removed' ? '-' : ' ' }}</span>
        <span class="min-w-0">{{ row.text || ' ' }}</span>
      </li>
    </ol>
  </div>
</template>
