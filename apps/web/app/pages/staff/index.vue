<script setup lang="ts">
import {
  formatInrFromPaise,
  type EmployeeDailyReportDto,
  type ServiceEntryDto,
  type StaffServiceItemDto,
} from '@salonlive/shared';
import { extractErrorMessage } from '~/composables/useApi';

definePageMeta({
  layout: 'staff',
  middleware: ['auth'],
});

const { apiFetch } = useApi();

const loading = ref(true);
const submitting = ref(false);
const errorMessage = ref('');
const toastMessage = ref('');
const lastCreatedEntry = ref<ServiceEntryDto | null>(null);

const report = ref<EmployeeDailyReportDto | null>(null);
const servicesList = ref<StaffServiceItemDto[]>([]);
const todayEntries = ref<ServiceEntryDto[]>([]);

const search = ref('');
const selectedCategory = ref('All');

// Quick-log bottom sheet state
const selectedService = ref<StaffServiceItemDto | null>(null);
const qty = ref(1);
const note = ref('');
const pendingIdempotencyKey = ref('');

// Inline edit state (for open day)
const editingEntry = ref<ServiceEntryDto | null>(null);
const editQty = ref(1);
const editNote = ref('');
const savingEdit = ref(false);

const categories = computed(() => {
  const cats = new Set<string>(['All']);
  for (const s of servicesList.value) {
    cats.add(s.category);
  }
  return Array.from(cats);
});

const filteredServices = computed(() => {
  const q = search.value.trim().toLowerCase();
  return servicesList.value.filter((s) => {
    const catMatch = selectedCategory.value === 'All' || s.category === selectedCategory.value;
    const textMatch = !q || s.name.toLowerCase().includes(q);
    return catMatch && textMatch;
  });
});

async function loadData() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const [repRes, svcRes, entRes] = await Promise.all([
      apiFetch<EmployeeDailyReportDto>('/reports/daily'),
      apiFetch<{ items: StaffServiceItemDto[] }>('/staff/my-services'),
      apiFetch<{ items: ServiceEntryDto[] }>('/entries', { query: { limit: 50 } }),
    ]);
    report.value = repRes;
    servicesList.value = svcRes.items;
    todayEntries.value = entRes.items;
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not load your daily workspace.');
  } finally {
    loading.value = false;
  }
}

onMounted(() => void loadData());

function openQuickLog(svc: StaffServiceItemDto) {
  if (!svc.eligible || report.value?.isDayClosed) return;
  selectedService.value = svc;
  qty.value = 1;
  note.value = '';
  pendingIdempotencyKey.value = crypto.randomUUID();
  errorMessage.value = '';
}

async function submitQuickLog() {
  if (!selectedService.value || submitting.value) return;
  submitting.value = true;
  errorMessage.value = '';
  toastMessage.value = '';

  try {
    const created = await apiFetch<ServiceEntryDto>('/entries', {
      method: 'POST',
      body: {
        serviceId: selectedService.value.serviceId,
        quantity: qty.value,
        idempotencyKey: pendingIdempotencyKey.value,
        ...(note.value.trim() ? { note: note.value.trim() } : {}),
      },
    });
    lastCreatedEntry.value = created;
    toastMessage.value = `Saved ${created.quantity}× ${created.serviceName} (+${formatInrFromPaise(created.totalEarningPaise)})`;
    selectedService.value = null;
    pendingIdempotencyKey.value = '';
    await loadData();
  } catch (err) {
    // Keep pendingIdempotencyKey so tapping Save again safely retries without duplicates
    errorMessage.value = extractErrorMessage(
      err,
      'Could not save entry. Tap Save again to retry safely.',
    );
  } finally {
    submitting.value = false;
  }
}

function openEdit(entry: ServiceEntryDto) {
  editingEntry.value = entry;
  editQty.value = entry.quantity;
  editNote.value = entry.note ?? '';
  errorMessage.value = '';
}

async function saveEdit() {
  if (!editingEntry.value || savingEdit.value) return;
  savingEdit.value = true;
  errorMessage.value = '';
  try {
    await apiFetch(`/entries/${editingEntry.value.id}`, {
      method: 'PATCH',
      body: {
        version: editingEntry.value.version,
        quantity: editQty.value,
        note: editNote.value.trim() || null,
      },
    });
    toastMessage.value = 'Updated your service entry.';
    editingEntry.value = null;
    await loadData();
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not update entry.');
  } finally {
    savingEdit.value = false;
  }
}

function formatEntryTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}
</script>

