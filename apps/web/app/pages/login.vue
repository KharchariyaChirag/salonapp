<script setup lang="ts">
import { extractErrorMessage } from '~/composables/useApi';

definePageMeta({ layout: false });

const route = useRoute();
const auth = useAuthStore();

const identifier = ref('');
const password = ref('');
const submitting = ref(false);
const hydrated = ref(false);
const errorMessage = ref('');

onMounted(async () => {
  hydrated.value = true;
  const existing = await auth.fetchMe();
  if (existing) {
    const nextPath = typeof route.query.next === 'string' ? route.query.next : null;
    if (nextPath && nextPath.startsWith('/')) {
      await navigateTo(nextPath);
    } else {
      await navigateTo(existing.membership.role === 'OWNER_ADMIN' ? '/admin' : '/staff');
    }
  }
});

async function onSubmit() {
  errorMessage.value = '';
  submitting.value = true;
  try {
    const session = await auth.login(identifier.value.trim(), password.value);
    const nextPath = typeof route.query.next === 'string' ? route.query.next : null;
    if (nextPath && nextPath.startsWith('/')) {
      await navigateTo(nextPath);
    } else {
      await navigateTo(session.membership.role === 'OWNER_ADMIN' ? '/admin' : '/staff');
    }
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Unable to sign in. Check your login ID and password.');
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="flex min-h-screen items-center justify-center bg-[#F7F6F2] px-4 py-8 text-[#17251F]">
    <div class="w-full max-w-md space-y-5 rounded-3xl border border-[#E4E0D6] bg-white p-6 shadow-xs">
      <div class="flex items-center gap-3">
        <div class="flex h-11 w-11 items-center justify-center rounded-xl bg-[#203D32] text-white">
          <UIcon name="i-lucide-sparkles" class="h-5 w-5" />
        </div>
        <div>
          <h1 class="text-xl font-bold">Sign in to SalonLive</h1>
          <p class="text-sm text-[#52605A]">For salon owners &amp; staff members</p>
        </div>
      </div>

      <AppStatusBanner
        v-if="errorMessage"
        variant="error"
        title="Sign in failed"
        :message="errorMessage"
      />

      <form class="space-y-4" @submit.prevent="onSubmit">
        <div>
          <label for="login-id" class="mb-1.5 block text-sm font-medium">
            Email or Login ID
          </label>
          <UInput
            id="login-id"
            v-model="identifier"
            autocomplete="username"
            placeholder="e.g. owner@emerald-demo.local"
            size="lg"
            class="w-full"
            required
          />
        </div>
        <div>
          <label for="login-pw" class="mb-1.5 block text-sm font-medium">Password</label>
          <UInput
            id="login-pw"
            v-model="password"
            type="password"
            autocomplete="current-password"
            placeholder="Enter your password"
            size="lg"
            class="w-full"
            required
          />
        </div>
        <UButton
          type="submit"
          color="primary"
          block
          :loading="submitting"
          :disabled="!hydrated || submitting"
          class="min-h-12 text-base font-semibold"
        >
          Sign In
        </UButton>
      </form>

      <div class="border-t border-[#EFECE4] pt-4 text-center text-sm text-[#52605A]">
        <NuxtLink to="/" class="font-medium text-[#203D32] underline-offset-4 hover:underline">
          Back to home
        </NuxtLink>
      </div>
    </div>
  </div>
</template>
