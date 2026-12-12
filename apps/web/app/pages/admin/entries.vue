<script setup lang="ts">
import {
  formatInrFromPaise,
  getBusinessLocalDate,
  type EmployeeDto,
  type ServiceDto,
  type ServiceEntryDto,
} from '@salonlive/shared';
import { extractErrorMessage } from '~/composables/useApi';

definePageMeta({
  layout: 'admin',
  middleware: ['auth'],
});

const { apiFetch } = useApi();

const selectedDate = ref(getBusinessLocalDate(new Date(), 'Asia/Kolkata'));
const filterEmployeeId = ref('');
const filterStatus = ref<'ACTIVE' | 'VOIDED' | 'ALL'>('ACTIVE');

const loading = ref(true);
const errorMessage = ref('');
const successMessage = ref('');

const entries = ref<ServiceEntryDto[]>([]);
const isDayClosed = ref(false);
const employeesList = ref<EmployeeDto[]>([]);
const servicesList = ref<ServiceDto[]>([]);

// Add entry form
const showAddForm = ref(false);
const addEmployeeId = ref('');
const addServiceId = ref('');
const addQuantity = ref(1);
const addNote = ref('');
const addReason = ref('');
const addPriceOverrideRupees = ref('');
const adding = ref(false);

// Edit / Void modals
const editingEntry = ref<ServiceEntryDto | null>(null);
const editQty = ref(1);
const editNote = ref('');
const editReason = ref('');
const savingEdit = ref(false);

const voidingEntry = ref<ServiceEntryDto | null>(null);
const voidReason = ref('');
const savingVoid = ref(false);

async function loadMetaAndEntries() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const [empRes, svcRes, entRes] = await Promise.all([
      apiFetch<{ items: EmployeeDto[] }>('/employees', { query: { limit: 100 } }),
      apiFetch<{ items: ServiceDto[] }>('/services', { query: { limit: 100, active: true } }),
      apiFetch<{ items: ServiceEntryDto[]; isDayClosed: boolean | null }>('/entries', {
        query: {
          date: selectedDate.value,
          employeeId: filterEmployeeId.value || undefined,
          status: filterStatus.value,
          limit: 100,
        },
      }),
    ]);
    employeesList.value = empRes.items;
    servicesList.value = svcRes.items;
    entries.value = entRes.items;
    isDayClosed.value = Boolean(entRes.isDayClosed);

    if (!addEmployeeId.value && empRes.items[0]) addEmployeeId.value = empRes.items[0].id;
    if (!addServiceId.value && svcRes.items[0]) addServiceId.value = svcRes.items[0].id;
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not load entries.');
  } finally {
    loading.value = false;
  }
}

onMounted(() => void loadMetaAndEntries());

async function createEntryForStaff() {
  adding.value = true;
  errorMessage.value = '';
  successMessage.value = '';
  try {
    const priceStr = String(addPriceOverrideRupees.value ?? '').trim();
    const overridePrice = priceStr !== '' ? Math.round(Number(priceStr) * 100) : undefined;

    await apiFetch('/entries', {
      method: 'POST',
      body: {
        employeeId: addEmployeeId.value,
        serviceId: addServiceId.value,
        quantity: addQuantity.value,
        idempotencyKey: crypto.randomUUID(),
        completedAtUtc: `${selectedDate.value}T12:00:00.000Z`,
        ...(addNote.value.trim() ? { note: addNote.value.trim() } : {}),
        ...(overridePrice !== undefined && Number.isFinite(overridePrice)
          ? { unitPriceOverridePaise: overridePrice }
          : {}),
        ...(addReason.value.trim() ? { reason: addReason.value.trim() } : {}),
      },
    });
    showAddForm.value = false;
    addNote.value = '';
    addReason.value = '';
    addPriceOverrideRupees.value = '';
    successMessage.value = 'Service entry saved.';
    await loadMetaAndEntries();
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not save entry.');
  } finally {
    adding.value = false;
  }
}

function openEdit(entry: ServiceEntryDto) {
  editingEntry.value = entry;
  editQty.value = entry.quantity;
  editNote.value = entry.note ?? '';
  editReason.value = '';
}

async function submitEdit() {
  if (!editingEntry.value) return;
  savingEdit.value = true;
  errorMessage.value = '';
  successMessage.value = '';
  try {
    await apiFetch(`/entries/${editingEntry.value.id}`, {
      method: 'PATCH',
      body: {
        version: editingEntry.value.version,
        quantity: editQty.value,
        note: editNote.value.trim() || null,
        ...(editReason.value.trim() ? { reason: editReason.value.trim() } : {}),
      },
    });
    editingEntry.value = null;
    successMessage.value = 'Entry corrected and audited.';
    await loadMetaAndEntries();
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not update entry.');
  } finally {
    savingEdit.value = false;
  }
}

