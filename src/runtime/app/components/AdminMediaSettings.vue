<script setup lang="ts">
import { onMounted, ref } from 'vue'
import {
  contentDashboardErrorMessage,
  useContentDashboardApi,
  type ContentMediaSettings,
  type ContentMediaTestResult,
} from '../composables/useContentDashboardApi'

/**
 * Media storage settings panel embedded inside Site settings: lets the user
 * pick the default upload destination (Server, Cloudflare R2, or Amazon S3)
 * and configure R2/S3 credentials. Writes to the app's gitignored `.env` and
 * applies immediately without restarting the server.
 */
const emit = defineEmits<{
  saved: [settings: ContentMediaSettings]
}>()

const api = useContentDashboardApi()
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const savedMessage = ref('')

const settings = ref<ContentMediaSettings | null>(null)
const defaultDestination = ref('uploads')
const testing = ref<'r2' | 's3' | null>(null)
const testResults = ref<Partial<Record<'r2' | 's3', ContentMediaTestResult>>>({})

async function testConnection(id: 'r2' | 's3') {
  testing.value = id
  try {
    testResults.value = {
      ...testResults.value,
      [id]: await api.testMediaDestination(id),
    }
  } catch (cause) {
    testResults.value = {
      ...testResults.value,
      [id]: {
        ok: false,
        read: false,
        write: false,
        message: contentDashboardErrorMessage(cause),
      },
    }
  } finally {
    testing.value = null
  }
}

const r2 = ref({
  bucket: '',
  endpoint: '',
  publicUrl: '',
  prefix: '',
  accessKeyId: '',
  secretAccessKey: '',
})

const s3 = ref({
  bucket: '',
  region: 'us-east-1',
  endpoint: '',
  publicUrl: '',
  prefix: '',
  accessKeyId: '',
  secretAccessKey: '',
})

function hydrate(data: ContentMediaSettings) {
  settings.value = data
  defaultDestination.value = data.defaultDestination
  r2.value = {
    bucket: data.r2.bucket,
    endpoint: data.r2.endpoint,
    publicUrl: data.r2.publicUrl,
    prefix: data.r2.prefix,
    accessKeyId: data.r2.accessKeyId,
    secretAccessKey: '',
  }
  s3.value = {
    bucket: data.s3.bucket,
    region: data.s3.region || 'us-east-1',
    endpoint: data.s3.endpoint,
    publicUrl: data.s3.publicUrl,
    prefix: data.s3.prefix,
    accessKeyId: data.s3.accessKeyId,
    secretAccessKey: '',
  }
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    hydrate(await api.getMediaSettings())
  } catch (cause) {
    error.value = contentDashboardErrorMessage(cause)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void load()
})

function destinationIcon(id: string, driver: 'local' | 's3'): string {
  if (driver === 'local') return 'i-lucide-hard-drive'
  if (id === 'r2') return 'i-lucide-cloud'
  return 'i-lucide-database'
}

function destinationSubtitle(id: string, driver: 'local' | 's3'): string {
  if (driver === 'local') return 'Stored in public/uploads · committed to Git'
  if (id === 'r2') return 'Zero-egress object storage on Cloudflare'
  return 'Amazon S3 or S3-compatible bucket'
}

