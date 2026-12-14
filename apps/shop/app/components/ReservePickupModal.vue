<script setup lang="ts">
import {
  formatInrFromPaise,
  type PublicPickupOrderDto,
  type PublicShopSalonSummary,
} from '@salonlive/shared';

export interface ReservableProductItem {
  id: string;
  name: string;
  brand: string | null;
  category: string;
  description: string | null;
  imageUrl: string | null;
  pricePaise: number;
  availableQty: number;
  inStock: boolean;
  salon: Pick<
    PublicShopSalonSummary,
    'slug' | 'displayName' | 'city' | 'areaName' | 'pincode' | 'addressLine' | 'isOpen' | 'crowdLevel'
  >;
}

const props = defineProps<{
  product: ReservableProductItem | null;
}>();

const emit = defineEmits<{
  close: [];
  reserved: [order: PublicPickupOrderDto];
}>();

const config = useRuntimeConfig();

const quantity = ref(1);
const customerName = ref('');
const customerPhone = ref('');
const pickupSlotLabel = ref('Today');
const submitting = ref(false);
const errorMessage = ref('');
const confirmedOrder = ref<PublicPickupOrderDto | null>(null);
const idempotencyKey = ref('');

const SLOT_OPTIONS = ['Today', 'Today Evening', 'Tomorrow Morning', 'Tomorrow'];

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `shop-${crypto.randomUUID()}`;
  }
  return `shop-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

watch(
  () => props.product?.id,
  () => {
    quantity.value = 1;
    errorMessage.value = '';
    confirmedOrder.value = null;
    idempotencyKey.value = createIdempotencyKey();
  },
  { immediate: true },
);

const maxQty = computed(() => {
  if (!props.product) return 1;
  return Math.max(1, Math.min(20, props.product.availableQty));
});

const totalPaise = computed(() => {
  if (!props.product) return 0;
  return props.product.pricePaise * quantity.value;
});

function changeQty(delta: number) {
  const next = quantity.value + delta;
  if (next < 1 || next > maxQty.value) return;
  quantity.value = next;
  // Reset key if user explicitly changes quantity
  idempotencyKey.value = createIdempotencyKey();
}

function extractApiError(err: unknown): string {
  if (typeof err === 'object' && err !== null) {
    const rec = err as { data?: { detail?: string; title?: string }; message?: string };
    if (rec.data?.detail) return rec.data.detail;
    if (rec.data?.title) return rec.data.title;
    if (rec.message) return rec.message;
  }
  return 'Could not confirm reservation. Please try again.';
}

async function submitReservation() {
  if (!props.product || submitting.value) return;
  errorMessage.value = '';

  const nameClean = customerName.value.trim();
  const phoneClean = customerPhone.value.trim();
  if (nameClean.length < 2) {
    errorMessage.value = 'Please enter your name.';
    return;
  }
  if (phoneClean.replace(/\D/g, '').length < 8) {
    errorMessage.value = 'Please enter a valid 10-digit mobile number.';
    return;
  }

  submitting.value = true;
  try {
    const order = await $fetch<PublicPickupOrderDto>(
      `${config.public.apiBase}/public/shop/orders`,
      {
        method: 'POST',
        body: {
          locationSlug: props.product.salon.slug,
          customerName: nameClean,
          customerPhone: phoneClean,
          pickupSlotLabel: pickupSlotLabel.value,
          idempotencyKey: idempotencyKey.value,
          items: [{ productId: props.product.id, quantity: quantity.value }],
        },
      },
    );
    confirmedOrder.value = order;
    emit('reserved', order);
  } catch (err) {
    errorMessage.value = extractApiError(err);
  } finally {
    submitting.value = false;
  }
}

function areaText(loc: ReservableProductItem['salon'] | PublicPickupOrderDto['location']): string {
  return [loc.areaName, loc.city, loc.pincode].filter(Boolean).join(' • ');
}
</script>

<template>
  <div
    v-if="product"
    class="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="reserve-modal-title"
  >
    <div
      class="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[#E4E0D6] bg-white p-5 shadow-2xl sm:rounded-3xl"
    >
      <!-- Confirmation State -->
      <template v-if="confirmedOrder">
        <div class="text-center">
          <div
            class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E6F6EE] text-[#146B43]"
          >
            <UIcon name="i-lucide-check-circle-2" class="h-7 w-7" />
          </div>
          <h2 id="reserve-modal-title" class="mt-3 text-xl font-extrabold text-[#17251F]">
            Held for Shop Pickup!
          </h2>
          <p class="mt-1 text-xs text-[#52605A]">
            Show this pickup code at the salon counter. Pay cash when you collect.
          </p>

          <div
            class="mt-4 rounded-2xl border-2 border-[#203D32] bg-[#F7F6F2] px-4 py-4"
          >
            <p class="text-[11px] font-semibold uppercase tracking-wider text-[#52605A]">
              Pickup Code
            </p>
            <p class="mt-1 text-3xl font-black tracking-widest text-[#203D32] tabular-nums">
              {{ confirmedOrder.orderCode }}
            </p>
            <p class="mt-2 text-xs font-semibold text-[#17251F] tabular-nums">
              Pay Cash at Shop: {{ formatInrFromPaise(confirmedOrder.totalPaise) }} •
              {{ confirmedOrder.pickupSlotLabel }}
            </p>
          </div>

          <div class="mt-4 space-y-1 rounded-2xl border border-[#E4E0D6] bg-white p-3.5 text-left text-xs">
            <p class="font-bold text-[#17251F]">{{ confirmedOrder.location.displayName }}</p>
            <p v-if="areaText(confirmedOrder.location)" class="text-[#52605A]">
              {{ areaText(confirmedOrder.location) }}
            </p>
            <p v-if="confirmedOrder.location.addressLine" class="text-[#52605A]">
              {{ confirmedOrder.location.addressLine }}
            </p>
          </div>

          <div class="mt-5 flex flex-col gap-2 sm:flex-row">
            <NuxtLink
              :to="`/orders?code=${encodeURIComponent(confirmedOrder.orderCode)}&last4=${encodeURIComponent(confirmedOrder.phoneLast4)}`"
              class="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-[#E4E0D6] bg-white px-4 text-sm font-bold text-[#17251F] hover:bg-[#EFECE4]"
              @click="emit('close')"
            >
              <UIcon name="i-lucide-ticket" class="h-4 w-4" />
              <span>Track Order</span>
            </NuxtLink>
            <UButton
              color="primary"
              class="min-h-12 flex-1 justify-center"
              @click="emit('close')"
            >
              Done
            </UButton>
          </div>
        </div>
      </template>

      <!-- Reservation Form State -->
      <template v-else>
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-start gap-3">
            <div
              class="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#E4E0D6] bg-[#F7F6F2]"
            >
              <img
                v-if="product.imageUrl"
                :src="product.imageUrl"
                :alt="product.name"
                class="h-full w-full object-cover"
              >
              <UIcon v-else name="i-lucide-package" class="h-6 w-6 text-[#203D32]" />
            </div>
            <div class="min-w-0">
              <p class="text-[11px] font-semibold uppercase tracking-wide text-[#52605A]">
                {{ product.salon.displayName }}
              </p>
              <h2 id="reserve-modal-title" class="text-base font-bold text-[#17251F]">
                {{ product.name }}
              </h2>
              <p class="mt-0.5 text-sm font-extrabold tabular-nums text-[#203D32]">
                {{ formatInrFromPaise(product.pricePaise) }}
                <span class="ml-1 text-xs font-medium text-[#52605A]">
                  ({{ product.availableQty }} left)
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            class="touch-target rounded-xl px-2 text-xs font-semibold text-[#52605A] hover:bg-[#EFECE4]"
            aria-label="Close reservation sheet"
            @click="emit('close')"
          >
            Close
          </button>
        </div>

        <p v-if="product.description" class="mt-3 text-xs leading-relaxed text-[#52605A]">
          {{ product.description }}
        </p>

        <div
          v-if="errorMessage"
          class="mt-3 rounded-xl border border-[#F2C6C6] bg-[#FDECEC] p-3 text-xs font-semibold text-[#991B1B]"
          role="alert"
        >
          {{ errorMessage }}
        </div>

        <form class="mt-4 space-y-4" @submit.prevent="submitReservation">
          <!-- Quantity Stepper -->
          <div class="flex items-center justify-between rounded-2xl bg-[#F7F6F2] px-3.5 py-2.5">
            <div>
              <p class="text-xs font-bold text-[#17251F]">Quantity</p>
              <p class="text-[11px] text-[#52605A]">Pay cash at shop on pickup</p>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4E0D6] bg-white text-lg font-bold text-[#17251F] disabled:opacity-40"
                aria-label="Decrease quantity"
                :disabled="quantity <= 1 || submitting"
                @click="changeQty(-1)"
              >
                -
              </button>
              <span class="min-w-8 text-center text-base font-extrabold tabular-nums">
                {{ quantity }}
              </span>
              <button
                type="button"
                class="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4E0D6] bg-white text-lg font-bold text-[#17251F] disabled:opacity-40"
                aria-label="Increase quantity"
                :disabled="quantity >= maxQty || submitting"
                @click="changeQty(1)"
              >
                +
              </button>
            </div>
          </div>

          <div class="grid gap-3 sm:grid-cols-2">
            <div>
              <label for="res-name" class="mb-1 block text-xs font-semibold text-[#52605A]">
                Your Name
              </label>
              <UInput
                id="res-name"
                v-model="customerName"
                placeholder="e.g. Riya Patel"
                size="lg"
                required
              />
            </div>
            <div>
              <label for="res-phone" class="mb-1 block text-xs font-semibold text-[#52605A]">
                Mobile Number
              </label>
              <UInput
                id="res-phone"
                v-model="customerPhone"
                type="tel"
                placeholder="9876543210"
                size="lg"
                required
              />
            </div>
          </div>

          <div>
            <p class="mb-1.5 text-xs font-semibold text-[#52605A]">When will you pick up?</p>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="slot in SLOT_OPTIONS"
                :key="slot"
                type="button"
                class="min-h-10 rounded-full px-3 text-xs font-semibold transition-colors"
                :class="
                  pickupSlotLabel === slot
                    ? 'bg-[#203D32] text-white'
                    : 'bg-[#EFECE4] text-[#52605A] hover:text-[#17251F]'
                "
                @click="pickupSlotLabel = slot"
              >
                {{ slot }}
              </button>
            </div>
          </div>

          <div class="rounded-2xl border border-[#E4E0D6] bg-[#F7F6F2] p-3 text-xs text-[#52605A]">
            <div class="flex items-center justify-between text-sm font-extrabold text-[#17251F]">
              <span>Total to Pay at Shop</span>
              <span class="tabular-nums text-[#203D32]">{{ formatInrFromPaise(totalPaise) }}</span>
            </div>
            <p v-if="areaText(product.salon)" class="mt-1">
              Pickup at {{ product.salon.displayName }} ({{ areaText(product.salon) }})
            </p>
          </div>

          <UButton
            type="submit"
            color="primary"
            block
            class="min-h-12 text-sm font-bold"
            icon="i-lucide-lock"
            :loading="submitting"
            :disabled="!product.inStock"
          >
            Confirm Pickup Hold • {{ formatInrFromPaise(totalPaise) }}
          </UButton>
        </form>
      </template>
    </div>
  </div>
</template>
