<script setup lang="ts">
import {
  formatInrFromPaise,
  getBusinessLocalDate,
  type AdminDailyReportDto,
  type AdminOrdersListResponse,
  type AdminTrafficViewDto,
  type BusinessSummaryDto,
} from '@salonlive/shared';
import { extractErrorMessage } from '~/composables/useApi';

definePageMeta({
  layout: 'admin',
  middleware: ['auth'],
});

const { apiFetch } = useApi();

const selectedDate = ref(getBusinessLocalDate(new Date(), 'Asia/Kolkata'));
const loading = ref(true);
const errorMessage = ref('');
const successMessage = ref('');
const summary = ref<BusinessSummaryDto | null>(null);
const report = ref<AdminDailyReportDto | null>(null);
const trafficView = ref<AdminTrafficViewDto | null>(null);
const activeOrders = ref<AdminOrdersListResponse | null>(null);

const showCloseConfirm = ref(false);
const closingDay = ref(false);

async function loadDashboard() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const [bizRes, repRes, ordersRes] = await Promise.all([
      apiFetch<BusinessSummaryDto>('/business'),
      apiFetch<AdminDailyReportDto>('/reports/daily', {
        query: { date: selectedDate.value, days: 7 },
      }),
      apiFetch<AdminOrdersListResponse>('/orders', {
        query: { status: 'ACTIVE', limit: 5 },
      }),
    ]);
    summary.value = bizRes;
    report.value = repRes;
    activeOrders.value = ordersRes;
    trafficView.value = await apiFetch<AdminTrafficViewDto>(
      `/locations/${bizRes.location.id}/traffic`,
    );
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not load salon dashboard.');
  } finally {
    loading.value = false;
  }
}

onMounted(() => void loadDashboard());

async function closeSelectedDay() {
  closingDay.value = true;
  errorMessage.value = '';
  successMessage.value = '';
  try {
    await apiFetch(`/days/${selectedDate.value}/close`, {
      method: 'POST',
      body: {},
    });
    showCloseConfirm.value = false;
    successMessage.value = `Closed ${selectedDate.value}. Staff edits for this day are now locked.`;
    await loadDashboard();
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not close business day.');
  } finally {
    closingDay.value = false;
  }
}

const checklist = computed(() => {
  const ob = summary.value?.onboarding;
  if (!ob) return [];
  return [
    {
      title: '1. Add salon services & prices',
      done: ob.servicesCount > 0,
      to: '/admin/services',
      action: ob.servicesCount > 0 ? `${ob.servicesCount} active` : 'Add services',
    },
    {
      title: '2. Add staff & share invite links',
      done: ob.employeesCount > 0,
      to: '/admin/employees',
      action: ob.employeesCount > 0 ? `${ob.employeesCount} active` : 'Add staff',
    },
    {
      title: '3. Set staff pay rates',
      done: ob.ratesCount > 0 && ob.missingRatePairsCount === 0,
      to: '/admin/rates',
      action:
        ob.missingRatePairsCount > 0
          ? `${ob.missingRatePairsCount} missing`
          : ob.ratesCount > 0
            ? 'All set'
            : 'Set rates',
    },
  ];
});