async function save() {
  saving.value = true
  error.value = ''
  savedMessage.value = ''
  try {
    const updated = await api.saveMediaSettings({
      defaultDestination: defaultDestination.value,
      r2: {
        bucket: r2.value.bucket,
        endpoint: r2.value.endpoint,
        publicUrl: r2.value.publicUrl,
        prefix: r2.value.prefix,
        accessKeyId: r2.value.accessKeyId,
        ...(r2.value.secretAccessKey ? { secretAccessKey: r2.value.secretAccessKey } : {}),
      },
      s3: {
        bucket: s3.value.bucket,
        region: s3.value.region,
        endpoint: s3.value.endpoint,
        publicUrl: s3.value.publicUrl,
        prefix: s3.value.prefix,
        accessKeyId: s3.value.accessKeyId,
        ...(s3.value.secretAccessKey ? { secretAccessKey: s3.value.secretAccessKey } : {}),
      },
    })
    hydrate(updated)
    savedMessage.value = 'Saved to .env and applied immediately.'
    emit('saved', updated)
  } catch (cause) {
    error.value = contentDashboardErrorMessage(cause)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <UAlert v-if="error" color="error" variant="soft" icon="i-lucide-triangle-alert" :title="error" />
    <UAlert v-if="savedMessage" color="success" variant="soft" icon="i-lucide-check-circle-2" :title="savedMessage" />

    <p v-if="loading" class="flex items-center gap-2 py-4 text-sm text-muted">
      <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" aria-hidden="true" />
      Loading media storage settings…
    </p>

    <form v-else-if="settings" class="space-y-6" @submit.prevent="save">
      <!-- Default storage destination -->
      <section class="space-y-3">
        <div>
          <h3 class="font-mono text-[10px] tracking-wider text-dimmed uppercase">
            Default storage
          </h3>
          <p class="mt-0.5 text-xs text-muted">
            New uploads and pasted images go here by default. You can still switch storage per upload in the Media Library.
          </p>
        </div>

        <div class="grid gap-2.5 sm:grid-cols-3">
          <button
            v-for="dest in settings.destinations"
            :key="dest.id"
            type="button"
            class="flex flex-col gap-2 rounded-lg border p-3 text-left transition-colors"
            :class="defaultDestination === dest.id
              ? 'border-primary bg-primary/5 text-highlighted'
              : 'border-default bg-default text-default hover:bg-elevated/60'"
            :aria-pressed="defaultDestination === dest.id"
            @click="defaultDestination = dest.id"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-2 text-sm font-medium text-highlighted">
                <UIcon :name="destinationIcon(dest.id, dest.driver)" class="size-4 shrink-0" aria-hidden="true" />
                {{ dest.label }}
              </span>
              <UBadge
                :color="dest.configured ? 'success' : 'neutral'"
                variant="subtle"
                size="xs"
              >
                {{ dest.configured ? 'Ready' : 'Setup' }}
              </UBadge>
            </div>
            <p class="text-[11px] text-muted">
              {{ destinationSubtitle(dest.id, dest.driver) }}
            </p>
          </button>
        </div>
      </section>

      <!-- Cloudflare R2 -->
      <section class="space-y-3 rounded-lg border border-default p-4">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-cloud" class="size-4 text-muted" aria-hidden="true" />
            <h3 class="text-sm font-medium text-highlighted">Cloudflare R2</h3>
          </div>
          <div class="flex items-center gap-2">
            <UButton
              icon="i-lucide-plug-zap"
              label="Test connection"
              size="xs"
              color="neutral"
              variant="outline"
              :loading="testing === 'r2'"
              :disabled="!settings.r2.configured"
              @click="testConnection('r2')"
            />
            <UBadge :color="settings.r2.configured ? 'success' : 'neutral'" variant="subtle" size="sm">
              {{ settings.r2.configured ? 'Configured' : 'Not configured' }}
            </UBadge>
          </div>
        </div>
        <UAlert
          v-if="testResults.r2"
          :color="testResults.r2.ok ? 'success' : testResults.r2.read ? 'warning' : 'error'"
          variant="soft"
          :icon="testResults.r2.ok ? 'i-lucide-check-circle-2' : 'i-lucide-triangle-alert'"
          :title="testResults.r2.message"
        />

        <div class="grid gap-3.5 sm:grid-cols-2">
          <UFormField label="Bucket name">
            <UInput v-model="r2.bucket" placeholder="my-media-bucket" class="w-full" autocomplete="off" />
          </UFormField>
          <UFormField label="Key prefix" hint="Optional">
            <UInput v-model="r2.prefix" placeholder="uploads" class="w-full" autocomplete="off" />
          </UFormField>
          <UFormField label="S3 API endpoint" class="sm:col-span-2">
            <UInput v-model="r2.endpoint" placeholder="https://<account-id>.r2.cloudflarestorage.com" class="w-full" autocomplete="off" />
          </UFormField>
          <UFormField label="Public URL" help="Your R2 custom domain or r2.dev URL." class="sm:col-span-2">
            <UInput v-model="r2.publicUrl" placeholder="https://media.example.com" class="w-full" autocomplete="off" />
          </UFormField>
          <UFormField label="Access Key ID">
            <UInput v-model="r2.accessKeyId" placeholder="R2 Access Key ID" class="w-full font-mono text-xs" autocomplete="off" />
          </UFormField>
          <UFormField label="Secret Access Key">
            <UInput
              v-model="r2.secretAccessKey"
              type="password"
              :placeholder="settings.r2.hasSecretAccessKey ? 'Saved in .env — leave blank to keep' : 'R2 Secret Access Key'"
              class="w-full font-mono text-xs"
              autocomplete="new-password"
            />
          </UFormField>
        </div>
      </section>

      <!-- Amazon S3 -->
      <section class="space-y-3 rounded-lg border border-default p-4">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-database" class="size-4 text-muted" aria-hidden="true" />
            <h3 class="text-sm font-medium text-highlighted">Amazon S3</h3>
          </div>
          <div class="flex items-center gap-2">
            <UButton
              icon="i-lucide-plug-zap"
              label="Test connection"
              size="xs"
              color="neutral"
              variant="outline"
              :loading="testing === 's3'"
              :disabled="!settings.s3.configured"
              @click="testConnection('s3')"
            />
            <UBadge :color="settings.s3.configured ? 'success' : 'neutral'" variant="subtle" size="sm">
              {{ settings.s3.configured ? 'Configured' : 'Not configured' }}
            </UBadge>
          </div>
        </div>
        <UAlert
          v-if="testResults.s3"
          :color="testResults.s3.ok ? 'success' : testResults.s3.read ? 'warning' : 'error'"
          variant="soft"
          :icon="testResults.s3.ok ? 'i-lucide-check-circle-2' : 'i-lucide-triangle-alert'"
          :title="testResults.s3.message"
        />

        <div class="grid gap-3.5 sm:grid-cols-2">
          <UFormField label="Bucket name">
            <UInput v-model="s3.bucket" placeholder="my-s3-bucket" class="w-full" autocomplete="off" />
          </UFormField>
          <UFormField label="Region">
            <UInput v-model="s3.region" placeholder="us-east-1" class="w-full" autocomplete="off" />
          </UFormField>
          <UFormField label="Public URL" help="Bucket URL or CloudFront CDN base URL." class="sm:col-span-2">
            <UInput v-model="s3.publicUrl" placeholder="https://my-s3-bucket.s3.us-east-1.amazonaws.com" class="w-full" autocomplete="off" />
          </UFormField>
          <UFormField label="Custom endpoint" hint="Optional (for MinIO, Spaces…)">
            <UInput v-model="s3.endpoint" placeholder="Leave blank for AWS S3" class="w-full" autocomplete="off" />
          </UFormField>
          <UFormField label="Key prefix" hint="Optional">
            <UInput v-model="s3.prefix" placeholder="uploads" class="w-full" autocomplete="off" />
          </UFormField>
          <UFormField label="Access Key ID">
            <UInput v-model="s3.accessKeyId" placeholder="AWS Access Key ID" class="w-full font-mono text-xs" autocomplete="off" />
          </UFormField>
          <UFormField label="Secret Access Key">
            <UInput
              v-model="s3.secretAccessKey"
              type="password"
              :placeholder="settings.s3.hasSecretAccessKey ? 'Saved in .env — leave blank to keep' : 'AWS Secret Access Key'"
              class="w-full font-mono text-xs"
              autocomplete="new-password"
            />
          </UFormField>
        </div>
      </section>

      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-default pt-4">
        <p class="text-xs text-muted">
          Credentials are written to your gitignored <span class="rounded bg-elevated px-1 py-0.5 font-mono">.env</span> file, never to Markdown or JSON content.
        </p>
        <UButton type="submit" icon="i-lucide-save" label="Save storage settings" size="sm" :loading="saving" />
      </div>
    </form>
  </div>
</template>
