<script setup lang="ts">
import type { EmployeeDto } from '@salonlive/shared';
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
const employeesList = ref<EmployeeDto[]>([]);

const showForm = ref(false);
const displayName = ref('');
const identifier = ref('');
const generatedLink = ref('');
const generatedLinkTitle = ref('');
const copied = ref(false);

async function loadEmployees() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const res = await apiFetch<{ items: EmployeeDto[] }>('/employees', {
      query: { limit: 100 },
    });
    employeesList.value = res.items;
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Failed to load staff members.');
  } finally {
    loading.value = false;
  }
}

onMounted(() => void loadEmployees());

async function createEmployee() {
  errorMessage.value = '';
  successMessage.value = '';
  saving.value = true;
  try {
    const res = await apiFetch<{ employee: EmployeeDto; inviteUrl: string }>('/employees', {
      method: 'POST',
      body: {
        displayName: displayName.value.trim(),
        identifier: identifier.value.trim(),
      },
    });
    generatedLinkTitle.value = `Invite link for ${res.employee.displayName}`;
    generatedLink.value = res.inviteUrl;
    displayName.value = '';
    identifier.value = '';
    showForm.value = false;
    successMessage.value = `Created staff profile for ${res.employee.displayName}. Share the invite link below so they can set their password.`;
    await loadEmployees();
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not add staff member.');
  } finally {
    saving.value = false;
  }
}

async function toggleActive(emp: EmployeeDto) {
  errorMessage.value = '';
  successMessage.value = '';
  try {
    await apiFetch(`/employees/${emp.id}`, {
      method: 'PATCH',
      body: { active: !emp.active },
    });
    successMessage.value = emp.active
      ? `${emp.displayName} was deactivated and signed out immediately.`
      : `${emp.displayName} was reactivated.`;
    await loadEmployees();
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not update staff status.');
  }
}

async function createResetLink(emp: EmployeeDto) {
  errorMessage.value = '';
  successMessage.value = '';
  try {
    const res = await apiFetch<{ resetUrl: string }>(`/employees/${emp.id}/reset-link`, {
      method: 'POST',
      body: {},
    });
    generatedLinkTitle.value = `One-time password reset link for ${emp.displayName}`;
    generatedLink.value = res.resetUrl;
    copied.value = false;
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not generate reset link.');
  }
}

async function copyLink() {
  if (!generatedLink.value) return;
  await navigator.clipboard?.writeText(generatedLink.value);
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
        <h1 class="text-2xl font-bold">Staff Members</h1>
        <p class="text-sm text-[#52605A]">
          Invite stylists or barbers with a one-time setup link. Deactivating signs them out
          immediately.
        </p>
      </div>
      <UButton color="primary" class="min-h-11" icon="i-lucide-user-plus" @click="showForm = true">
        Add Staff
      </UButton>
    </div>

    <AppStatusBanner
      v-if="successMessage"
      variant="info"
      title="Updated"
      :message="successMessage"
    />
    <AppStatusBanner
      v-if="errorMessage"
      variant="error"
      title="Action Needed"
      :message="errorMessage"
    />

    <!-- Generated One-Time Invite / Reset Link Box -->
    <section
      v-if="generatedLink"
      class="rounded-2xl border border-[#C59B43] bg-[#FFFBF0] p-4 shadow-xs"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-sm font-bold text-[#17251F]">{{ generatedLinkTitle }}</p>
        <button
          type="button"
          class="text-xs font-medium text-[#52605A]"
          @click="generatedLink = ''"
        >
          Dismiss
        </button>
      </div>
      <p class="mt-2 break-all rounded-xl border border-[#E4E0D6] bg-white p-2.5 text-xs">
        {{ generatedLink }}
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <UButton color="primary" size="sm" class="min-h-11" icon="i-lucide-copy" @click="copyLink">
          {{ copied ? 'Copied!' : 'Copy Link' }}
        </UButton>
        <UButton
          :href="`https://wa.me/?text=${encodeURIComponent(`Set your SalonLive password using this one-time link: ${generatedLink}`)}`"
          target="_blank"
          color="neutral"
          variant="outline"
          size="sm"
          class="min-h-11"
          icon="i-lucide-share-2"
        >
          Share via WhatsApp
        </UButton>
      </div>
    </section>

    <!-- Add Staff Card -->
    <section
      v-if="showForm"
      class="rounded-2xl border-2 border-[#203D32] bg-white p-4 shadow-sm sm:p-5"
    >
      <div class="mb-4 flex items-center justify-between">
        <h2 class="text-base font-bold">Add Staff Member</h2>
        <button
          type="button"
          class="touch-target rounded-lg px-2 text-sm text-[#52605A]"
          @click="showForm = false"
        >
          Cancel
        </button>
      </div>

      <form class="grid grid-cols-1 gap-4 sm:grid-cols-2" @submit.prevent="createEmployee">
        <div>
          <label for="emp-name" class="mb-1 block text-xs font-semibold text-[#52605A]">
            Display Name
          </label>
          <UInput id="emp-name" v-model="displayName" placeholder="e.g. Aarav" size="lg" required />
        </div>
        <div>
          <label for="emp-id" class="mb-1 block text-xs font-semibold text-[#52605A]">
            Login ID (Email or Phone Handle)
          </label>
          <UInput
            id="emp-id"
            v-model="identifier"
            placeholder="e.g. aarav@mysalon.in"
            size="lg"
            required
          />
        </div>
        <div class="sm:col-span-2 flex justify-end">
          <UButton type="submit" color="primary" :loading="saving" class="min-h-11 px-6">
            Create &amp; Generate Invite Link
          </UButton>
        </div>
      </form>
    </section>

    <AppStateSkeleton v-if="loading" :lines="4" />

    <AppEmptyState
      v-else-if="employeesList.length === 0"
      icon="i-lucide-users"
      title="No staff members yet"
      description="Add your stylists or barbers so they can log completed services and check their daily earnings."
      action-label="Add First Staff Member"
      @action="showForm = true"
    />

    <div v-else class="space-y-2.5">
      <div
        v-for="emp in employeesList"
        :key="emp.id"
        class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4"
        :class="{ 'opacity-65': !emp.active }"
      >
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <p class="font-bold text-[#17251F]">{{ emp.displayName }}</p>
            <span
              class="rounded-full px-2.5 py-0.5 text-xs font-semibold"
              :class="
                emp.active
                  ? 'bg-[#E6F6EE] text-[#146B43]'
                  : 'bg-slate-200 text-slate-700'
              "
            >
              {{ emp.active ? 'Active' : 'Deactivated' }}
            </span>
            <span
              v-if="emp.active && !emp.hasPasswordSet"
              class="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900"
            >
              Invite Pending
            </span>
          </div>
          <p class="mt-1 text-xs text-[#52605A]">Login ID: {{ emp.identifier }}</p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <UButton
            v-if="emp.active"
            color="neutral"
            variant="outline"
            size="sm"
            class="min-h-11"
            icon="i-lucide-key-round"
            @click="createResetLink(emp)"
          >
            Reset Link
          </UButton>
          <UButton
            :color="emp.active ? 'neutral' : 'primary'"
            variant="soft"
            size="sm"
            class="min-h-11"
            @click="toggleActive(emp)"
          >
            {{ emp.active ? 'Deactivate' : 'Reactivate' }}
          </UButton>
        </div>
      </div>
    </div>
  </div>
</template>
