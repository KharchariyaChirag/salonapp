<script setup lang="ts">
import {
  calculateUnitEarningPaise,
  formatInrFromPaise,
  type EmployeeDto,
  type EmployeeRateItemDto,
  type RateMode,
} from '@salonlive/shared';
import { extractErrorMessage } from '~/composables/useApi';

definePageMeta({
  layout: 'admin',
  middleware: ['auth'],
});

const { apiFetch } = useApi();

interface EditableRateRow {
  serviceId: string;
  serviceName: string;
  serviceCategory: string;
  defaultPricePaise: number;
  serviceActive: boolean;
  mode: RateMode;
  displayInput: string;
  confirmAbovePrice: boolean;
  hasExistingRate: boolean;
}

const loading = ref(true);
const saving = ref(false);
const errorMessage = ref('');
const successMessage = ref('');
const employeesList = ref<EmployeeDto[]>([]);
const selectedEmployeeId = ref('');
const rows = ref<EditableRateRow[]>([]);

async function loadEmployees() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const res = await apiFetch<{ items: EmployeeDto[] }>('/employees', {
      query: { limit: 100, active: true },
    });
    employeesList.value = res.items;
    if (res.items[0] && !selectedEmployeeId.value) {
      selectedEmployeeId.value = res.items[0].id;
      await loadRatesForEmployee(res.items[0].id);
    }
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not load staff list.');
  } finally {
    loading.value = false;
  }
}

async function loadRatesForEmployee(empId: string) {
  if (!empId) return;
  loading.value = true;
  errorMessage.value = '';
  try {
    const res = await apiFetch<{ items: EmployeeRateItemDto[] }>(`/employees/${empId}/rates`);
    rows.value = res.items.map((item) => {
      const mode: RateMode = item.rate?.mode ?? 'FIXED';
      const displayInput = item.rate
        ? mode === 'FIXED'
          ? String(item.rate.value / 100)
          : String(item.rate.value / 100)
        : '';
      return {
        serviceId: item.serviceId,
        serviceName: item.serviceName,
        serviceCategory: item.serviceCategory,
        defaultPricePaise: item.defaultPricePaise,
        serviceActive: item.serviceActive,
        mode,
        displayInput,
        confirmAbovePrice: false,
        hasExistingRate: item.rate !== null,
      };
    });
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not load pay rates.');
  } finally {
    loading.value = false;
  }
}

onMounted(() => void loadEmployees());

watch(selectedEmployeeId, (id) => {
  if (id) void loadRatesForEmployee(id);
});

