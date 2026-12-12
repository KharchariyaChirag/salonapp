<script setup lang="ts">
import { extractErrorMessage } from '~/composables/useApi';

definePageMeta({ layout: false });

const route = useRoute();
const token = computed(() => String(route.query.token ?? ''));
const newPassword = ref('');
const confirmPassword = ref('');
const submitting = ref(false);
const errorMessage = ref('');
const completedIdentifier = ref('');

async function onSubmit() {
  errorMessage.value = '';
  if (!token.value) {
    errorMessage.value = 'This link is missing its activation token.';
    return;
  }
  if (newPassword.value.length < 8) {
    errorMessage.value = 'Please choose a password with at least 8 characters.';
    return;
  }
  if (newPassword.value !== confirmPassword.value) {
    errorMessage.value = 'Passwords do not match.';
    return;
  }

  submitting.value = true;
  try {
    const res = await $fetch<{ accepted: boolean; identifier: string }>(
      '/api/v1/auth/invitations/accept',
      {
        method: 'POST',
        body: { token: token.value, newPassword: newPassword.value },
      },
    );
    completedIdentifier.value = res.identifier;
  } catch (err) {
    errorMessage.value = extractErrorMessage(
      err,
      'This link is invalid or expired. Ask your salon admin for a new link.',
    );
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
          <UIcon name="i-lucide-key-round" class="h-5 w-5" />
        </div>
        <div>
          <h1 class="text-xl font-bold">Set Your Password</h1>
          <p class="text-sm text-[#52605A]">Activate your SalonLive account</p>
        </div>
      </div>

      <AppStatusBanner
        v-if="completedIdentifier"
        variant="info"
        title="Password Saved!"
        :message="`You can now sign in using ${completedIdentifier}.`"
      />

      <UButton
        v-if="completedIdentifier"
        to="/login"
        color="primary"
        block
        class="min-h-12 text-base font-semibold"
      >
        Go to Sign In
      </UButton>

      <template v-else>
        <AppStatusBanner
          v-if="errorMessage"
          variant="error"
          title="Could not set password"
          :message="errorMessage"
        />

        <form class="space-y-4" @submit.prevent="onSubmit">
          <div>
            <label for="new-pw" class="mb-1.5 block text-sm font-medium">New Password</label>
            <UInput
              id="new-pw"
              v-model="newPassword"
              type="password"
              autocomplete="new-password"
              placeholder="Minimum 8 characters"
              size="lg"
              class="w-full"
              required
            />
          </div>
          <div>
            <label for="confirm-pw" class="mb-1.5 block text-sm font-medium">
              Confirm Password
            </label>
            <UInput
              id="confirm-pw"
              v-model="confirmPassword"
              type="password"
              autocomplete="new-password"
              placeholder="Re-enter your password"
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
            class="min-h-12 text-base font-semibold"
          >
            Save Password &amp; Activate
          </UButton>
        </form>
      </template>
    </div>
  </div>
</template>
