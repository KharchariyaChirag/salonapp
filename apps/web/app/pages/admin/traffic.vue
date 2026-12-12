<script setup lang="ts">
import type { AdminTrafficViewDto, CrowdLevel, ResourceStatus } from '@salonlive/shared';
import { extractErrorMessage } from '~/composables/useApi';

definePageMeta({
  layout: 'admin',
  middleware: ['auth'],
});

const auth = useAuthStore();
const { apiFetch } = useApi();

const locationId = computed(() => auth.session?.membership.locationId ?? '');
const locationSlug = computed(() => auth.session?.membership.locationSlug ?? '');

const loading = ref(true);
const saving = ref(false);
const errorMessage = ref('');
const successMessage = ref('');
const view = ref<AdminTrafficViewDto | null>(null);

// Editable state
const isOpen = ref(false);
const crowdLevel = ref<CrowdLevel>('QUIET');
const waitingCount = ref<number>(0);
const waitMin = ref<number | null>(null);
const waitMax = ref<number | null>(null);
const showCloseConfirm = ref(false);

// Resource add form
const showAddResource = ref(false);
const newResourceLabel = ref('');
const newResourceType = ref('staff');
const addingResource = ref(false);
const copied = ref(false);

const crowdOptions: { level: CrowdLevel; label: string; hint: string; icon: string }[] = [
  { level: 'QUIET', label: 'Quiet', hint: 'Walk right in', icon: 'i-lucide-sparkles' },
  { level: 'MODERATE', label: 'Moderate', hint: 'Short wait', icon: 'i-lucide-clock' },
  { level: 'BUSY', label: 'Busy', hint: 'Almost full', icon: 'i-lucide-users' },
  { level: 'FULL', label: 'Full', hint: 'Waitlist', icon: 'i-lucide-alert-circle' },
];

const waitPresets = [
  { label: 'No wait', min: 0, max: 5 },
  { label: '5–10 min', min: 5, max: 10 },
  { label: '15–20 min', min: 15, max: 20 },
  { label: '30+ min', min: 30, max: 45 },
];

const resourceStatuses: { value: ResourceStatus; label: string }[] = [
  { value: 'AVAILABLE', label: 'Free' },
  { value: 'BUSY', label: 'Busy' },
  { value: 'ON_BREAK', label: 'Break' },
  { value: 'OFF_DUTY', label: 'Off' },
];

function syncFromView(data: AdminTrafficViewDto) {
  view.value = data;
  isOpen.value = data.state.isOpen;
  crowdLevel.value = data.state.crowdLevel === 'CLOSED' ? 'QUIET' : data.state.crowdLevel;
  waitingCount.value = data.state.waitingCount ?? 0;
  waitMin.value = data.state.waitMin;
  waitMax.value = data.state.waitMax;
}

async function loadTraffic() {
  if (!locationId.value) return;
  loading.value = true;
  errorMessage.value = '';
  try {
    const data = await apiFetch<AdminTrafficViewDto>(`/locations/${locationId.value}/traffic`);
    syncFromView(data);
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not load live traffic controls.');
  } finally {
    loading.value = false;
  }
}

onMounted(() => void loadTraffic());

const isStale = computed(() => {
  if (!view.value) return false;
  const updatedMs = new Date(view.value.state.updatedAtUtc).getTime();
  const staleMs = view.value.settings.staleAfterMinutes * 60_000;
  return Date.now() - updatedMs > staleMs;
});