function openVoid(entry: ServiceEntryDto) {
  voidingEntry.value = entry;
  voidReason.value = '';
}

async function submitVoid() {
  if (!voidingEntry.value) return;
  savingVoid.value = true;
  errorMessage.value = '';
  successMessage.value = '';
  try {
    await apiFetch(`/entries/${voidingEntry.value.id}/void`, {
      method: 'POST',
      body: {
        version: voidingEntry.value.version,
        reason: voidReason.value.trim(),
      },
    });
    voidingEntry.value = null;
    successMessage.value = 'Entry cancelled (kept in audit history).';
    await loadMetaAndEntries();
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not cancel entry.');
  } finally {
    savingVoid.value = false;
  }
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Daily Service Entries</h1>
        <p class="text-sm text-[#52605A]">
          Review, add, correct, or void daily entries. All changes are permanently audited.
        </p>
      </div>
      <UButton color="primary" class="min-h-11" icon="i-lucide-plus" @click="showAddForm = true">
        Add Entry
      </UButton>
    </div>

    <AppStatusBanner v-if="successMessage" variant="info" title="Saved" :message="successMessage" />
    <AppStatusBanner
      v-if="errorMessage"
      variant="error"
      title="Action Needed"
      :message="errorMessage"
    />

    <!-- Filters -->
    <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
      <UInput v-model="selectedDate" type="date" size="lg" @change="loadMetaAndEntries" />
      <select
        v-model="filterEmployeeId"
        class="h-11 rounded-xl border border-[#E4E0D6] bg-white px-3 text-sm"
        @change="loadMetaAndEntries"
      >
        <option value="">All Staff Members</option>
        <option v-for="emp in employeesList" :key="emp.id" :value="emp.id">
          {{ emp.displayName }}
        </option>
      </select>
      <select
        v-model="filterStatus"
        class="h-11 rounded-xl border border-[#E4E0D6] bg-white px-3 text-sm"
        @change="loadMetaAndEntries"
      >
        <option value="ACTIVE">Active Entries</option>
        <option value="VOIDED">Cancelled Only</option>
        <option value="ALL">All Entries</option>
      </select>
    </div>

    <!-- Add Entry Card -->
    <section
      v-if="showAddForm"
      class="rounded-2xl border-2 border-[#203D32] bg-white p-4 shadow-md sm:p-5"
    >
      <div class="mb-3 flex items-center justify-between">
        <h2 class="text-base font-bold">Add Entry for Staff ({{ selectedDate }})</h2>
        <button type="button" class="text-sm text-[#52605A]" @click="showAddForm = false">
          Cancel
        </button>
      </div>
      <form class="grid grid-cols-1 gap-3 sm:grid-cols-2" @submit.prevent="createEntryForStaff">
        <div>
          <label class="mb-1 block text-xs font-semibold text-[#52605A]">Staff Member</label>
          <select
            v-model="addEmployeeId"
            class="h-11 w-full rounded-xl border border-[#E4E0D6] bg-white px-3 text-sm"
          >
            <option v-for="emp in employeesList" :key="emp.id" :value="emp.id">
              {{ emp.displayName }}
            </option>
          </select>
        </div>
        <div>
          <label class="mb-1 block text-xs font-semibold text-[#52605A]">Service</label>
          <select
            v-model="addServiceId"
            class="h-11 w-full rounded-xl border border-[#E4E0D6] bg-white px-3 text-sm"
          >
            <option v-for="svc in servicesList" :key="svc.id" :value="svc.id">
              {{ svc.name }} ({{ formatInrFromPaise(svc.defaultPricePaise) }})
            </option>
          </select>
        </div>
        <div>
          <label class="mb-1 block text-xs font-semibold text-[#52605A]">Quantity</label>
          <UInput v-model.number="addQuantity" type="number" min="1" max="100" size="lg" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-semibold text-[#52605A]">
            Historical Price Override (₹, optional)
          </label>
          <UInput
            v-model="addPriceOverrideRupees"
            type="number"
            min="0"
            step="0.01"
            placeholder="Uses current price if blank"
            size="lg"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs font-semibold text-[#52605A]">Note (optional)</label>
          <UInput v-model="addNote" placeholder="Optional note" size="lg" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-semibold text-[#52605A]">
            Reason {{ isDayClosed ? '(Required for closed day)' : '(Optional)' }}
          </label>
          <UInput
            v-model="addReason"
            placeholder="e.g. Missed afternoon walk-in"
            size="lg"
            :required="isDayClosed || String(addPriceOverrideRupees ?? '').trim() !== ''"
          />
        </div>
        <div class="sm:col-span-2 flex justify-end">
          <UButton type="submit" color="primary" :loading="adding" class="min-h-11 px-6">
            Save Entry
          </UButton>
        </div>
      </form>
    </section>

    <!-- Edit Entry Card -->
    <section
      v-if="editingEntry"
      class="rounded-2xl border-2 border-[#C59B43] bg-white p-4 shadow-md"
    >
      <div class="mb-3 flex items-center justify-between">
        <h2 class="text-base font-bold">
          Correct: {{ editingEntry.serviceName }} ({{ editingEntry.employeeName }})
        </h2>
        <button type="button" class="text-sm text-[#52605A]" @click="editingEntry = null">
          Cancel
        </button>
      </div>
      <form class="grid grid-cols-1 gap-3 sm:grid-cols-3" @submit.prevent="submitEdit">
        <div>
          <label class="mb-1 block text-xs font-semibold text-[#52605A]">Quantity</label>
          <UInput v-model.number="editQty" type="number" min="1" max="1000" size="lg" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-semibold text-[#52605A]">Note</label>
          <UInput v-model="editNote" size="lg" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-semibold text-[#52605A]">
            Reason {{ isDayClosed ? '(Required)' : '(Optional)' }}
          </label>
          <UInput v-model="editReason" size="lg" :required="isDayClosed" />
        </div>
        <div class="sm:col-span-3 flex justify-end">
          <UButton type="submit" color="primary" :loading="savingEdit" class="min-h-11">
            Save Correction
          </UButton>
        </div>
      </form>
    </section>

    <!-- Void Entry Card -->
    <section
      v-if="voidingEntry"
      class="rounded-2xl border-2 border-red-400 bg-white p-4 shadow-md"
    >
      <div class="mb-2 flex items-center justify-between">
        <h2 class="text-base font-bold text-red-900">
          Cancel Entry: {{ voidingEntry.quantity }}× {{ voidingEntry.serviceName }}
        </h2>
        <button type="button" class="text-sm text-[#52605A]" @click="voidingEntry = null">
          Close
        </button>
      </div>
      <p class="mb-3 text-xs text-[#52605A]">
        Cancelling removes this entry from daily totals while keeping it visible in audit history.
      </p>
      <form class="flex flex-col gap-3 sm:flex-row" @submit.prevent="submitVoid">
        <UInput
          v-model="voidReason"
          placeholder="Reason for cancelling (required)"
          size="lg"
          class="flex-1"
          required
        />
        <UButton type="submit" color="error" :loading="savingVoid" class="min-h-11">
          Confirm Cancel Entry
        </UButton>
      </form>
    </section>

    <AppStateSkeleton v-if="loading" :lines="4" />

    <AppEmptyState
      v-else-if="entries.length === 0"
      icon="i-lucide-receipt-text"
      title="No entries match this filter"
      description="Change the date or add a service entry for a staff member."
    />

    <div v-else class="space-y-2.5">
      <div
        v-for="entry in entries"
        :key="entry.id"
        class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4"
        :class="{ 'opacity-60': entry.status === 'VOIDED' }"
      >
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <p class="font-bold">
              {{ entry.quantity }}× {{ entry.serviceName }}
            </p>
            <span class="rounded-full bg-[#EFECE4] px-2.5 py-0.5 text-xs font-medium">
              {{ entry.employeeName }}
            </span>
            <span
              v-if="entry.status === 'VOIDED'"
              class="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800"
            >
              Cancelled
            </span>
          </div>
          <p class="mt-1 text-xs text-[#52605A] tabular-nums">
            Value: {{ formatInrFromPaise(entry.totalRevenuePaise) }} • Staff pay:
            {{ formatInrFromPaise(entry.totalEarningPaise) }}
            <span v-if="entry.note"> • {{ entry.note }}</span>
          </p>
        </div>

        <div v-if="entry.status === 'ACTIVE'" class="flex items-center gap-2">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            class="min-h-11"
            @click="openEdit(entry)"
          >
            Edit
          </UButton>
          <UButton
            color="neutral"
            variant="soft"
            size="sm"
            class="min-h-11 text-red-700"
            @click="openVoid(entry)"
          >
            Cancel
          </UButton>
        </div>
      </div>
    </div>
  </div>
</template>
