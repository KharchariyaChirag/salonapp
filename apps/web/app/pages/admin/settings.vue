<script setup lang="ts">
import type { BusinessSummaryDto } from '@salonlive/shared';
import { extractErrorMessage } from '~/composables/useApi';

definePageMeta({
  layout: 'admin',
  middleware: ['auth'],
});

const { apiFetch } = useApi();
const auth = useAuthStore();

const loading = ref(true);
const saving = ref(false);
const errorMessage = ref('');
const successMessage = ref('');

const businessName = ref('');
const locationName = ref('');
const locationSlug = ref('');
const publicEnabled = ref(true);

async function loadSettings() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const res = await apiFetch<BusinessSummaryDto>('/business');
    businessName.value = res.business.name;
    locationName.value = res.location.name;
    locationSlug.value = res.location.slug;
    publicEnabled.value = res.location.publicEnabled;
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not load salon settings.');
  } finally {
    loading.value = false;
  }
}

onMounted(() => void loadSettings());

async function saveSettings() {
  saving.value = true;
  errorMessage.value = '';
  successMessage.value = '';
  try {
    await apiFetch('/business', {
      method: 'PATCH',
      body: {
        name: businessName.value.trim(),
        locationName: locationName.value.trim(),
        publicEnabled: publicEnabled.value,
      },
    });
    await auth.fetchMe(true);
    successMessage.value = 'Salon settings updated.';
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not update settings.');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="max-w-xl space-y-5">
    <div>
      <h1 class="text-2xl font-bold">Salon Settings</h1>
      <p class="text-sm text-[#52605A]">Update your salon display name and public live link visibility.</p>
    </div>

    <AppStatusBanner
      v-if="successMessage"
      variant="info"
      title="Saved"
      :message="successMessage"
    />
    <AppStatusBanner
      v-if="errorMessage"
      variant="error"
      title="Action Needed"
      :message="errorMessage"
    />

    <AppStateSkeleton v-if="loading" :lines="4" />

    <form
      v-else
      class="space-y-4 rounded-2xl border border-[#E4E0D6] bg-white p-5"
      @submit.prevent="saveSettings"
    >
      <div>
        <label for="biz-name" class="mb-1 block text-xs font-semibold text-[#52605A]">
          Salon Business Name
        </label>
        <UInput id="biz-name" v-model="businessName" size="lg" required />
      </div>
      <div>
        <label for="loc-name" class="mb-1 block text-xs font-semibold text-[#52605A]">
          Branch / Location Name
        </label>
        <UInput id="loc-name" v-model="locationName" size="lg" required />
      </div>
      <div class="rounded-xl bg-[#F7F6F2] p-3 text-xs text-[#52605A]">
        Public customer URL: <span class="font-semibold text-[#17251F]">/b/{{ locationSlug }}</span>
      </div>
      <label class="flex items-center gap-3 text-sm font-medium text-[#17251F]">
        <input v-model="publicEnabled" type="checkbox" class="h-4 w-4 rounded" />
        <span>Allow customers to view live status at /b/{{ locationSlug }}</span>
      </label>
      <UButton type="submit" color="primary" :loading="saving" class="min-h-11 px-6">
        Save Settings
      </UButton>
    </form>
  </div>
</template>
