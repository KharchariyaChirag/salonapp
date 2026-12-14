<script setup lang="ts">
import {
  formatInrFromPaise,
  type AdminOrdersListResponse,
  type AdminPickupOrderDto,
  type PickupOrderAction,
} from '@salonlive/shared';
import { extractErrorMessage } from '~/composables/useApi';

definePageMeta({
  layout: 'admin',
  middleware: ['auth'],
});

const { apiFetch } = useApi();

type StatusFilter = 'ACTIVE' | 'CONFIRMED' | 'READY' | 'PICKED_UP' | 'CANCELLED' | 'EXPIRED' | 'ALL';

const STATUS_TABS: { value: StatusFilter; label: string }[] = [
  { value: 'ACTIVE', label: 'Active Holds' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'READY', label: 'Ready' },
  { value: 'PICKED_UP', label: 'Picked Up' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'EXPIRED', label: 'Expired' },
];

const loading = ref(true);
const updatingId = ref<string | null>(null);
const releasingExpired = ref(false);
const errorMessage = ref('');
const successMessage = ref('');
const statusFilter = ref<StatusFilter>('ACTIVE');
const search = ref('');
const ordersData = ref<AdminOrdersListResponse | null>(null);

const cancelTarget = ref<AdminPickupOrderDto | null>(null);
const cancelReason = ref('Customer did not collect item');

async function loadOrders() {
  loading.value = true;
  errorMessage.value = '';
  try {
    ordersData.value = await apiFetch<AdminOrdersListResponse>('/orders', {
      query: {
        status: statusFilter.value,
        search: search.value.trim() || undefined,
        limit: 50,
      },
    });
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not load pickup orders.');
  } finally {
    loading.value = false;
  }
}

onMounted(() => void loadOrders());

