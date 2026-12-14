<script setup lang="ts">
import {
  formatInrFromPaise,
  type PublicBrandingDto,
  type PublicLocationProductsResponse,
  type PublicProductDto,
  type PublicTrafficDto,
  type TrafficWsServerMessage,
} from '@salonlive/shared';
import type { ReservableProductItem } from '~/components/ReservePickupModal.vue';

const route = useRoute();
const config = useRuntimeConfig();
const slug = computed(() => String(route.params.slug ?? '').trim().toLowerCase());

const activeTab = ref<'products' | 'live'>(
  route.query.tab === 'live' ? 'live' : 'products',
);
const loading = ref(true);
const hydrated = ref(false);
const unavailable = ref(false);
const branding = ref<PublicBrandingDto | null>(null);
const traffic = ref<PublicTrafficDto | null>(null);
const productsResp = ref<PublicLocationProductsResponse | null>(null);
const isConnected = ref(false);
const nowMs = ref(Date.now());
const search = ref('');
const selectedCategory = ref('');
const selectedProduct = ref<ReservableProductItem | null>(null);
const copied = ref(false);

useHead(() => ({
  title: branding.value ? `${branding.value.displayName} — Shop & Live Track` : 'Salon Shop',
}));

let ws: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let reconnectAttempt = 0;
let unmounted = false;

function apiBase(): string {
  return import.meta.server
    ? `${config.apiProxyTarget}${config.public.apiBase}`
    : config.public.apiBase;
}

const isStale = computed(() => {
  if (!traffic.value) return false;
  const updatedMs = new Date(traffic.value.updatedAtUtc).getTime();
  return nowMs.value - updatedMs > traffic.value.staleAfterMinutes * 60_000;
});

function applySnapshot(next: PublicTrafficDto) {
  if (!traffic.value || next.version >= traffic.value.version) {
    traffic.value = next;
    unavailable.value = false;
  }
}

async function fetchStoreData() {
  if (!slug.value) return;
  try {
    const [brandRes, prodRes] = await Promise.all([
      $fetch<PublicBrandingDto>(
        `${apiBase()}/public/locations/${encodeURIComponent(slug.value)}/branding`,
      ),
      $fetch<PublicLocationProductsResponse>(
        `${apiBase()}/public/locations/${encodeURIComponent(slug.value)}/products`,
        {
          query: {
            limit: 50,
            category: selectedCategory.value || undefined,
            search: search.value.trim() || undefined,
          },
        },
      ),
    ]);
    branding.value = brandRes;
    productsResp.value = prodRes;
  } catch {
    if (!productsResp.value) {
      unavailable.value = true;
    }
  } finally {
    loading.value = false;
  }
}

async function fetchTrafficSnapshot() {
  if (!slug.value) return;
  try {
    const snap = await $fetch<PublicTrafficDto>(
      `${apiBase()}/public/locations/${encodeURIComponent(slug.value)}/traffic`,
    );
    applySnapshot(snap);
  } catch {
    // Non-blocking if location has no traffic state
  }
}

function scheduleReconnect() {
  if (unmounted || unavailable.value) return;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  const baseMs = Math.min(30_000, 1000 * 2 ** reconnectAttempt);
  reconnectAttempt = Math.min(reconnectAttempt + 1, 5);
  reconnectTimer = setTimeout(() => {
    connectWs();
  }, baseMs);
}

function connectWs() {
  if (unmounted || !import.meta.client || !slug.value) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  try {
    ws = new WebSocket(`${proto}//${window.location.host}${config.public.wsPath}`);
  } catch {
    isConnected.value = false;
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    isConnected.value = true;
    reconnectAttempt = 0;
    ws?.send(JSON.stringify({ type: 'subscribe', slug: slug.value }));
    void fetchTrafficSnapshot();
  };

  ws.onmessage = (event) => {
    try {
      const frame = JSON.parse(String(event.data)) as TrafficWsServerMessage;
      if (frame.type === 'subscribed' || frame.type === 'traffic_updated') {
        applySnapshot(frame.data);
      } else if (frame.type === 'location_unavailable') {
        unavailable.value = true;
        isConnected.value = false;
        ws?.close();
      }
    } catch {
      // Ignore malformed frame
    }
  };

  ws.onclose = () => {
    isConnected.value = false;
    scheduleReconnect();
  };

  ws.onerror = () => {
    isConnected.value = false;
  };
}

await Promise.all([fetchStoreData(), fetchTrafficSnapshot()]);