async function saveTrafficUpdate(overrides?: Partial<{ isOpen: boolean; crowdLevel: CrowdLevel }>) {
  if (!view.value || !locationId.value || saving.value) return;
  saving.value = true;
  errorMessage.value = '';
  successMessage.value = '';

  const targetOpen = overrides?.isOpen ?? isOpen.value;
  const targetCrowd = targetOpen
    ? (overrides?.crowdLevel ?? (crowdLevel.value === 'CLOSED' ? 'QUIET' : crowdLevel.value))
    : 'CLOSED';

  try {
    const updated = await apiFetch<AdminTrafficViewDto>(`/locations/${locationId.value}/traffic`, {
      method: 'PATCH',
      body: {
        version: view.value.state.version,
        isOpen: targetOpen,
        crowdLevel: targetCrowd,
        waitingCount: targetOpen ? waitingCount.value : null,
        waitMin: targetOpen ? waitMin.value : null,
        waitMax: targetOpen ? waitMax.value : null,
      },
    });
    syncFromView(updated);
    showCloseConfirm.value = false;
    successMessage.value = targetOpen
      ? 'Live status updated and pushed to customers.'
      : 'Location marked CLOSED publicly.';
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not update live status.');
    // Reload latest server version on conflict (409)
    await loadTraffic();
  } finally {
    saving.value = false;
  }
}

function handleToggleOpen() {
  if (isOpen.value) {
    showCloseConfirm.value = true;
  } else {
    void saveTrafficUpdate({ isOpen: true, crowdLevel: crowdLevel.value });
  }
}

async function setResourceStatus(resourceId: string, status: ResourceStatus) {
  if (!locationId.value) return;
  errorMessage.value = '';
  try {
    const updated = await apiFetch<AdminTrafficViewDto>(
      `/locations/${locationId.value}/resources/${resourceId}`,
      {
        method: 'PATCH',
        body: { status },
      },
    );
    syncFromView(updated);
    successMessage.value = 'Availability updated.';
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not update resource availability.');
  }
}

async function createResource() {
  if (!locationId.value || !newResourceLabel.value.trim()) return;
  addingResource.value = true;
  errorMessage.value = '';
  try {
    const updated = await apiFetch<AdminTrafficViewDto>(`/locations/${locationId.value}/resources`, {
      method: 'POST',
      body: {
        internalLabel: newResourceLabel.value.trim(),
        resourceType: newResourceType.value.trim() || 'staff',
        status: 'AVAILABLE',
      },
    });
    syncFromView(updated);
    newResourceLabel.value = '';
    showAddResource.value = false;
    successMessage.value = 'Added live status resource.';
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not add resource.');
  } finally {
    addingResource.value = false;
  }
}