function statusBadgeStyle(status: AdminPickupOrderDto['status']) {
  switch (status) {
    case 'CONFIRMED':
      return { label: 'Confirmed • Keep Aside', cls: 'bg-[#FEF4E6] text-[#9A5B13]' };
    case 'READY':
      return { label: 'Ready at Counter', cls: 'bg-[#E6F6EE] text-[#146B43]' };
    case 'PICKED_UP':
      return { label: 'Cash Paid & Picked Up', cls: 'bg-[#EFECE4] text-[#17251F]' };
    case 'CANCELLED':
      return { label: 'Cancelled • Stock Restored', cls: 'bg-slate-200 text-slate-700' };
    case 'EXPIRED':
      return { label: 'Expired • Stock Released', cls: 'bg-slate-200 text-slate-700' };
  }
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function whatsappUrl(order: AdminPickupOrderDto): string {
  const digits = order.customerPhone.replace(/\D/g, '');
  const phone = digits.length === 10 ? `91${digits}` : digits;
  const text = encodeURIComponent(
    `Hi ${order.customerName}, your pickup order ${order.orderCode} (${formatInrFromPaise(order.totalPaise)}, Pay Cash at Shop) is held for you at our salon.`,
  );
  return `https://wa.me/${phone}?text=${text}`;
}

async function performOrderAction(order: AdminPickupOrderDto, action: PickupOrderAction, reason?: string) {
  if (updatingId.value === order.id) return;
  updatingId.value = order.id;
  errorMessage.value = '';
  successMessage.value = '';
  try {
    await apiFetch(`/orders/${order.id}`, {
      method: 'PATCH',
      body: {
        version: order.version,
        action,
        ...(reason ? { reason } : {}),
      },
    });
    if (action === 'MARK_READY') {
      successMessage.value = `Order ${order.orderCode} marked Ready at counter.`;
    } else if (action === 'COMPLETE_PICKUP') {
      successMessage.value = `Order ${order.orderCode} completed — cash collected at shop.`;
    } else {
      successMessage.value = `Order ${order.orderCode} cancelled — reserved stock returned to shelf.`;
    }
    cancelTarget.value = null;
    await loadOrders();
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Order changed elsewhere. Refreshing list.');
    await loadOrders();
  } finally {
    updatingId.value = null;
  }
}

function openCancelPrompt(order: AdminPickupOrderDto) {
  cancelTarget.value = order;
  cancelReason.value = 'Customer requested cancellation';
}

async function confirmCancel() {
  if (!cancelTarget.value) return;
  if (cancelReason.value.trim().length < 3) {
    errorMessage.value = 'Please enter a short reason (at least 3 characters).';
    return;
  }
  await performOrderAction(cancelTarget.value, 'CANCEL', cancelReason.value.trim());
}

async function releaseExpired() {
  releasingExpired.value = true;
  errorMessage.value = '';
  successMessage.value = '';
  try {
    const res = await apiFetch<{ releasedCount: number; releasedOrderCodes: string[] }>(
      '/orders/release-expired',
      { method: 'POST', body: {} },
    );
    successMessage.value =
      res.releasedCount > 0
        ? `Released ${res.releasedCount} expired hold(s) back to shelf: ${res.releasedOrderCodes.join(', ')}.`
        : 'No expired pickup holds pending release.';
    await loadOrders();
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not release expired holds.');
  } finally {
    releasingExpired.value = false;
  }
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold text-[#17251F]">Pickup Orders</h1>
        <p class="text-sm text-[#52605A]">
          Items below are reserved for customers paying cash at the counter — keep them aside.
        </p>
      </div>

      <UButton
        v-if="ordersData && ordersData.counts.expiredPendingCount > 0"
        color="warning"
        variant="outline"
        class="min-h-11"
        icon="i-lucide-rotate-ccw"
        :loading="releasingExpired"
        @click="releaseExpired"
      >
        Release {{ ordersData.counts.expiredPendingCount }} Expired Hold(s)
      </UButton>
    </div>

    <!-- Active Hold Summary Strip -->
    <div
      v-if="ordersData"
      class="grid grid-cols-2 gap-3 sm:grid-cols-4"
    >
      <div class="rounded-2xl border border-[#E4E0D6] bg-white p-3.5">
        <p class="text-xs font-medium text-[#52605A]">Active Holds</p>
        <p class="mt-1 text-2xl font-bold tabular-nums text-[#9A5B13]">
          {{ ordersData.counts.activeHoldCount }}
        </p>
      </div>
      <div class="rounded-2xl border border-[#E4E0D6] bg-white p-3.5">
        <p class="text-xs font-medium text-[#52605A]">New Confirmed</p>
        <p class="mt-1 text-2xl font-bold tabular-nums text-[#17251F]">
          {{ ordersData.counts.confirmedCount }}
        </p>
      </div>
      <div class="rounded-2xl border border-[#E4E0D6] bg-white p-3.5">
        <p class="text-xs font-medium text-[#52605A]">Ready at Counter</p>
        <p class="mt-1 text-2xl font-bold tabular-nums text-[#146B43]">
          {{ ordersData.counts.readyCount }}
        </p>
      </div>
      <div class="rounded-2xl border border-[#E4E0D6] bg-white p-3.5">
        <p class="text-xs font-medium text-[#52605A]">Past 24h Hold</p>
        <p class="mt-1 text-2xl font-bold tabular-nums text-[#52605A]">
          {{ ordersData.counts.expiredPendingCount }}
        </p>
      </div>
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

    <!-- Cancel Reason Confirmation Sheet -->
    <section
      v-if="cancelTarget"
      class="rounded-2xl border-2 border-[#C42B2B] bg-white p-4 shadow-sm"
    >
      <h2 class="text-base font-bold text-[#17251F]">
        Cancel Order {{ cancelTarget.orderCode }} ({{ cancelTarget.customerName }})?
      </h2>
      <p class="mt-1 text-xs text-[#52605A]">
        All reserved quantities in this order will return immediately to your shelf stock.
      </p>
      <div class="mt-3">
        <label for="cancel-reason" class="mb-1 block text-xs font-semibold text-[#52605A]">
          Reason
        </label>
        <UInput id="cancel-reason" v-model="cancelReason" size="lg" />
      </div>
      <div class="mt-3 flex flex-wrap justify-end gap-2">
        <UButton color="neutral" variant="outline" class="min-h-11" @click="cancelTarget = null">
          Keep Order
        </UButton>
        <UButton
          color="error"
          class="min-h-11"
          :loading="updatingId === cancelTarget.id"
          @click="confirmCancel"
        >
          Cancel &amp; Restore Stock
        </UButton>
      </div>
    </section>

    <!-- Search & Filter Tabs -->
    <div class="flex flex-wrap items-center gap-2">
      <UInput
        v-model="search"
        placeholder="Search pickup code, customer name, or phone..."
        icon="i-lucide-search"
        size="lg"
        class="min-w-0 flex-1"
        @keyup.enter="loadOrders"
      />
      <UButton color="neutral" variant="outline" class="min-h-11" @click="loadOrders">
        Search
      </UButton>
    </div>

    <div class="flex flex-wrap gap-1.5">
      <button
        v-for="tab in STATUS_TABS"
        :key="tab.value"
        type="button"
        class="min-h-10 rounded-full px-3.5 text-xs font-semibold transition-colors"
        :class="
          statusFilter === tab.value
            ? 'bg-[#203D32] text-white'
            : 'bg-[#EFECE4] text-[#52605A] hover:text-[#17251F]'
        "
        @click="statusFilter = tab.value; loadOrders()"
      >
        {{ tab.label }}
      </button>
    </div>

    <AppStateSkeleton v-if="loading" :lines="4" />

    <AppEmptyState
      v-else-if="!ordersData || ordersData.items.length === 0"
      icon="i-lucide-package-check"
      title="No pickup orders in this view"
      description="When customers reserve products for Pay-at-Shop pickup, their codes and reserved items appear here."
    />

    <div v-else class="space-y-3">
      <article
        v-for="ord in ordersData.items"
        :key="ord.id"
        class="rounded-2xl border border-[#E4E0D6] bg-white p-4"
      >
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <span
                class="rounded-lg bg-[#203D32] px-2.5 py-1 text-sm font-extrabold tracking-wide text-white tabular-nums"
              >
                {{ ord.orderCode }}
              </span>
              <span
                class="rounded-full px-2.5 py-1 text-xs font-bold"
                :class="statusBadgeStyle(ord.status).cls"
              >
                {{ statusBadgeStyle(ord.status).label }}
              </span>
              <span
                v-if="ord.isExpiredPending"
                class="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800"
              >
                Past 24h Hold
              </span>
            </div>
            <p class="mt-2 text-base font-bold text-[#17251F]">{{ ord.customerName }}</p>
            <p class="text-xs text-[#52605A] tabular-nums">
              {{ ord.customerPhone }} • Pickup: {{ ord.pickupSlotLabel }} • Placed {{ formatDateTime(ord.createdAtUtc) }}
            </p>
          </div>

          <div class="text-left sm:text-right">
            <p class="text-xs font-medium text-[#52605A]">Pay Cash at Shop</p>
            <p class="text-xl font-extrabold tabular-nums text-[#203D32]">
              {{ formatInrFromPaise(ord.totalPaise) }}
            </p>
          </div>
        </div>

        <!-- Reserved Items List -->
        <ul class="mt-3 space-y-1.5 rounded-xl bg-[#F7F6F2] p-3 text-sm">
          <li
            v-for="item in ord.items"
            :key="item.id"
            class="flex items-center justify-between gap-2"
          >
            <span class="font-medium text-[#17251F]">
              <span class="font-bold tabular-nums">{{ item.quantity }}×</span> {{ item.productNameSnapshot }}
            </span>
            <span class="font-semibold tabular-nums text-[#52605A]">
              {{ formatInrFromPaise(item.lineTotalPaise) }}
            </span>
          </li>
        </ul>

        <p v-if="ord.cancelReason" class="mt-2 text-xs text-[#52605A]">
          Note: {{ ord.cancelReason }}
        </p>

        <!-- Actions & Quick Contact -->
        <div class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE4] pt-3">
          <div class="flex flex-wrap items-center gap-2">
            <a
              :href="`tel:${ord.customerPhone}`"
              class="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#E4E0D6] px-3 text-xs font-semibold text-[#17251F] hover:bg-[#EFECE4]"
            >
              <UIcon name="i-lucide-phone" class="h-4 w-4" />
              Call
            </a>
            <a
              :href="whatsappUrl(ord)"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#E4E0D6] px-3 text-xs font-semibold text-[#146B43] hover:bg-[#E6F6EE]"
            >
              <UIcon name="i-lucide-message-circle" class="h-4 w-4" />
              WhatsApp
            </a>
          </div>

          <div
            v-if="ord.status === 'CONFIRMED' || ord.status === 'READY'"
            class="flex flex-wrap items-center gap-2"
          >
            <UButton
              v-if="ord.status === 'CONFIRMED'"
              color="neutral"
              variant="outline"
              class="min-h-11"
              :loading="updatingId === ord.id"
              @click="performOrderAction(ord, 'MARK_READY')"
            >
              Mark Ready
            </UButton>
            <UButton
              color="primary"
              class="min-h-11"
              icon="i-lucide-check"
              :loading="updatingId === ord.id"
              @click="performOrderAction(ord, 'COMPLETE_PICKUP')"
            >
              Cash Paid &amp; Picked Up
            </UButton>
            <UButton
              color="neutral"
              variant="ghost"
              class="min-h-11 text-[#C42B2B]"
              :disabled="updatingId === ord.id"
              @click="openCancelPrompt(ord)"
            >
              Cancel &amp; Release
            </UButton>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>