onMounted(() => {
  hydrated.value = true;
  connectWs();
  tickTimer = setInterval(() => {
    nowMs.value = Date.now();
  }, 15_000);
});

onBeforeUnmount(() => {
  unmounted = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (tickTimer) clearInterval(tickTimer);
  ws?.close();
  ws = null;
});

const categories = computed(() => {
  const items = productsResp.value?.items ?? [];
  return Array.from(new Set(items.map((i) => i.category))).sort((a, b) => a.localeCompare(b));
});

const areaSummary = computed(() => {
  const loc = productsResp.value?.location ?? branding.value;
  if (!loc) return '';
  return [loc.areaName, loc.city, loc.pincode].filter(Boolean).join(' • ');
});

function openReserve(prod: PublicProductDto) {
  const loc = productsResp.value?.location;
  if (!loc) return;
  selectedProduct.value = {
    ...prod,
    salon: {
      slug: loc.slug,
      displayName: loc.displayName,
      city: loc.city,
      areaName: loc.areaName,
      pincode: loc.pincode,
      addressLine: loc.addressLine,
      isOpen: traffic.value?.isOpen ?? false,
      crowdLevel: traffic.value?.crowdLevel ?? 'UNKNOWN',
    },
  };
}

async function shareStore() {
  if (!import.meta.client) return;
  const url = window.location.href;
  if (navigator.share) {
    try {
      await navigator.share({
        title: `${productsResp.value?.location.displayName ?? 'Salon'} — Products & Live Status`,
        url,
      });
      return;
    } catch {
      // Clipboard fallback
    }
  }
  await navigator.clipboard?.writeText(url);
  copied.value = true;
  setTimeout(() => {
    copied.value = false;
  }, 2500);
}
</script>

