<script setup lang="ts">
import { formatInrFromPaise, type ServiceDto } from '@salonlive/shared';
import { extractErrorMessage } from '~/composables/useApi';

definePageMeta({
  layout: 'admin',
  middleware: ['auth'],
});

const { apiFetch } = useApi();

const loading = ref(true);
const saving = ref(false);
const errorMessage = ref('');
const successMessage = ref('');
const search = ref('');
const servicesList = ref<ServiceDto[]>([]);

const showForm = ref(false);
const editingService = ref<ServiceDto | null>(null);
const formName = ref('');
const formCategory = ref('Hair');
const formPriceRupees = ref('200');

async function loadServices() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const res = await apiFetch<{ items: ServiceDto[] }>('/services', {
      query: { limit: 100, search: search.value.trim() || undefined },
    });
    servicesList.value = res.items;
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Failed to load services.');
  } finally {
    loading.value = false;
  }
}

onMounted(() => void loadServices());

function openCreate() {
  editingService.value = null;
  formName.value = '';
  formCategory.value = 'Hair';
  formPriceRupees.value = '200';
  showForm.value = true;
}

function openEdit(svc: ServiceDto) {
  editingService.value = svc;
  formName.value = svc.name;
  formCategory.value = svc.category;
  formPriceRupees.value = String(svc.defaultPricePaise / 100);
  showForm.value = true;
}

function parseRupeesToPaise(val: string): number | null {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

async function submitForm() {
  errorMessage.value = '';
  successMessage.value = '';
  const paise = parseRupeesToPaise(formPriceRupees.value);
  if (paise === null) {
    errorMessage.value = 'Please enter a valid price in rupees (0 or higher).';
    return;
  }

  saving.value = true;
  try {
    if (editingService.value) {
      await apiFetch(`/services/${editingService.value.id}`, {
        method: 'PATCH',
        body: {
          version: editingService.value.version,
          name: formName.value.trim(),
          category: formCategory.value.trim(),
          defaultPricePaise: paise,
        },
      });
      successMessage.value = `Updated "${formName.value.trim()}".`;
    } else {
      await apiFetch('/services', {
        method: 'POST',
        body: {
          name: formName.value.trim(),
          category: formCategory.value.trim() || 'General',
          defaultPricePaise: paise,
        },
      });
      successMessage.value = `Added "${formName.value.trim()}".`;
    }
    showForm.value = false;
    await loadServices();
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not save service.');
  } finally {
    saving.value = false;
  }
}

async function toggleActive(svc: ServiceDto) {
  errorMessage.value = '';
  successMessage.value = '';
  try {
    await apiFetch(`/services/${svc.id}`, {
      method: 'PATCH',
      body: {
        version: svc.version,
        active: !svc.active,
      },
    });
    successMessage.value = `${svc.name} is now ${!svc.active ? 'active' : 'paused'}.`;
    await loadServices();
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not update service status.');
  }
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Salon Services</h1>
        <p class="text-sm text-[#52605A]">
          Set customer service prices. Staff pay rates are configured separately in Pay Rates.
        </p>
      </div>
      <UButton color="primary" class="min-h-11" icon="i-lucide-plus" @click="openCreate">
        Add Service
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
      title="Action Needed"
      :message="errorMessage"
    />

    <!-- Add / Edit Form Card -->
    <section
      v-if="showForm"
      class="rounded-2xl border-2 border-[#203D32] bg-white p-4 shadow-sm sm:p-5"
    >
      <div class="mb-4 flex items-center justify-between">
        <h2 class="text-base font-bold">
          {{ editingService ? 'Edit Service' : 'New Salon Service' }}
        </h2>
        <button
          type="button"
          class="touch-target rounded-lg px-2 text-sm text-[#52605A]"
          @click="showForm = false"
        >
          Cancel
        </button>
      </div>

      <form class="grid grid-cols-1 gap-4 sm:grid-cols-3" @submit.prevent="submitForm">
        <div>
          <label for="svc-name" class="mb-1 block text-xs font-semibold text-[#52605A]">
            Service Name
          </label>
          <UInput
            id="svc-name"
            v-model="formName"
            placeholder="e.g. Haircut & Styling"
            size="lg"
            required
          />
        </div>
        <div>
          <label for="svc-cat" class="mb-1 block text-xs font-semibold text-[#52605A]">
            Category
          </label>
          <UInput id="svc-cat" v-model="formCategory" placeholder="e.g. Hair, Beard" size="lg" />
        </div>
        <div>
          <label for="svc-price" class="mb-1 block text-xs font-semibold text-[#52605A]">
            Customer Price (₹)
          </label>
          <UInput
            id="svc-price"
            v-model="formPriceRupees"
            type="number"
            min="0"
            step="0.01"
            size="lg"
            required
          />
        </div>
        <div class="sm:col-span-3 flex justify-end gap-2">
          <UButton type="submit" color="primary" :loading="saving" class="min-h-11 px-6">
            {{ editingService ? 'Save Changes' : 'Create Service' }}
          </UButton>
        </div>
      </form>
    </section>

    <!-- Search -->
    <div class="flex gap-2">
      <UInput
        v-model="search"
        placeholder="Search services..."
        icon="i-lucide-search"
        size="lg"
        class="flex-1"
        @keyup.enter="loadServices"
      />
      <UButton color="neutral" variant="outline" class="min-h-11" @click="loadServices">
        Search
      </UButton>
    </div>

    <AppStateSkeleton v-if="loading" :lines="4" />

    <AppEmptyState
      v-else-if="servicesList.length === 0"
      icon="i-lucide-sparkles"
      title="No services added yet"
      description="Add your salon's haircuts, beard trims, or spa services so staff can log them."
      action-label="Add First Service"
      @action="openCreate"
    />

    <div v-else class="space-y-2.5">
      <div
        v-for="svc in servicesList"
        :key="svc.id"
        class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4"
        :class="{ 'opacity-65': !svc.active }"
      >
        <div>
          <div class="flex items-center gap-2">
            <p class="font-bold text-[#17251F]">{{ svc.name }}</p>
            <span class="rounded-full bg-[#EFECE4] px-2.5 py-0.5 text-xs font-medium text-[#52605A]">
              {{ svc.category }}
            </span>
            <span
              v-if="!svc.active"
              class="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700"
            >
              Paused
            </span>
          </div>
          <p class="mt-1 text-sm font-semibold tabular-nums text-[#203D32]">
            Customer Price: {{ formatInrFromPaise(svc.defaultPricePaise) }}
          </p>
        </div>

        <div class="flex items-center gap-2">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            class="min-h-11"
            @click="openEdit(svc)"
          >
            Edit
          </UButton>
          <UButton
            :color="svc.active ? 'neutral' : 'primary'"
            variant="soft"
            size="sm"
            class="min-h-11"
            @click="toggleActive(svc)"
          >
            {{ svc.active ? 'Pause' : 'Activate' }}
          </UButton>
        </div>
      </div>
    </div>
  </div>
</template>
