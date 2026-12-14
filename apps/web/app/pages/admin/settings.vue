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
const pinningGps = ref(false);
const errorMessage = ref('');
const successMessage = ref('');

const businessName = ref('');
const locationName = ref('');
const locationSlug = ref('');
const publicEnabled = ref(true);

const city = ref('');
const areaName = ref('');
const pincode = ref('');
const addressLine = ref('');
const latitude = ref<number | null>(null);
const longitude = ref<number | null>(null);

async function loadSettings() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const res = await apiFetch<BusinessSummaryDto>('/business');
    businessName.value = res.business.name;
    locationName.value = res.location.name;
    locationSlug.value = res.location.slug;
    publicEnabled.value = res.location.publicEnabled;
    city.value = res.location.city ?? '';
    areaName.value = res.location.areaName ?? '';
    pincode.value = res.location.pincode ?? '';
    addressLine.value = res.location.addressLine ?? '';
    latitude.value = res.location.latitude ?? null;
    longitude.value = res.location.longitude ?? null;
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not load salon settings.');
  } finally {
    loading.value = false;
  }
}

onMounted(() => void loadSettings());

function pinCurrentLocation() {
  if (!import.meta.client || !('geolocation' in navigator)) {
    errorMessage.value = 'Location pin is not available on this browser.';
    return;
  }
  errorMessage.value = '';
  pinningGps.value = true;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      latitude.value = Number(pos.coords.latitude.toFixed(6));
      longitude.value = Number(pos.coords.longitude.toFixed(6));
      pinningGps.value = false;
    },
    () => {
      errorMessage.value = 'Could not read GPS location. Please allow location permission or enter area/pincode manually.';
      pinningGps.value = false;
    },
    { enableHighAccuracy: false, timeout: 8000 },
  );
}

function clearGpsPin() {
  latitude.value = null;
  longitude.value = null;
}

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
        city: city.value.trim() || null,
        areaName: areaName.value.trim() || null,
        pincode: pincode.value.trim() || null,
        addressLine: addressLine.value.trim() || null,
        latitude: latitude.value,
        longitude: longitude.value,
      },
    });
    await auth.fetchMe(true);
    successMessage.value = 'Salon settings and shop area saved.';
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
      <p class="text-sm text-[#52605A]">
        Update your salon name, local area details for shop pickup, and live link visibility.
      </p>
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

    <AppStateSkeleton v-if="loading" :lines="5" />

    <form
      v-else
      class="space-y-5 rounded-2xl border border-[#E4E0D6] bg-white p-5"
      @submit.prevent="saveSettings"
    >
      <div class="space-y-4">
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
      </div>

      <div class="space-y-3 border-t border-[#EFECE4] pt-4">
        <div>
          <h2 class="text-sm font-bold text-[#17251F]">Shop Area &amp; Pickup Address</h2>
          <p class="text-xs text-[#52605A]">
            Helps nearby customers find your salon and pick up reserved products.
          </p>
        </div>

        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label for="loc-city" class="mb-1 block text-xs font-semibold text-[#52605A]">
              City
            </label>
            <UInput id="loc-city" v-model="city" placeholder="e.g. Ahmedabad" size="lg" />
          </div>
          <div>
            <label for="loc-area" class="mb-1 block text-xs font-semibold text-[#52605A]">
              Area / Locality
            </label>
            <UInput id="loc-area" v-model="areaName" placeholder="e.g. Navrangpura" size="lg" />
          </div>
        </div>

        <div class="grid gap-3 sm:grid-cols-3">
          <div>
            <label for="loc-pin" class="mb-1 block text-xs font-semibold text-[#52605A]">
              Pincode
            </label>
            <UInput id="loc-pin" v-model="pincode" placeholder="380009" size="lg" />
          </div>
          <div class="sm:col-span-2">
            <label for="loc-address" class="mb-1 block text-xs font-semibold text-[#52605A]">
              Shop Address &amp; Landmark
            </label>
            <UInput
              id="loc-address"
              v-model="addressLine"
              placeholder="Shop 4, Ground Floor, Near Circle"
              size="lg"
            />
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F7F6F2] p-3">
          <div class="text-xs text-[#52605A]">
            <p class="font-semibold text-[#17251F]">Optional GPS Pin for Nearby Search</p>
            <p v-if="latitude !== null && longitude !== null" class="tabular-nums">
              Pinned: {{ latitude.toFixed(5) }}, {{ longitude.toFixed(5) }}
            </p>
            <p v-else>Not pinned yet</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <UButton
              type="button"
              color="neutral"
              variant="outline"
              size="sm"
              class="min-h-11"
              icon="i-lucide-map-pin"
              :loading="pinningGps"
              @click="pinCurrentLocation"
            >
              Pin My Shop
            </UButton>
            <UButton
              v-if="latitude !== null && longitude !== null"
              type="button"
              color="neutral"
              variant="ghost"
              size="sm"
              class="min-h-11"
              @click="clearGpsPin"
            >
              Clear
            </UButton>
          </div>
        </div>
      </div>

      <div class="space-y-3 border-t border-[#EFECE4] pt-4">
        <div class="rounded-xl bg-[#F7F6F2] p-3 text-xs text-[#52605A]">
          Public customer URL:
          <span class="font-semibold text-[#17251F]">/b/{{ locationSlug }}</span>
        </div>
        <label class="flex min-h-11 items-center gap-3 text-sm font-medium text-[#17251F]">
          <input v-model="publicEnabled" type="checkbox" class="h-4 w-4 rounded" />
          <span>Allow customers to view live status &amp; products at /b/{{ locationSlug }}</span>
        </label>
      </div>

      <UButton type="submit" color="primary" :loading="saving" class="min-h-11 px-6">
        Save Settings
      </UButton>
    </form>
  </div>
</template>