<template>
  <div class="space-y-4 pb-20 md:pb-4">
    <div class="flex items-center justify-between gap-2">
      <NuxtLink
        to="/"
        class="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-xs font-bold text-[#203D32] hover:bg-[#EFECE4]"
      >
        <UIcon name="i-lucide-arrow-left" class="h-4 w-4" />
        <span>All Local Products</span>
      </NuxtLink>

      <a
        :href="`${config.public.mainOrigin}/b/${encodeURIComponent(slug)}`"
        class="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#E4E0D6] bg-white px-3 text-xs font-semibold text-[#17251F] hover:bg-[#EFECE4]"
      >
        <UIcon name="i-lucide-external-link" class="h-4 w-4 text-[#203D32]" />
        <span>Live Wait Card</span>
      </a>
    </div>

    <div
      v-if="loading && !productsResp"
      class="h-44 animate-pulse rounded-3xl border border-[#E4E0D6] bg-white"
    />

    <div
      v-else-if="unavailable || !productsResp"
      class="rounded-3xl border border-[#E4E0D6] bg-white p-8 text-center"
    >
      <UIcon name="i-lucide-store" class="mx-auto h-10 w-10 text-[#52605A]" />
      <h1 class="mt-3 text-lg font-bold text-[#17251F]">Salon shop unavailable</h1>
      <p class="mt-1 text-xs text-[#52605A]">
        This salon's public storefront is currently turned off or does not exist.
      </p>
      <UButton to="/" color="primary" class="mt-4 min-h-11">
        Browse Other Nearby Salons
      </UButton>
    </div>

    <template v-else>
      <!-- Salon Hero Header + 2-Tab Switcher -->
      <header
        class="rounded-3xl bg-gradient-to-br from-[#203D32] to-[#172B23] p-5 text-white shadow-sm"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="text-[11px] font-semibold uppercase tracking-wider text-white/75">
              Pay Cash at Shop Pickup
            </p>
            <h1 class="mt-0.5 text-xl font-extrabold sm:text-2xl">
              {{ productsResp.location.displayName }}
            </h1>
            <p v-if="areaSummary" class="mt-1 text-xs font-medium text-white/85">
              <UIcon name="i-lucide-map-pin" class="mr-1 inline h-3.5 w-3.5 text-[#F5D78E]" />
              {{ areaSummary }}
            </p>
            <p v-if="productsResp.location.addressLine" class="mt-0.5 text-xs text-white/75">
              {{ productsResp.location.addressLine }}
            </p>
          </div>

          <div v-if="traffic" class="flex flex-col items-start gap-1 sm:items-end">
            <ShopCrowdPill
              :is-open="traffic.isOpen"
              :crowd-level="traffic.crowdLevel"
              :updated-at-utc="traffic.updatedAtUtc"
              :stale-after-minutes="traffic.staleAfterMinutes"
              :live-connected="isConnected"
            />
            <p class="text-[11px] text-white/80">
              {{ isConnected ? 'Live updates active' : 'Live sync reconnecting...' }}
            </p>
          </div>
        </div>

        <!-- 2-Tab Switcher -->
        <div
          role="tablist"
          aria-label="Salon storefront view"
          class="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl bg-black/20 p-1"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="activeTab === 'products'"
            class="flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-xs font-bold transition-colors"
            :class="
              activeTab === 'products'
                ? 'bg-white text-[#17251F] shadow-xs'
                : 'text-white/85 hover:text-white'
            "
            :disabled="!hydrated"
            @click="activeTab = 'products'"
          >
            <UIcon name="i-lucide-shopping-bag" class="h-4 w-4" />
            <span>Products</span>
            <span
              class="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums"
              :class="
                activeTab === 'products'
                  ? 'bg-[#203D32] text-white'
                  : 'bg-white/20 text-white'
              "
            >
              {{ productsResp.items.length }}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            :aria-selected="activeTab === 'live'"
            class="flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-xs font-bold transition-colors"
            :class="
              activeTab === 'live'
                ? 'bg-white text-[#17251F] shadow-xs'
                : 'text-white/85 hover:text-white'
            "
            :disabled="!hydrated"
            @click="activeTab = 'live'"
          >
            <UIcon name="i-lucide-radio" class="h-4 w-4" />
            <span>Live Track</span>
          </button>
        </div>
      </header>

      <!-- TAB 1: PRODUCTS -->
      <div v-if="activeTab === 'products'" role="tabpanel" class="space-y-4">
        <div class="flex flex-wrap items-center gap-2">
          <UInput
            v-model="search"
            placeholder="Search this salon's shelf..."
            icon="i-lucide-search"
            size="lg"
            class="min-w-0 flex-1"
            @keyup.enter="fetchStoreData"
          />
          <UButton color="neutral" variant="outline" class="min-h-11" @click="fetchStoreData">
            Search
          </UButton>
        </div>

        <div v-if="categories.length > 1" class="flex flex-wrap gap-1.5">
          <button
            type="button"
            class="min-h-10 rounded-full px-3.5 text-xs font-semibold"
            :class="
              selectedCategory === '' ? 'bg-[#203D32] text-white' : 'bg-[#EFECE4] text-[#52605A]'
            "
            @click="selectedCategory = ''; fetchStoreData()"
          >
            All
          </button>
          <button
            v-for="cat in categories"
            :key="cat"
            type="button"
            class="min-h-10 rounded-full px-3.5 text-xs font-semibold"
            :class="
              selectedCategory === cat ? 'bg-[#203D32] text-white' : 'bg-[#EFECE4] text-[#52605A]'
            "
            @click="selectedCategory = cat; fetchStoreData()"
          >
            {{ cat }}
          </button>
        </div>

        <div
          v-if="productsResp.items.length === 0"
          class="rounded-3xl border border-[#E4E0D6] bg-white p-8 text-center"
        >
          <UIcon name="i-lucide-package" class="mx-auto h-9 w-9 text-[#52605A]" />
          <p class="mt-2 text-sm font-bold text-[#17251F]">No products listed yet</p>
          <p class="mt-1 text-xs text-[#52605A]">
            Check Live Track for walk-in crowd status or browse nearby salons.
          </p>
          <UButton
            color="primary"
            variant="soft"
            class="mt-4 min-h-11"
            @click="activeTab = 'live'"
          >
            View Live Track
          </UButton>
        </div>

        <div v-else class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <article
            v-for="prod in productsResp.items"
            :key="prod.id"
            class="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#E4E0D6] bg-white"
          >
            <div>
              <div class="relative aspect-square w-full bg-[#EFECE4]">
                <img
                  v-if="prod.imageUrl"
                  :src="prod.imageUrl"
                  :alt="prod.name"
                  class="h-full w-full object-cover"
                >
                <div
                  v-else
                  class="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#EFECE4] to-[#E4E0D6] text-[#203D32]"
                >
                  <UIcon name="i-lucide-sparkles" class="h-10 w-10 opacity-75" />
                </div>

                <span
                  class="absolute bottom-2 left-2 rounded-full px-2 py-0.5 text-[10px] font-bold"
                  :class="
                    prod.inStock
                      ? 'bg-[#E6F6EE] text-[#146B43]'
                      : 'bg-slate-200 text-slate-700'
                  "
                >
                  {{ prod.inStock ? `${prod.availableQty} left` : 'Out of stock' }}
                </span>
              </div>

              <div class="space-y-1 p-3">
                <p class="truncate text-[10px] font-semibold uppercase tracking-wide text-[#52605A]">
                  {{ prod.category }}
                </p>
                <h2 class="line-clamp-2 text-sm font-bold text-[#17251F]">{{ prod.name }}</h2>
                <p v-if="prod.brand" class="truncate text-xs text-[#52605A]">{{ prod.brand }}</p>
                <p class="pt-1 text-base font-extrabold tabular-nums text-[#203D32]">
                  {{ formatInrFromPaise(prod.pricePaise) }}
                </p>
              </div>
            </div>

            <div class="border-t border-[#EFECE4] p-2.5">
              <UButton
                color="primary"
                block
                size="sm"
                class="min-h-11 justify-center text-xs font-bold"
                :disabled="!prod.inStock || !hydrated"
                @click="openReserve(prod)"
              >
                {{ prod.inStock ? 'Reserve (Pay at Shop)' : 'Out of Stock' }}
              </UButton>
            </div>
          </article>
        </div>
      </div>

      <!-- TAB 2: LIVE TRACK -->
      <div v-else role="tabpanel" class="space-y-4">
        <SalonLiveGaugeCard
          v-if="traffic"
          :traffic="traffic"
          :is-connected="isConnected"
          :is-stale="isStale"
        />

        <div
          v-else
          class="rounded-3xl border border-[#E4E0D6] bg-white p-6 text-center text-sm text-[#52605A]"
        >
          Live crowd status is not configured for this salon yet.
        </div>

        <section
          v-if="areaSummary || productsResp.location.addressLine"
          class="flex items-start gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4"
        >
          <div
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EFECE4] text-[#203D32]"
          >
            <UIcon name="i-lucide-map-pin" class="h-5 w-5" />
          </div>
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-wider text-[#52605A]">
              Salon Address for Pickup
            </p>
            <p v-if="areaSummary" class="text-sm font-bold text-[#17251F]">{{ areaSummary }}</p>
            <p v-if="productsResp.location.addressLine" class="mt-0.5 text-xs text-[#52605A]">
              {{ productsResp.location.addressLine }}
            </p>
          </div>
        </section>

        <div class="flex flex-col gap-2.5 sm:flex-row">
          <UButton
            color="primary"
            block
            class="min-h-12"
            icon="i-lucide-share-2"
            @click="shareStore"
          >
            {{ copied ? 'Link Copied!' : 'Share Salon & Products' }}
          </UButton>
          <UButton
            color="neutral"
            variant="outline"
            block
            class="min-h-12 bg-white"
            icon="i-lucide-shopping-bag"
            @click="activeTab = 'products'"
          >
            Browse {{ productsResp.items.length }} Products
          </UButton>
        </div>
      </div>
    </template>

    <!-- Sticky Mobile Bottom 2-Tab Bar -->
    <nav
      v-if="productsResp && !unavailable"
      aria-label="Mobile storefront navigation"
      class="fixed inset-x-0 bottom-0 z-30 grid grid-cols-2 border-t border-[#E4E0D6] bg-white px-2 py-1.5 md:hidden"
    >
      <button
        type="button"
        class="touch-target flex items-center justify-center gap-2 rounded-xl py-2 text-xs font-bold transition-colors"
        :class="
          activeTab === 'products'
            ? 'bg-[#203D32] text-white'
            : 'text-[#52605A] hover:text-[#17251F]'
        "
        :disabled="!hydrated"
        @click="activeTab = 'products'"
      >
        <UIcon name="i-lucide-shopping-bag" class="h-4 w-4" />
        <span>Products ({{ productsResp.items.length }})</span>
      </button>

      <button
        type="button"
        class="touch-target flex items-center justify-center gap-2 rounded-xl py-2 text-xs font-bold transition-colors"
        :class="
          activeTab === 'live'
            ? 'bg-[#203D32] text-white'
            : 'text-[#52605A] hover:text-[#17251F]'
        "
        :disabled="!hydrated"
        @click="activeTab = 'live'"
      >
        <UIcon name="i-lucide-radio" class="h-4 w-4" />
        <span>Live Track</span>
      </button>
    </nav>

    <ReservePickupModal
      :product="selectedProduct"
      @close="selectedProduct = null"
      @reserved="fetchStoreData()"
    />
  </div>
</template>
