<script setup lang="ts">
import { ref } from 'vue'
import type { AuthFormField, FormSubmitEvent } from '@nuxt/ui'
import {
  clearNuxtData,
  definePageMeta,
  navigateTo,
  useHead,
  useRuntimeConfig,
  useSeoMeta,
} from '#imports'
import {
  contentDashboardErrorMessage,
  useContentDashboardApi,
} from '../../composables/useContentDashboardApi'

defineOptions({ name: 'ContentDashboardLoginPage' })
// The dashboard owns its whole surface: never inherit the host app's layout.
definePageMeta({ layout: false })

const { adminPath } = useRuntimeConfig().public.contentDashboard
const api = useContentDashboardApi()

const pending = ref(false)
const error = ref('')

const fields: AuthFormField[] = [
  {
    name: 'password',
    type: 'password',
    label: 'Password',
    placeholder: 'Enter your password',
    autocomplete: 'current-password',
    required: true,
  },
]

useSeoMeta({ title: 'Sign in · Content dashboard' })
useHead({
  htmlAttrs: { class: 'nuxt-content-dashboard-page' },
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
})

async function onSubmit({ data }: FormSubmitEvent<{ password: string }>) {
  error.value = ''
  pending.value = true
  try {
    await api.login(data.password)
    // The dashboard may have cached an unauthenticated session earlier.
    clearNuxtData('content-dashboard-session')
    await navigateTo(adminPath)
  } catch (cause) {
    error.value = contentDashboardErrorMessage(cause)
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <AdminShell>
    <main id="content-dashboard-main" class="flex min-h-dvh flex-col items-center justify-center gap-6 bg-elevated/40 p-6">
      <NuxtLink to="/" class="flex items-center gap-2.5 text-highlighted no-underline">
        <span class="grid size-8 place-items-center rounded-md bg-inverted text-inverted">
          <UIcon name="i-lucide-pen-line" class="size-4.5" aria-hidden="true" />
        </span>
        <span class="text-sm font-semibold tracking-tight">Content dashboard</span>
      </NuxtLink>

      <UPageCard class="w-full max-w-sm">
        <UAuthForm
          :fields="fields"
          title="Sign in"
          description="One shared password protects this dashboard."
          icon="i-lucide-lock-keyhole"
          :as="{ title: 'h1' }"
          :submit="{ label: 'Enter dashboard', block: true, color: 'neutral' }"
          :loading="pending"
          @submit="onSubmit"
        >
          <template #validation>
            <UAlert v-if="error" color="error" variant="soft" icon="i-lucide-triangle-alert" role="alert" :title="error" />
          </template>
          <template #footer>
            Set the password with
            <span class="rounded bg-elevated px-1 py-0.5 font-mono">NUXT_CONTENT_DASHBOARD_PASSWORD</span>
            in your environment.
          </template>
        </UAuthForm>
      </UPageCard>
    </main>
  </AdminShell>
</template>