function rowNumericValue(row: EditableRateRow): number | null {
  const str = String(row.displayInput ?? '').trim();
  if (str === '') return null;
  const num = Number(str);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

function previewEarningPaise(row: EditableRateRow): number | null {
  const val = rowNumericValue(row);
  if (val === null) return null;
  if (row.mode === 'PERCENT' && val > 10_000) return null;
  return calculateUnitEarningPaise(row.defaultPricePaise, row.mode, val);
}

function exceedsPrice(row: EditableRateRow): boolean {
  if (row.mode !== 'FIXED') return false;
  const val = rowNumericValue(row);
  return val !== null && val > row.defaultPricePaise;
}

async function saveRates() {
  if (!selectedEmployeeId.value) return;
  errorMessage.value = '';
  successMessage.value = '';

  const items: {
    serviceId: string;
    mode: RateMode;
    value: number;
    confirmAbovePrice?: boolean;
  }[] = [];

  for (const row of rows.value) {
    const val = rowNumericValue(row);
    if (val === null) continue;
    if (row.mode === 'PERCENT' && val > 10_000) {
      errorMessage.value = `Commission % for "${row.serviceName}" must be between 0 and 100.`;
      return;
    }
    if (exceedsPrice(row) && !row.confirmAbovePrice) {
      errorMessage.value = `Fixed pay for "${row.serviceName}" exceeds the customer price. Tick "Allow higher pay" to confirm.`;
      return;
    }
    items.push({
      serviceId: row.serviceId,
      mode: row.mode,
      value: val,
      confirmAbovePrice: row.confirmAbovePrice,
    });
  }

  if (items.length === 0) {
    errorMessage.value = 'Enter at least one pay rate before saving.';
    return;
  }

  saving.value = true;
  try {
    await apiFetch(`/employees/${selectedEmployeeId.value}/rates`, {
      method: 'PUT',
      body: { items },
    });
    successMessage.value = 'Staff pay rates saved. Past logged entries remain unchanged.';
    await loadRatesForEmployee(selectedEmployeeId.value);
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not save pay rates.');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Staff Pay Rates</h1>
        <p class="text-sm text-[#52605A]">
          Choose fixed ₹ pay or % commission per service. Future rate changes never alter past
          earnings.
        </p>
      </div>
      <UButton
        v-if="rows.length > 0"
        color="primary"
        :loading="saving"
        class="min-h-11 px-5"
        icon="i-lucide-save"
        @click="saveRates"
      >
        Save Pay Rates
      </UButton>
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
      title="Check Rates"
      :message="errorMessage"
    />

    <!-- Staff Selector Pills -->
    <div v-if="employeesList.length > 0" class="flex flex-wrap gap-2">
      <button
        v-for="emp in employeesList"
        :key="emp.id"
        type="button"
        class="touch-target rounded-xl border px-4 py-2 text-sm font-semibold transition"
        :class="
          selectedEmployeeId === emp.id
            ? 'border-[#203D32] bg-[#203D32] text-white'
            : 'border-[#E4E0D6] bg-white text-[#17251F] hover:bg-[#EFECE4]'
        "
        @click="selectedEmployeeId = emp.id"
      >
        {{ emp.displayName }}
      </button>
    </div>

    <AppStateSkeleton v-if="loading" :lines="4" />

    <AppEmptyState
      v-else-if="employeesList.length === 0"
      icon="i-lucide-users"
      title="No active staff found"
      description="Add at least one staff member before assigning service pay rates."
      action-label="Go to Staff"
      @action="navigateTo('/admin/employees')"
    />

    <AppEmptyState
      v-else-if="rows.length === 0"
      icon="i-lucide-sparkles"
      title="No services found"
      description="Add salon services first so you can set staff pay rates for each one."
      action-label="Go to Services"
      @action="navigateTo('/admin/services')"
    />

    <div v-else class="space-y-3">
      <div
        v-for="row in rows"
        :key="row.serviceId"
        class="rounded-2xl border bg-white p-4"
        :class="row.hasExistingRate ? 'border-[#E4E0D6]' : 'border-amber-300 bg-amber-50/30'"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div class="flex items-center gap-2">
              <p class="font-bold text-[#17251F]">{{ row.serviceName }}</p>
              <span
                v-if="!row.hasExistingRate"
                class="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900"
              >
                Rate Missing
              </span>
            </div>
            <p class="text-xs text-[#52605A] tabular-nums">
              {{ row.serviceCategory }} • Customer price:
              {{ formatInrFromPaise(row.defaultPricePaise) }}
            </p>
          </div>

          <!-- Mode Toggle -->
          <div class="inline-flex rounded-xl border border-[#E4E0D6] bg-[#F7F6F2] p-1">
            <button
              type="button"
              class="min-h-9 rounded-lg px-3 text-xs font-semibold transition"
              :class="row.mode === 'FIXED' ? 'bg-[#203D32] text-white' : 'text-[#52605A]'"
              @click="row.mode = 'FIXED'"
            >
              ₹ Fixed
            </button>
            <button
              type="button"
              class="min-h-9 rounded-lg px-3 text-xs font-semibold transition"
              :class="row.mode === 'PERCENT' ? 'bg-[#203D32] text-white' : 'text-[#52605A]'"
              @click="row.mode = 'PERCENT'"
            >
              % Share
            </button>
          </div>
        </div>

        <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div class="w-40">
            <UInput
              v-model="row.displayInput"
              type="number"
              min="0"
              step="0.01"
              :placeholder="row.mode === 'FIXED' ? 'e.g. 80' : 'e.g. 40'"
              size="lg"
            />
          </div>

          <p class="text-sm font-semibold tabular-nums text-[#203D32]">
            <template v-if="previewEarningPaise(row) !== null">
              Customer {{ formatInrFromPaise(row.defaultPricePaise) }} → Staff earns
              {{ formatInrFromPaise(previewEarningPaise(row)!) }}
            </template>
            <template v-else> Enter pay amount (or 0 for unpaid) </template>
          </p>
        </div>

        <label
          v-if="exceedsPrice(row)"
          class="mt-3 flex items-center gap-2 text-xs font-medium text-amber-900"
        >
          <input v-model="row.confirmAbovePrice" type="checkbox" class="h-4 w-4 rounded" />
          <span>Allow fixed pay higher than customer price</span>
        </label>
      </div>
    </div>
  </div>
</template>
