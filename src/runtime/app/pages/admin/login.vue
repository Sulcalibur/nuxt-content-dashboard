<script setup lang="ts">
import { ref } from 'vue'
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
definePageMeta({ layout: 'admin' })

const { adminPath } = useRuntimeConfig().public.contentDashboard
const api = useContentDashboardApi()

const password = ref('')
const error = ref('')
const pending = ref(false)

useSeoMeta({ title: 'Sign in · Content dashboard' })
useHead({ meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

async function submit() {
  error.value = ''
  pending.value = true
  try {
    await api.login(password.value)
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
  <main id="content-dashboard-main" class="flex min-h-dvh items-center justify-center bg-default p-4 text-default">
    <UCard class="w-full max-w-sm">
      <form class="space-y-4" @submit.prevent="submit">
        <div class="space-y-1">
          <h1 class="text-xl font-semibold">Content dashboard</h1>
          <p class="text-sm text-muted">
            Sign in to edit the site's content files.
          </p>
        </div>

        <UAlert
          v-if="error"
          color="error"
          variant="soft"
          role="alert"
          :title="error"
        />

        <div class="space-y-1">
          <label for="dashboard-password" class="text-sm font-medium">
            Password
          </label>
          <UInput
            id="dashboard-password"
            v-model="password"
            type="password"
            autocomplete="current-password"
            required
          />
        </div>

        <UButton type="submit" label="Sign in" block :loading="pending" />
      </form>
    </UCard>
  </main>
</template>