async function copyPublicLink() {
  const url = `${window.location.origin}/b/${locationSlug.value}`;
  await navigator.clipboard?.writeText(url);
  copied.value = true;
  setTimeout(() => {
    copied.value = false;
  }, 2500);
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Live Walk-In Traffic</h1>
        <p class="text-sm text-[#52605A]">
          Update your salon crowd &amp; chair availability in one tap. Changes push live to
          customers.
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton
          color="neutral"
          variant="outline"
          class="min-h-11"
          icon="i-lucide-copy"
          @click="copyPublicLink"
        >
          {{ copied ? 'Link Copied!' : 'Copy Public Link' }}
        </UButton>
        <UButton
          v-if="locationSlug"
          :to="`/b/${locationSlug}`"
          target="_blank"
          color="primary"
          variant="soft"
          class="min-h-11"
          icon="i-lucide-external-link"
        >
          Open Live Page
        </UButton>
      </div>
    </div>

    <AppStatusBanner v-if="successMessage" variant="info" title="Live" :message="successMessage" />
    <AppStatusBanner
      v-if="errorMessage"
      variant="error"
      title="Notice"
      :message="errorMessage"
      retry-label="Refresh"
      @retry="loadTraffic"
    />

    <AppStateSkeleton v-if="loading && !view" :lines="4" />

    <template v-else-if="view">
      <AppStatusBanner
        v-if="isStale && view.state.isOpen"
        variant="warning"
        title="Status needs a quick check"
        :message="`Last updated over ${view.settings.staleAfterMinutes} mins ago. Confirm or update so customers trust the live badge.`"
        retry-label="Confirm Still Accurate"
        @retry="saveTrafficUpdate()"
      />

      <div class="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <!-- Left: Controls -->
        <div class="space-y-5 lg:col-span-7">
          <!-- Open / Closed Toggle -->
          <section class="rounded-2xl border border-[#E4E0D6] bg-white p-4 sm:p-5">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p class="text-xs font-semibold uppercase tracking-wider text-[#52605A]">
                  Store Status
                </p>
                <p class="mt-0.5 text-lg font-bold">
                  {{ view.state.isOpen ? 'Open for Walk-Ins' : 'Currently Closed' }}
                </p>
              </div>
              <UButton
                :color="view.state.isOpen ? 'primary' : 'neutral'"
                :loading="saving"
                class="min-h-12 px-5 text-base font-semibold"
                @click="handleToggleOpen"
              >
                {{ view.state.isOpen ? 'OPEN — Tap to Close' : 'CLOSED — Tap to Open' }}
              </UButton>
            </div>

            <div
              v-if="showCloseConfirm"
              class="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5"
            >
              <p class="text-sm font-semibold text-amber-950">
                Mark salon as CLOSED on the public page?
              </p>
              <p class="mt-0.5 text-xs text-amber-900">
                This hides free/busy counts and waiting estimates until you reopen.
              </p>
              <div class="mt-3 flex gap-2">
                <UButton
                  color="neutral"
                  variant="outline"
                  size="sm"
                  class="min-h-10"
                  @click="showCloseConfirm = false"
                >
                  Cancel
                </UButton>
                <UButton
                  color="error"
                  size="sm"
                  class="min-h-10"
                  :loading="saving"
                  @click="saveTrafficUpdate({ isOpen: false })"
                >
                  Yes, Mark Closed
                </UButton>
              </div>
            </div>
          </section>

          <!-- Crowd Level Selector -->
          <section
            v-if="view.state.isOpen"
            class="rounded-2xl border border-[#E4E0D6] bg-white p-4 sm:p-5"
          >
            <h2 class="mb-3 text-base font-bold">Crowd Level</h2>
            <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <button
                v-for="opt in crowdOptions"
                :key="opt.level"
                type="button"
                class="touch-target flex flex-col items-start rounded-xl border p-3 text-left transition"
                :class="
                  crowdLevel === opt.level
                    ? 'border-[#203D32] bg-[#EFECE4] ring-2 ring-[#203D32]/20'
                    : 'border-[#E4E0D6] bg-white hover:bg-[#F7F6F2]'
                "
                @click="crowdLevel = opt.level"
              >
                <UIcon :name="opt.icon" class="mb-1.5 h-5 w-5 text-[#203D32]" />
                <p class="text-sm font-bold text-[#17251F]">{{ opt.label }}</p>
                <p class="text-xs text-[#52605A]">{{ opt.hint }}</p>
              </button>
            </div>

            <!-- Waiting Count & Wait Estimate -->
            <div class="mt-5 grid grid-cols-1 gap-4 border-t border-[#EFECE4] pt-4 sm:grid-cols-2">
              <div>
                <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-[#52605A]">
                  People Waiting
                </p>
                <div class="flex items-center gap-2">
                  <UButton
                    color="neutral"
                    variant="outline"
                    class="min-h-11 min-w-11 justify-center"
                    @click="waitingCount = Math.max(0, waitingCount - 1)"
                  >
                    -
                  </UButton>
                  <span class="w-10 text-center text-xl font-bold tabular-nums">
                    {{ waitingCount }}
                  </span>
                  <UButton
                    color="neutral"
                    variant="outline"
                    class="min-h-11 min-w-11 justify-center"
                    @click="waitingCount = Math.min(200, waitingCount + 1)"
                  >
                    +
                  </UButton>
                </div>
              </div>

              <div>
                <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-[#52605A]">
                  Estimated Wait
                </p>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="preset in waitPresets"
                    :key="preset.label"
                    type="button"
                    class="min-h-10 rounded-xl border px-3 text-xs font-semibold transition"
                    :class="
                      waitMin === preset.min && waitMax === preset.max
                        ? 'border-[#203D32] bg-[#203D32] text-white'
                        : 'border-[#E4E0D6] bg-white text-[#17251F]'
                    "
                    @click="
                      waitMin = preset.min;
                      waitMax = preset.max;
                    "
                  >
                    {{ preset.label }}
                  </button>
                </div>
              </div>
            </div>

            <UButton
              color="primary"
              block
              :loading="saving"
              class="mt-5 min-h-12 text-base font-semibold"
              @click="saveTrafficUpdate()"
            >
              Save &amp; Publish Live Status
            </UButton>
          </section>

          <!-- Generic Resource / Staff Availability -->
          <section class="rounded-2xl border border-[#E4E0D6] bg-white p-4 sm:p-5">
            <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="text-base font-bold">
                  {{ view.settings.resourcePlural }} Availability
                </h2>
                <p class="text-xs text-[#52605A]">
                  Public page shows anonymous counts only (labels stay private).
                  <span v-if="view.staffUtilization !== null" class="tabular-nums">
                    • Staff utilization: {{ Math.round(view.staffUtilization * 100) }}%
                  </span>
                </p>
              </div>
              <UButton
                color="neutral"
                variant="outline"
                size="sm"
                class="min-h-10"
                icon="i-lucide-plus"
                @click="showAddResource = !showAddResource"
              >
                Add {{ view.settings.resourceSingular }}
              </UButton>
            </div>

            <form
              v-if="showAddResource"
              class="mb-4 grid grid-cols-1 gap-2 rounded-xl bg-[#F7F6F2] p-3 sm:grid-cols-3"
              @submit.prevent="createResource"
            >
              <UInput
                v-model="newResourceLabel"
                placeholder="e.g. Chair 3 or Wash Bay 1"
                size="md"
                required
              />
              <UInput v-model="newResourceType" placeholder="Type (staff / bay)" size="md" />
              <UButton type="submit" color="primary" :loading="addingResource" class="min-h-10">
                Add
              </UButton>
            </form>

            <AppEmptyState
              v-if="view.resources.length === 0"
              icon="i-lucide-armchair"
              :title="`No ${view.settings.resourcePlural.toLowerCase()} added yet`"
              description="Add chairs, stylists, or service bays to display anonymous availability."
              :action-label="`Add ${view.settings.resourceSingular}`"
              @action="showAddResource = true"
            />

            <div v-else class="divide-y divide-[#EFECE4]">
              <div
                v-for="res in view.resources"
                :key="res.id"
                class="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                <div>
                  <p class="text-sm font-semibold text-[#17251F]">{{ res.internalLabel }}</p>
                  <p class="text-[11px] uppercase tracking-wide text-[#52605A]">
                    {{ res.resourceType }}
                  </p>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="st in resourceStatuses"
                    :key="st.value"
                    type="button"
                    class="min-h-10 rounded-xl border px-3 text-xs font-semibold transition"
                    :class="
                      res.status === st.value
                        ? 'border-[#203D32] bg-[#203D32] text-white'
                        : 'border-[#E4E0D6] bg-white text-[#52605A] hover:bg-[#EFECE4]'
                    "
                    @click="setResourceStatus(res.id, st.value)"
                  >
                    {{ st.label }}
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>

        <!-- Right: Live Customer Preview & Printable QR Poster -->
        <div class="space-y-4 lg:col-span-5">
          <p class="text-xs font-semibold uppercase tracking-wider text-[#52605A]">
            What Customers See Now
          </p>
          <TrafficStatusCard
            :traffic="view.publicPreview"
            :is-connected="true"
            :is-stale="isStale"
          />
          <QrPosterCard
            v-if="locationSlug"
            :slug="locationSlug"
            :display-name="view.publicPreview.displayName"
          />
        </div>
      </div>
    </template>
  </div>
</template>
