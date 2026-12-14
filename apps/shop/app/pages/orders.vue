<script setup lang="ts">
import { formatInrFromPaise, type PublicPickupOrderDto } from '@salonlive/shared';

const route = useRoute();
const config = useRuntimeConfig();

const orderCode = ref(String(route.query.code ?? '').trim().toUpperCase());
const phoneLast4 = ref(String(route.query.last4 ?? '').trim());
const loading = ref(false);
const errorMessage = ref('');
const order = ref<PublicPickupOrderDto | null>(null);

useHead({ title: 'Track Pickup Order — SalonLive Shop' });

function extractError(err: unknown): string {
  if (typeof err === 'object' && err !== null) {
    const rec = err as { data?: { detail?: string; title?: string }; message?: string };
    if (rec.data?.detail) return rec.data.detail;
    if (rec.data?.title) return rec.data.title;
    if (rec.message) return rec.message;
  }
  return 'Order not found. Double-check your pickup code and last 4 mobile digits.';
}

async function lookupOrder() {
  errorMessage.value = '';
  const codeClean = orderCode.value.trim().toUpperCase();
  const last4Clean = phoneLast4.value.replace(/\D/g, '').slice(-4);

  if (codeClean.length < 4) {
    errorMessage.value = 'Enter your pickup code (for example RM-7K4M2).';
    return;
  }
  if (!/^\d{4}$/.test(last4Clean)) {
    errorMessage.value = 'Enter the last 4 digits of the mobile number used for your reservation.';
    return;
  }

  loading.value = true;
  try {
    order.value = await $fetch<PublicPickupOrderDto>(
      `${config.public.apiBase}/public/shop/orders/lookup`,
      {
        query: { orderCode: codeClean, phoneLast4: last4Clean },
      },
    );
  } catch (err) {
    order.value = null;
    errorMessage.value = extractError(err);
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  if (orderCode.value.length >= 4 && /^\d{4}$/.test(phoneLast4.value)) {
    void lookupOrder();
  }
});

function statusBanner(status: PublicPickupOrderDto['status']) {
  switch (status) {
    case 'CONFIRMED':
      return {
        title: 'Reserved & Kept Aside at Salon',
        desc: 'The salon has locked this item for you. Pay cash when you pick it up.',
        cls: 'bg-[#FEF4E6] text-[#9A5B13]',
      };
    case 'READY':
      return {
        title: 'Ready at the Counter!',
        desc: 'Your product is packed and ready — show your pickup code when walking in.',
        cls: 'bg-[#E6F6EE] text-[#146B43]',
      };
    case 'PICKED_UP':
      return {
        title: 'Picked Up & Completed',
        desc: 'Thank you for shopping locally!',
        cls: 'bg-[#EFECE4] text-[#17251F]',
      };
    case 'CANCELLED':
      return {
        title: 'Order Cancelled',
        desc: order.value?.cancelReason ?? 'This pickup hold was cancelled.',
        cls: 'bg-slate-200 text-slate-700',
      };
    case 'EXPIRED':
      return {
        title: 'Pickup Hold Expired',
        desc: 'The 24-hour hold expired and stock was returned to the shelf.',
        cls: 'bg-slate-200 text-slate-700',
      };
  }
}

function areaText(loc: PublicPickupOrderDto['location']): string {
  return [loc.areaName, loc.city, loc.pincode].filter(Boolean).join(' • ');
}
</script>

<template>
  <div class="mx-auto max-w-lg space-y-5">
    <div>
      <h1 class="text-2xl font-extrabold text-[#17251F]">Track My Pickup Order</h1>
      <p class="text-sm text-[#52605A]">
        Enter your pickup code and the last 4 digits of your phone number.
      </p>
    </div>

    <form
      class="space-y-3 rounded-3xl border border-[#E4E0D6] bg-white p-5"
      @submit.prevent="lookupOrder"
    >
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label for="lookup-code" class="mb-1 block text-xs font-semibold text-[#52605A]">
            Pickup Code
          </label>
          <UInput
            id="lookup-code"
            v-model="orderCode"
            placeholder="e.g. RM-7K4M2"
            size="lg"
            required
          />
        </div>
        <div>
          <label for="lookup-last4" class="mb-1 block text-xs font-semibold text-[#52605A]">
            Last 4 Digits of Mobile
          </label>
          <UInput
            id="lookup-last4"
            v-model="phoneLast4"
            placeholder="3210"
            maxlength="4"
            inputmode="numeric"
            size="lg"
            required
          />
        </div>
      </div>

      <UButton type="submit" color="primary" block class="min-h-12 font-bold" :loading="loading">
        Check Order Status
      </UButton>
    </form>

    <div
      v-if="errorMessage"
      class="rounded-2xl border border-[#F2C6C6] bg-[#FDECEC] p-4 text-xs font-semibold text-[#991B1B]"
      role="alert"
    >
      {{ errorMessage }}
    </div>

    <section
      v-if="order"
      class="space-y-4 rounded-3xl border border-[#E4E0D6] bg-white p-5 shadow-xs"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span
          class="rounded-xl bg-[#203D32] px-3 py-1.5 text-base font-extrabold tracking-widest text-white tabular-nums"
        >
          {{ order.orderCode }}
        </span>
        <span class="rounded-full px-3 py-1 text-xs font-bold" :class="statusBanner(order.status).cls">
          {{ statusBanner(order.status).title }}
        </span>
      </div>

      <p class="text-xs text-[#52605A]">{{ statusBanner(order.status).desc }}</p>

      <div class="rounded-2xl bg-[#F7F6F2] p-3.5 text-xs">
        <p class="font-bold text-[#17251F]">{{ order.location.displayName }}</p>
        <p v-if="areaText(order.location)" class="mt-0.5 text-[#52605A]">
          {{ areaText(order.location) }}
        </p>
        <p v-if="order.location.addressLine" class="mt-0.5 text-[#52605A]">
          {{ order.location.addressLine }}
        </p>
      </div>

      <ul class="space-y-1.5 border-t border-[#EFECE4] pt-3 text-sm">
        <li
          v-for="item in order.items"
          :key="item.id"
          class="flex items-center justify-between gap-2"
        >
          <span class="text-[#17251F]">
            <span class="font-bold tabular-nums">{{ item.quantity }}×</span>
            {{ item.productNameSnapshot }}
          </span>
          <span class="font-semibold tabular-nums text-[#52605A]">
            {{ formatInrFromPaise(item.lineTotalPaise) }}
          </span>
        </li>
      </ul>

      <div class="flex items-center justify-between border-t border-[#EFECE4] pt-3 text-base font-extrabold text-[#17251F]">
        <span>Pay Cash at Shop ({{ order.pickupSlotLabel }})</span>
        <span class="tabular-nums text-[#203D32]">{{ formatInrFromPaise(order.totalPaise) }}</span>
      </div>

      <div class="flex flex-wrap gap-2">
        <UButton :to="`/s/${order.location.slug}`" color="neutral" variant="outline" class="min-h-11">
          Visit Salon Shop
        </UButton>
        <UButton to="/" color="primary" variant="soft" class="min-h-11">
          Browse More Products
        </UButton>
      </div>
    </section>
  </div>
</template>