const setupComplete = computed(
  () => checklist.value.length > 0 && checklist.value.every((c) => c.done),
);
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold text-[#17251F]">
          {{ summary?.business.name ?? 'Salon Dashboard' }}
        </h1>
        <p class="text-sm text-[#52605A]">
          {{ summary?.location.name ?? 'Main Branch' }} • Daily totals &amp; staff earnings
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <UInput
          v-model="selectedDate"
          type="date"
          size="md"
          aria-label="Report date"
          @change="loadDashboard"
        />
        <UButton to="/admin/products" color="neutral" variant="outline" class="min-h-11" icon="i-lucide-shopping-bag">
          Products
        </UButton>
        <UButton to="/admin/entries" color="primary" class="min-h-11" icon="i-lucide-receipt-text">
          Entries
        </UButton>
      </div>
    </div>

    <AppStatusBanner
      v-if="successMessage"
      variant="info"
      title="Day Closed"
      :message="successMessage"
    />
    <AppStatusBanner
      v-if="errorMessage"
      variant="error"
      title="Unable to load dashboard"
      :message="errorMessage"
      retry-label="Retry"
      @retry="loadDashboard"
    />

    <AppStateSkeleton v-if="loading && !report" :lines="4" />

    <template v-else-if="report && summary">
      <!-- Reserved Pickup Stock Hold Alert Banner -->
      <section
        v-if="activeOrders && activeOrders.counts.activeHoldCount > 0"
        class="rounded-2xl border-2 border-[#C59B43] bg-[#FEF8EC] p-4"
        role="status"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="flex items-start gap-3">
            <div
              class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#C59B43] text-white"
            >
              <UIcon name="i-lucide-package-check" class="h-5 w-5" />
            </div>
            <div>
              <h2 class="text-sm font-bold text-[#17251F]">
                {{ activeOrders.counts.activeHoldCount }} Pickup Order(s) Held — Do Not Sell to Walk-Ins
              </h2>
              <p class="mt-0.5 text-xs text-[#52605A]">
                {{ activeOrders.counts.confirmedCount }} Confirmed •
                {{ activeOrders.counts.readyCount }} Ready at counter
                <template v-if="activeOrders.counts.expiredPendingCount > 0">
                  • {{ activeOrders.counts.expiredPendingCount }} past 24h expiry
                </template>
              </p>
              <div class="mt-2 flex flex-wrap gap-1.5">
                <span
                  v-for="ord in activeOrders.items"
                  :key="ord.id"
                  class="rounded-full border border-[#E4D3A9] bg-white px-2.5 py-0.5 text-xs font-semibold text-[#17251F] tabular-nums"
                >
                  {{ ord.orderCode }} • {{ ord.customerName }} ({{ formatInrFromPaise(ord.totalPaise) }})
                </span>
              </div>
            </div>
          </div>

          <UButton
            to="/admin/orders"
            color="primary"
            class="min-h-11"
            icon="i-lucide-arrow-right"
          >
            Manage Pickup Orders
          </UButton>
        </div>
      </section>

      <!-- Missing Rates Alert -->
      <AppStatusBanner
        v-if="summary.onboarding && summary.onboarding.missingRatePairsCount > 0"
        variant="warning"
        title="Some staff pay rates are missing"
        :message="`${summary.onboarding.missingRatePairsCount} staff-service rate(s) are not set yet. Staff cannot log services without an assigned rate.`"
        retry-label="Fix in Pay Rates"
        @retry="navigateTo('/admin/rates')"
      />

      <!-- 1-Tap Live Traffic Strip -->
      <section
        v-if="trafficView"
        class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4"
      >
        <div class="flex flex-wrap items-center gap-2.5">
          <span class="text-xs font-semibold uppercase tracking-wider text-[#52605A]">
            Live Status:
          </span>
          <AppTrafficBadge
            :level="trafficView.state.isOpen ? trafficView.state.crowdLevel : 'CLOSED'"
          />
          <span v-if="trafficView.state.isOpen" class="text-xs text-[#52605A] tabular-nums">
            {{ trafficView.publicPreview.availableCount }} Free •
            {{ trafficView.publicPreview.busyCount }} Busy
          </span>
        </div>
        <UButton
          to="/admin/traffic"
          color="primary"
          variant="soft"
          class="min-h-11"
          icon="i-lucide-radio"
        >
          Update Live Status
        </UButton>
      </section>

      <!-- Day Status & Safe Close Action -->
      <section
        class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4"
      >
        <div class="flex items-center gap-3">
          <span
            class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold"
            :class="
              report.isDayClosed
                ? 'bg-slate-200 text-slate-800'
                : 'bg-[#E6F6EE] text-[#146B43]'
            "
          >
            <UIcon
              :name="report.isDayClosed ? 'i-lucide-lock' : 'i-lucide-unlock'"
              class="h-3.5 w-3.5"
            />
            {{ report.isDayClosed ? `Closed (${report.date})` : `Open (${report.date})` }}
          </span>
          <span class="text-xs text-[#52605A]">
            {{
              report.isDayClosed
                ? 'Staff cannot edit entries for this date.'
                : 'Staff can log and edit their own entries.'
            }}
          </span>
        </div>

        <UButton
          v-if="!report.isDayClosed"
          color="neutral"
          variant="outline"
          class="min-h-11"
          icon="i-lucide-lock"
          @click="showCloseConfirm = true"
        >
          Close Day
        </UButton>
      </section>

      <!-- Safe Day Close Confirmation Card -->
      <section
        v-if="showCloseConfirm"
        class="rounded-2xl border-2 border-[#203D32] bg-white p-4 shadow-md sm:p-5"
      >
        <h2 class="text-base font-bold">Close {{ report.date }}?</h2>
        <p class="mt-1 text-sm text-[#52605A]">
          {{ report.servicesCount }} services •
          {{ formatInrFromPaise(report.totalRevenuePaise) }} service value •
          {{ formatInrFromPaise(report.totalEarningPaise) }} staff earnings due. Closing locks
          staff edits; admins can still make audited corrections with a reason.
        </p>
        <div class="mt-4 flex flex-wrap justify-end gap-2">
          <UButton color="neutral" variant="outline" class="min-h-11" @click="showCloseConfirm = false">
            Cancel
          </UButton>
          <UButton color="primary" :loading="closingDay" class="min-h-11" @click="closeSelectedDay">
            Confirm Close Day
          </UButton>
        </div>
      </section>

      <!-- KPI Cards -->
      <section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="rounded-2xl border border-[#E4E0D6] bg-white p-4">
          <p class="text-xs font-medium text-[#52605A]">Total Service Value</p>
          <p class="mt-1 text-2xl font-bold tabular-nums text-[#17251F]">
            {{ formatInrFromPaise(report.totalRevenuePaise) }}
          </p>
          <p class="mt-1 text-xs text-[#52605A]">Logged value (not cash box)</p>
        </div>
        <div class="rounded-2xl border border-[#E4E0D6] bg-white p-4">
          <p class="text-xs font-medium text-[#52605A]">Staff Earnings Due</p>
          <p class="mt-1 text-2xl font-bold tabular-nums text-[#203D32]">
            {{ formatInrFromPaise(report.totalEarningPaise) }}
          </p>
          <p class="mt-1 text-xs text-[#52605A]">Accrued (unpaid)</p>
        </div>
        <div class="rounded-2xl border border-[#E4E0D6] bg-white p-4">
          <p class="text-xs font-medium text-[#52605A]">After Staff Pay</p>
          <p class="mt-1 text-2xl font-bold tabular-nums text-[#17251F]">
            {{ formatInrFromPaise(report.remainingBeforeExpensesPaise) }}
          </p>
          <p class="mt-1 text-xs text-[#52605A]">Before rent &amp; expenses</p>
        </div>
        <div class="rounded-2xl border border-[#E4E0D6] bg-white p-4">
          <p class="text-xs font-medium text-[#52605A]">Services Done</p>
          <p class="mt-1 text-2xl font-bold tabular-nums text-[#17251F]">
            {{ report.servicesCount }}
          </p>
          <p class="mt-1 text-xs text-[#52605A]">{{ report.entriesCount }} entries</p>
        </div>
      </section>

      <!-- Per-Staff Breakdown -->
      <section class="rounded-2xl border border-[#E4E0D6] bg-white p-4 sm:p-5">
        <div class="mb-3 flex items-center justify-between">
          <h2 class="text-base font-bold">Earnings by Staff ({{ report.date }})</h2>
          <NuxtLink
            to="/admin/entries"
            class="text-xs font-semibold text-[#203D32] underline-offset-4 hover:underline"
          >
            Manage Entries →
          </NuxtLink>
        </div>

        <AppEmptyState
          v-if="report.byEmployee.length === 0"
          icon="i-lucide-receipt-text"
          title="No services logged for this date"
          description="Staff entries will appear here automatically as soon as services are logged."
          action-label="Add Entry for Staff"
          @action="navigateTo('/admin/entries')"
        />

        <div v-else class="divide-y divide-[#EFECE4]">
          <div
            v-for="row in report.byEmployee"
            :key="row.employeeId"
            class="flex flex-wrap items-center justify-between gap-2 py-3"
          >
            <div>
              <p class="font-semibold text-[#17251F]">{{ row.employeeName }}</p>
              <p class="text-xs text-[#52605A]">
                {{ row.servicesCount }} services • {{ row.entriesCount }} entries
              </p>
            </div>
            <div class="text-right tabular-nums">
              <p class="text-sm font-bold text-[#203D32]">
                Pay due: {{ formatInrFromPaise(row.totalEarningPaise) }}
              </p>
              <p class="text-xs text-[#52605A]">
                Value: {{ formatInrFromPaise(row.totalRevenuePaise) }}
              </p>
            </div>
          </div>
        </div>
      </section>

      <!-- Lazy-Loaded 7-Day Trend Chart -->
      <section class="rounded-2xl border border-[#E4E0D6] bg-white p-4 sm:p-5">
        <h2 class="mb-2 text-base font-bold">7-Day Service Value vs. Staff Pay</h2>
        <AdminDailyChart :series="report.dailySeries" />
      </section>

      <!-- Setup Checklist (compact if already complete) -->
      <section
        v-if="!setupComplete"
        class="rounded-2xl border border-[#E4E0D6] bg-white p-4 shadow-xs sm:p-5"
      >
        <h2 class="mb-3 text-base font-bold text-[#17251F]">Salon Setup Checklist</h2>
        <div class="space-y-2">
          <NuxtLink
            v-for="step in checklist"
            :key="step.title"
            :to="step.to"
            class="touch-target flex items-center justify-between gap-3 rounded-xl border p-3"
            :class="step.done ? 'border-[#1E8E5A]/30 bg-[#F4FBF7]' : 'border-[#E4E0D6]'"
          >
            <span class="text-sm font-semibold">{{ step.title }}</span>
            <span class="rounded-full bg-[#EFECE4] px-2.5 py-1 text-xs font-semibold">
              {{ step.action }}
            </span>
          </NuxtLink>
        </div>
      </section>
    </template>
  </div>
</template>
