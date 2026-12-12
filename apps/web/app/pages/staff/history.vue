<script setup lang="ts">
import {
  formatInrFromPaise,
  getBusinessLocalDate,
  shiftCalendarDate,
  type EmployeeDailyReportDto,
  type ServiceEntryDto,
} from '@salonlive/shared';
import { extractErrorMessage } from '~/composables/useApi';

definePageMeta({
  layout: 'staff',
  middleware: ['auth'],
});

const { apiFetch } = useApi();

const todayIst = getBusinessLocalDate(new Date(), 'Asia/Kolkata');
const fromDate = ref(todayIst);
const toDate = ref(todayIst);
const activePreset = ref<'today' | 'yesterday' | 'week' | 'custom'>('today');

const loading = ref(true);
const errorMessage = ref('');
const entries = ref<ServiceEntryDto[]>([]);
const report = ref<EmployeeDailyReportDto | null>(null);

const rangeTotalEarningPaise = computed(() =>
  entries.value.reduce((sum, e) => sum + e.totalEarningPaise, 0),
);
const rangeServicesCount = computed(() =>
  entries.value.reduce((sum, e) => sum + e.quantity, 0),
);

function applyPreset(preset: 'today' | 'yesterday' | 'week') {
  activePreset.value = preset;
  if (preset === 'today') {
    fromDate.value = todayIst;
    toDate.value = todayIst;
  } else if (preset === 'yesterday') {
    const y = shiftCalendarDate(todayIst, -1);
    fromDate.value = y;
    toDate.value = y;
  } else {
    fromDate.value = shiftCalendarDate(todayIst, -6);
    toDate.value = todayIst;
  }
  void loadHistory();
}

async function loadHistory() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const [entRes, repRes] = await Promise.all([
      apiFetch<{ items: ServiceEntryDto[] }>('/entries', {
        query: { fromDate: fromDate.value, toDate: toDate.value, limit: 100 },
      }),
      apiFetch<EmployeeDailyReportDto>('/reports/daily', {
        query: { date: toDate.value, days: 7 },
      }),
    ]);
    entries.value = entRes.items;
    report.value = repRes;
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Failed to load your service history.');
  } finally {
    loading.value = false;
  }
}

onMounted(() => void loadHistory());
</script>

<template>
  <div class="space-y-5">
    <div>
      <h1 class="text-xl font-bold">My Earnings History</h1>
      <p class="text-sm text-[#52605A]">Your completed services and earnings by date.</p>
    </div>

    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        class="min-h-10 rounded-xl border px-3.5 text-xs font-semibold"
        :class="
          activePreset === 'today'
            ? 'border-[#203D32] bg-[#203D32] text-white'
            : 'border-[#E4E0D6] bg-white text-[#17251F]'
        "
        @click="applyPreset('today')"
      >
        Today
      </button>
      <button
        type="button"
        class="min-h-10 rounded-xl border px-3.5 text-xs font-semibold"
        :class="
          activePreset === 'yesterday'
            ? 'border-[#203D32] bg-[#203D32] text-white'
            : 'border-[#E4E0D6] bg-white text-[#17251F]'
        "
        @click="applyPreset('yesterday')"
      >
        Yesterday
      </button>
      <button
        type="button"
        class="min-h-10 rounded-xl border px-3.5 text-xs font-semibold"
        :class="
          activePreset === 'week'
            ? 'border-[#203D32] bg-[#203D32] text-white'
            : 'border-[#E4E0D6] bg-white text-[#17251F]'
        "
        @click="applyPreset('week')"
      >
        Last 7 Days
      </button>
    </div>

    <div class="grid grid-cols-2 gap-2.5">
      <div>
        <label for="hist-from" class="mb-1 block text-xs font-medium text-[#52605A]">From</label>
        <UInput
          id="hist-from"
          v-model="fromDate"
          type="date"
          size="md"
          @change="activePreset = 'custom'"
        />
      </div>
      <div>
        <label for="hist-to" class="mb-1 block text-xs font-medium text-[#52605A]">To</label>
        <UInput
          id="hist-to"
          v-model="toDate"
          type="date"
          size="md"
          @change="activePreset = 'custom'"
        />
      </div>
      <div class="col-span-2">
        <UButton color="neutral" variant="outline" block class="min-h-11" @click="loadHistory">
          Apply Date Filter
        </UButton>
      </div>
    </div>

    <AppStatusBanner
      v-if="errorMessage"
      variant="error"
      title="Could not load history"
      :message="errorMessage"
      retry-label="Retry"
      @retry="loadHistory"
    />

    <AppStateSkeleton v-if="loading" :lines="4" />

    <template v-else>
      <section class="grid grid-cols-2 gap-3">
        <div class="rounded-2xl border border-[#E4E0D6] bg-white p-4">
          <p class="text-xs text-[#52605A]">Period Earnings</p>
          <p class="mt-1 text-2xl font-bold tabular-nums text-[#203D32]">
            {{ formatInrFromPaise(rangeTotalEarningPaise) }}
          </p>
        </div>
        <div class="rounded-2xl border border-[#E4E0D6] bg-white p-4">
          <p class="text-xs text-[#52605A]">Services Done</p>
          <p class="mt-1 text-2xl font-bold tabular-nums text-[#17251F]">
            {{ rangeServicesCount }}
          </p>
        </div>
      </section>

      <AppEmptyState
        v-if="entries.length === 0"
        icon="i-lucide-calendar"
        title="No services in this date range"
        description="Try selecting Last 7 Days or log a new service from Home."
        action-label="Go to Quick Add"
        @action="navigateTo('/staff')"
      />

      <section v-else class="rounded-2xl border border-[#E4E0D6] bg-white p-4">
        <h2 class="mb-2 text-base font-bold">Itemized Services</h2>
        <div class="divide-y divide-[#EFECE4]">
          <div
            v-for="entry in entries"
            :key="entry.id"
            class="flex items-center justify-between gap-2 py-3 text-sm"
          >
            <div>
              <p class="font-semibold">{{ entry.quantity }}× {{ entry.serviceName }}</p>
              <p class="text-xs text-[#52605A]">
                {{ entry.businessDate }}
                <span v-if="entry.note"> • {{ entry.note }}</span>
              </p>
            </div>
            <p class="font-bold tabular-nums text-[#203D32]">
              +{{ formatInrFromPaise(entry.totalEarningPaise) }}
            </p>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