<template>
  <div class="space-y-5">
    <AppStateSkeleton v-if="loading && !report" :lines="4" />

    <template v-else>
      <!-- Today's Hero Card -->
      <section class="rounded-3xl bg-[#203D32] p-5 text-[#F7F6F2] shadow-xs">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p class="text-xs font-medium uppercase tracking-wider text-emerald-200">
              Today’s Earnings
            </p>
            <p class="mt-1 text-3xl font-bold tabular-nums">
              {{ formatInrFromPaise(report?.totalEarningPaise ?? 0) }}
            </p>
          </div>
          <span
            class="rounded-full px-3 py-1 text-xs font-semibold"
            :class="report?.isDayClosed ? 'bg-amber-400/25 text-amber-100' : 'bg-white/15 text-white'"
          >
            {{ report?.isDayClosed ? 'Day Closed (Locked)' : 'Day Open (Editable)' }}
          </span>
        </div>
        <p class="mt-3 text-sm text-emerald-100 tabular-nums">
          {{ report?.servicesCount ?? 0 }} services completed today
        </p>
      </section>

      <AppStatusBanner
        v-if="report?.isDayClosed"
        variant="warning"
        title="Today is Closed"
        message="Your salon admin closed today's entries. Ask an admin if any correction is needed."
      />

      <AppStatusBanner
        v-if="errorMessage"
        variant="error"
        title="Could not complete action"
        :message="errorMessage"
        retry-label="Refresh"
        @retry="loadData"
      />

      <AppStatusBanner
        v-if="toastMessage"
        variant="info"
        title="Saved"
        :message="toastMessage"
        :retry-label="lastCreatedEntry && !report?.isDayClosed ? 'Edit Last' : undefined"
        @retry="lastCreatedEntry && openEdit(lastCreatedEntry)"
      />

      <!-- Quick-Log Grid -->
      <section id="quick-add" class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-base font-bold">Quick Add Service</h2>
          <NuxtLink
            to="/staff/history"
            class="text-xs font-semibold text-[#203D32] underline-offset-4 hover:underline"
          >
            View History →
          </NuxtLink>
        </div>

        <UInput
          v-model="search"
          placeholder="Search services..."
          icon="i-lucide-search"
          size="lg"
        />

        <div v-if="categories.length > 2" class="flex flex-wrap gap-1.5">
          <button
            v-for="cat in categories"
            :key="cat"
            type="button"
            class="min-h-9 rounded-full border px-3 text-xs font-semibold transition"
            :class="
              selectedCategory === cat
                ? 'border-[#203D32] bg-[#203D32] text-white'
                : 'border-[#E4E0D6] bg-white text-[#52605A]'
            "
            @click="selectedCategory = cat"
          >
            {{ cat }}
          </button>
        </div>

        <AppEmptyState
          v-if="filteredServices.length === 0"
          icon="i-lucide-sparkles"
          title="No matching services"
          description="Ask your salon admin to add services and set your pay rates."
        />

        <div v-else class="grid grid-cols-2 gap-3">
          <button
            v-for="svc in filteredServices"
            :key="svc.serviceId"
            type="button"
            :disabled="!svc.eligible || report?.isDayClosed"
            class="touch-target flex flex-col justify-between rounded-2xl border p-4 text-left transition"
            :class="
              svc.eligible && !report?.isDayClosed
                ? 'border-[#E4E0D6] bg-white hover:border-[#203D32] active:scale-[0.99]'
                : 'cursor-not-allowed border-dashed border-[#D6D0C2] bg-[#F7F6F2] opacity-70'
            "
            @click="openQuickLog(svc)"
          >
            <div>
              <span class="text-[11px] font-medium uppercase tracking-wide text-[#52605A]">
                {{ svc.category }}
              </span>
              <p class="mt-0.5 text-sm font-bold text-[#17251F]">{{ svc.name }}</p>
            </div>
            <div class="mt-3 space-y-0.5 tabular-nums">
              <p class="text-xs text-[#52605A]">
                Price: {{ formatInrFromPaise(svc.defaultPricePaise) }}
              </p>
              <p v-if="svc.eligible && svc.unitEarningPaise !== null" class="text-sm font-bold text-[#1E8E5A]">
                You earn {{ formatInrFromPaise(svc.unitEarningPaise) }}
              </p>
              <p v-else class="text-xs font-semibold text-amber-800">Rate not set — ask admin</p>
            </div>
          </button>
        </div>
      </section>

      <!-- Confirm Sheet -->
      <section
        v-if="selectedService"
        class="rounded-2xl border-2 border-[#203D32] bg-white p-4 shadow-md"
      >
        <div class="flex items-center justify-between gap-2">
          <div>
            <p class="text-xs font-semibold uppercase text-[#52605A]">Confirm Service</p>
            <h3 class="text-base font-bold">{{ selectedService.name }}</h3>
          </div>
          <button
            type="button"
            class="touch-target rounded-lg px-2 text-sm text-[#52605A]"
            @click="selectedService = null"
          >
            Cancel
          </button>
        </div>

        <div class="mt-4 flex items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <UButton
              color="neutral"
              variant="outline"
              class="min-h-11 min-w-11 justify-center"
              @click="qty = Math.max(1, qty - 1)"
            >
              -
            </UButton>
            <span class="w-8 text-center text-lg font-bold tabular-nums">{{ qty }}</span>
            <UButton
              color="neutral"
              variant="outline"
              class="min-h-11 min-w-11 justify-center"
              @click="qty = Math.min(50, qty + 1)"
            >
              +
            </UButton>
          </div>
          <div class="text-right tabular-nums">
            <p class="text-xs text-[#52605A]">Total you earn</p>
            <p class="text-lg font-bold text-[#1E8E5A]">
              {{ formatInrFromPaise((selectedService.unitEarningPaise ?? 0) * qty) }}
            </p>
          </div>
        </div>

        <div class="mt-3 space-y-2">
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="preset in ['Regular', 'Combo', 'VIP']"
              :key="preset"
              type="button"
              class="min-h-8 rounded-full border border-[#E4E0D6] px-3 text-xs font-medium text-[#52605A]"
              @click="note = preset"
            >
              + {{ preset }}
            </button>
          </div>
          <UInput v-model="note" placeholder="Optional note (no customer phone needed)" size="md" />
        </div>

        <UButton
          color="primary"
          block
          :loading="submitting"
          :disabled="submitting"
          class="mt-4 min-h-12 text-base font-semibold"
          @click="submitQuickLog"
        >
          Save Service
        </UButton>
      </section>

      <!-- Edit Entry Modal/Card -->
      <section
        v-if="editingEntry"
        class="rounded-2xl border-2 border-[#C59B43] bg-white p-4 shadow-md"
      >
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-base font-bold">Edit {{ editingEntry.serviceName }}</h3>
          <button
            type="button"
            class="touch-target rounded-lg px-2 text-sm text-[#52605A]"
            @click="editingEntry = null"
          >
            Cancel
          </button>
        </div>
        <div class="mt-3 flex items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <UButton
              color="neutral"
              variant="outline"
              class="min-h-11 min-w-11 justify-center"
              @click="editQty = Math.max(1, editQty - 1)"
            >
              -
            </UButton>
            <span class="w-8 text-center text-lg font-bold tabular-nums">{{ editQty }}</span>
            <UButton
              color="neutral"
              variant="outline"
              class="min-h-11 min-w-11 justify-center"
              @click="editQty = Math.min(50, editQty + 1)"
            >
              +
            </UButton>
          </div>
          <p class="text-sm font-bold tabular-nums text-[#203D32]">
            {{ formatInrFromPaise(editingEntry.unitEarningSnapshotPaise * editQty) }}
          </p>
        </div>
        <UInput v-model="editNote" placeholder="Optional note" size="md" class="mt-3" />
        <UButton
          color="primary"
          block
          :loading="savingEdit"
          class="mt-3 min-h-11"
          @click="saveEdit"
        >
          Update Entry
        </UButton>
      </section>

      <!-- Today's Entries -->
      <section id="history" class="rounded-2xl border border-[#E4E0D6] bg-white p-4">
        <div class="mb-2 flex items-center justify-between">
          <h2 class="text-base font-bold">Today’s Log</h2>
          <span class="text-xs text-[#52605A]">{{ todayEntries.length }} entries</span>
        </div>

        <AppEmptyState
          v-if="todayEntries.length === 0"
          icon="i-lucide-clipboard-list"
          title="No services logged yet today"
          description="Tap any service above to log your first completed work in seconds."
        />

        <div v-else class="divide-y divide-[#EFECE4]">
          <div
            v-for="entry in todayEntries"
            :key="entry.id"
            class="flex items-center justify-between gap-2 py-3 text-sm"
          >
            <div class="min-w-0">
              <p class="truncate font-semibold">
                {{ entry.quantity }}× {{ entry.serviceName }}
              </p>
              <p class="text-xs text-[#52605A]">
                {{ formatEntryTime(entry.completedAtUtc) }}
                <span v-if="entry.note"> • {{ entry.note }}</span>
              </p>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <p class="font-bold tabular-nums text-[#203D32]">
                +{{ formatInrFromPaise(entry.totalEarningPaise) }}
              </p>
              <UButton
                v-if="!report?.isDayClosed"
                color="neutral"
                variant="outline"
                size="xs"
                class="min-h-9"
                @click="openEdit(entry)"
              >
                Edit
              </UButton>
            </div>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
