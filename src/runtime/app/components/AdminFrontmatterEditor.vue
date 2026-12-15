<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { parse, stringify } from 'yaml'

interface Props {
  /** The whole document, frontmatter included. */
  content: string
  /** Reloads the form when the document changes. */
  path: string
  /** Bumped by the parent when the content was replaced (e.g. a restore). */
  version?: number
  /** Nuxt Content collection this document belongs to, when known. */
  collection?: string | null
  /** Field types indexed for that collection. */
  schema?: Record<string, string>
}

type FieldKind = 'string' | 'number' | 'boolean' | 'list' | 'json'

interface Field {
  key: string
  kind: FieldKind
  value: string | number | boolean
}

const props = defineProps<Props>()
const emit = defineEmits<{ 'update:content': [value: string] }>()

/** Splits `---` delimited YAML from the body, like the server does. */
function split(source: string): { data: string | null, body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source)
  if (!match) return { data: null, body: source }
  return { data: match[1] ?? '', body: source.slice(match[0].length) }
}

function join(data: string, body: string): string {
  const rest = body.startsWith('\n') ? body.slice(1) : body
  return `---\n${data}\n---\n${rest}`
}

const source = computed(() => split(props.content))
const fields = ref<Field[]>([])
const newKey = ref('')

function toFields(data: string | null): Field[] {
  if (data === null) return []
  const parsed: unknown = parse(data) ?? {}
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return []
  return Object.entries(parsed as Record<string, unknown>).map(([key, value]) => {
    if (typeof value === 'boolean') return { key, kind: 'boolean', value }
    if (typeof value === 'number') return { key, kind: 'number', value }
    if (Array.isArray(value)) return { key, kind: 'list', value: value.join(', ') }
    if (value !== null && typeof value === 'object') {
      return { key, kind: 'json', value: JSON.stringify(value, null, 2) }
    }
    return { key, kind: 'string', value: value === null ? '' : String(value) }
  })
}

watch(
  [() => props.path, () => props.version],
  () => {
    fields.value = toFields(source.value.data)
  },
  { immediate: true },
)

function fieldValue(field: Field): unknown {
  switch (field.kind) {
    case 'boolean':
      return Boolean(field.value)
    case 'number':
      return Number(field.value)
    case 'list':
      return String(field.value)
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    case 'json':
      try {
        return JSON.parse(String(field.value))
      } catch {
        return String(field.value)
      }
    default:
      return String(field.value)
  }
}

function apply() {
  const data = stringify(Object.fromEntries(fields.value.map((field) => [field.key, fieldValue(field)]))).trimEnd()
  emit('update:content', join(data, source.value.body))
}

function setValue(field: Field, value: string | number | boolean) {
  field.value = value
}

function kindFor(key: string): FieldKind {
  switch (props.schema?.[key]) {
    case 'boolean':
      return 'boolean'
    case 'json':
      return 'json'
    case 'integer':
    case 'number':
    case 'float':
      return 'number'
    default:
      return 'string'
  }
}

function addField() {
  const key = newKey.value.trim()
  if (!key || fields.value.some((field) => field.key === key)) return
  fields.value.push({ key, kind: kindFor(key), value: kindFor(key) === 'boolean' ? false : '' })
  newKey.value = ''
  apply()
}

function removeField(index: number) {
  fields.value.splice(index, 1)
  apply()
}

function initFrontmatter() {
  fields.value = [{ key: 'title', kind: 'string', value: '' }]
  apply()
}
</script>

<template>
  <div class="space-y-4 p-5">
    <p v-if="collection" class="flex items-center gap-1.5 font-mono text-[10px] tracking-wider text-dimmed uppercase">
      <UIcon name="i-lucide-database" class="size-3" aria-hidden="true" />
      Collection: {{ collection }}
      <span v-if="Object.keys(schema ?? {}).length">· {{ Object.keys(schema ?? {}).length }} indexed fields</span>
    </p>
    <div v-if="source.data === null" class="flex flex-col items-start gap-2">
      <p class="text-sm text-muted">This document has no frontmatter.</p>
      <UButton icon="i-lucide-plus" label="Add frontmatter" size="sm" variant="outline" color="neutral" @click="initFrontmatter" />
    </div>

    <template v-else>
      <div v-for="(field, index) in fields" :key="field.key" class="flex items-start gap-2">
        <div class="min-w-0 flex-1">
          <UFormField :label="field.key">
            <USwitch
              v-if="field.kind === 'boolean'"
              :model-value="Boolean(field.value)"
              @update:model-value="(value: boolean) => { setValue(field, value); apply() }"
            />
            <UInput
              v-else-if="field.kind === 'number'"
              :model-value="Number(field.value)"
              type="number"
              class="w-full"
              @update:model-value="(value: string | number) => setValue(field, Number(value))"
              @change="apply"
            />
            <UTextarea
              v-else-if="field.kind === 'json'"
              :model-value="String(field.value)"
              :rows="3"
              class="w-full font-mono text-xs"
              @update:model-value="(value: string) => setValue(field, value)"
              @change="apply"
            />
            <UInput
              v-else
              :model-value="String(field.value)"
              class="w-full"
              :placeholder="field.kind === 'list' ? 'one, two, three' : ''"
              @update:model-value="(value: string | number) => setValue(field, String(value))"
              @change="apply"
            />
          </UFormField>
        </div>
        <UButton icon="i-lucide-x" color="neutral" variant="ghost" size="sm" class="mt-6" :aria-label="`Remove ${field.key}`" @click="removeField(index)" />
      </div>

      <div class="flex items-center gap-2 border-t border-default pt-4">
        <UInput v-model="newKey" placeholder="new field" size="sm" class="w-48" @keydown.enter="addField" />
        <UButton icon="i-lucide-plus" label="Add field" size="sm" color="neutral" variant="outline" :disabled="!newKey.trim()" @click="addField" />
      </div>
      <p class="text-xs text-muted">Lists are comma separated. Changes update the file content immediately; save the document to commit them.</p>
    </template>
  </div>
</template>
