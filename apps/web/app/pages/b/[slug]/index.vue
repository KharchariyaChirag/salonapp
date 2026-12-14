<script setup lang="ts">
import {
  formatInrFromPaise,
  type PublicBrandingDto,
  type PublicLocationProductsResponse,
  type PublicProductDto,
  type PublicTrafficDto,
  type TrafficWsServerMessage,
} from '@salonlive/shared';
import { EN_PUBLIC_MESSAGES } from '~/i18n/messages';

definePageMeta({ layout: 'public' });

const route = useRoute();
const config = useRuntimeConfig();
const msg = EN_PUBLIC_MESSAGES;
const slug = computed(() => String(route.params.slug ?? '').trim().toLowerCase());

const activeTab = ref<'live' | 'products'>(
  route.query.tab === 'products' ? 'products' : 'live',
);
const hydrated = ref(false);
const loading = ref(true);
const unavailable = ref(false);
const traffic = ref<PublicTrafficDto | null>(null);
const branding = ref<PublicBrandingDto | null>(null);
const productsList = ref<PublicProductDto[]>([]);
const selectedProduct = ref<PublicProductDto | null>(null);
const selectedProductCategory = ref('');
const isConnected = ref(false);
const nowMs = ref(Date.now());
const copied = ref(false);

function setTab(tab: 'live' | 'products') {
  activeTab.value = tab;
  if (tab !== 'products') {
    selectedProduct.value = null;
  }
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
const installPrompt = ref<BeforeInstallPromptEvent | null>(null);
const installDismissed = ref(false);

useHead(() => ({
  title: branding.value
    ? `${branding.value.displayName} — Live Status`
    : 'SalonLive — Live Walk-In Status',
}));

let ws: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let reconnectAttempt = 0;
let unmounted = false;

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

async function fetchBranding() {
  if (!slug.value) return;
  try {
    const url = import.meta.server
      ? `${config.apiProxyTarget}${config.public.apiBase}/public/locations/${encodeURIComponent(slug.value)}/branding`
      : `${config.public.apiBase}/public/locations/${encodeURIComponent(slug.value)}/branding`;
    branding.value = await $fetch<PublicBrandingDto>(url);
  } catch {
    // Handled via traffic snapshot / unavailable state
  }
}

async function fetchProducts() {
  if (!slug.value) return;
  try {
    const url = import.meta.server
      ? `${config.apiProxyTarget}${config.public.apiBase}/public/locations/${encodeURIComponent(slug.value)}/products`
      : `${config.public.apiBase}/public/locations/${encodeURIComponent(slug.value)}/products`;
    const res = await $fetch<PublicLocationProductsResponse>(url, {
      query: { limit: 6 },
    });
    productsList.value = res.items;
  } catch {
    // Location might not have products or be disabled
  }
}

const productCategories = computed(() =>
  Array.from(new Set(productsList.value.map((p) => p.category))).sort((a, b) => a.localeCompare(b)),
);

const filteredProducts = computed(() => {
  if (!selectedProductCategory.value) return productsList.value;
  return productsList.value.filter((p) => p.category === selectedProductCategory.value);
});

const areaSummary = computed(() => {
  const b = branding.value;
  if (!b) return '';
  const parts = [b.areaName, b.city].filter(Boolean);
  if (b.pincode) parts.push(b.pincode);
  return parts.join(' • ');
});

async function fetchSnapshot() {
  if (!slug.value) return;
  try {
    const data = await $fetch<PublicTrafficDto>(
      `${config.public.apiBase}/public/locations/${encodeURIComponent(slug.value)}/traffic`,
    );
    applySnapshot(data);
  } catch {
    if (!traffic.value) {
      unavailable.value = true;
    }
  } finally {
    loading.value = false;
  }
}

function scheduleReconnect() {
  if (unmounted || unavailable.value) return;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  const baseMs = Math.min(30_000, 1000 * 2 ** reconnectAttempt);
  const jitterMs = Math.floor(Math.random() * 500);
  reconnectAttempt = Math.min(reconnectAttempt + 1, 5);
  reconnectTimer = setTimeout(() => {
    connectWebSocket();
  }, baseMs + jitterMs);
}

function connectWebSocket() {
  if (unmounted || !import.meta.client || !slug.value) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${proto}//${window.location.host}${config.public.wsPath}`;

  try {
    ws = new WebSocket(wsUrl);
  } catch {
    isConnected.value = false;
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    isConnected.value = true;
    reconnectAttempt = 0;
    // Subscribe BEFORE fetching snapshot so no updates are missed
    ws?.send(JSON.stringify({ type: 'subscribe', slug: slug.value }));
    void fetchSnapshot();
  };

  ws.onmessage = (event) => {
    try {
      const msgFrame = JSON.parse(String(event.data)) as TrafficWsServerMessage;
      if (msgFrame.type === 'subscribed' || msgFrame.type === 'traffic_updated') {
        applySnapshot(msgFrame.data);
        loading.value = false;
      } else if (msgFrame.type === 'location_unavailable') {
        unavailable.value = true;
        traffic.value = null;
        isConnected.value = false;
        loading.value = false;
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

function onVisibilityChange() {
  if (document.visibilityState === 'visible') {
    void fetchSnapshot();
    if (!isConnected.value) {
      connectWebSocket();
    }
  }
}

function onBeforeInstallPrompt(e: Event) {
  e.preventDefault();
  installPrompt.value = e as BeforeInstallPromptEvent;
}

async function triggerInstall() {
  if (!installPrompt.value) return;
  await installPrompt.value.prompt();
  await installPrompt.value.userChoice;
  installPrompt.value = null;
}

await fetchBranding();

onMounted(async () => {
  hydrated.value = true;
  connectWebSocket();
  await Promise.all([fetchSnapshot(), fetchProducts()]);
  tickTimer = setInterval(() => {
    nowMs.value = Date.now();
  }, 15_000);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
});

onBeforeUnmount(() => {
  unmounted = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (tickTimer) clearInterval(tickTimer);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
  ws?.close();
  ws = null;
});

async function shareStatus() {
  if (!traffic.value) return;
  const url = window.location.href;
  if (navigator.share) {
    try {
      await navigator.share({
        title: `${traffic.value.displayName} — Live Status`,
        text: 'Check live walk-in wait status before heading to the salon:',
        url,
      });
      return;
    } catch {
      // Fallback to clipboard copy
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
    <AppStateSkeleton v-if="loading && !traffic" :lines="4" />

    <AppEmptyState
      v-else-if="unavailable || !traffic"
      icon="i-lucide-store"
      :title="msg.unavailableTitle"
      :description="msg.unavailableDescription"
    />

    <template v-else>
      <!-- Compact Hero Header (Visible on Both Tabs) -->
      <header
        class="rounded-3xl bg-gradient-to-br from-[#203D32] to-[#172B23] p-4 text-white shadow-sm sm:p-5"
      >
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="text-[11px] font-semibold uppercase tracking-wider text-white/75">
              {{ traffic.isOpen ? msg.openNow : msg.closed }}
            </p>
            <h1 class="truncate text-lg font-extrabold leading-tight sm:text-xl">
              {{ traffic.displayName }}
            </h1>
            <p v-if="areaSummary" class="mt-1 flex items-center gap-1 text-xs text-white/80">
              <UIcon name="i-lucide-map-pin" class="h-3.5 w-3.5 shrink-0 text-[#F5D78E]" />
              <span class="truncate">{{ areaSummary }}</span>
            </p>
          </div>

          <span
            class="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold"
          >
            <span
              class="h-2 w-2 rounded-full"
              :class="traffic.isOpen ? 'bg-[#4ADE80]' : 'bg-slate-300'"
            />
            <span>
              {{
                traffic.isOpen
                  ? msg.crowdLabels[traffic.crowdLevel].label
                  : msg.closed
              }}
            </span>
          </span>
        </div>

        <!-- Clean 2-Tab Segmented Switcher -->
        <div
          role="tablist"
          aria-label="Salon view mode"
          class="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl bg-black/20 p-1"
        >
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
            @click="setTab('live')"
          >
            <UIcon name="i-lucide-radio" class="h-4 w-4" />
            <span>{{ msg.tabLiveTrack }}</span>
          </button>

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
            @click="setTab('products')"
          >
            <UIcon name="i-lucide-shopping-bag" class="h-4 w-4" />
            <span>{{ msg.tabProducts }}</span>
            <span
              v-if="productsList.length > 0"
              class="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums"
              :class="
                activeTab === 'products'
                  ? 'bg-[#203D32] text-white'
                  : 'bg-white/20 text-white'
              "
            >
              {{ productsList.length }}
            </span>
          </button>
        </div>
      </header>

      <!-- TAB 1: LIVE TRACK -->
      <div v-if="activeTab === 'live'" role="tabpanel" class="space-y-4">
        <AppStatusBanner
          v-if="!isConnected"
          variant="warning"
          :title="msg.pausedTitle"
          :message="msg.pausedMessage"
          :retry-label="msg.refreshNow"
          @retry="fetchSnapshot"
        />

        <AppStatusBanner
          v-else-if="isStale && traffic.isOpen"
          variant="warning"
          :title="msg.staleBannerTitle"
          :message="`Last verified over ${traffic.staleAfterMinutes} minutes ago. Please confirm directly with the business.`"
        />

        <TrafficStatusCard
          :traffic="traffic"
          :is-connected="isConnected"
          :is-stale="isStale"
        />

        <!-- Neighborhood & Walk-in Address Strip -->
        <section
          v-if="areaSummary || branding?.addressLine"
          class="flex items-start gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4"
        >
          <div
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EFECE4] text-[#203D32]"
          >
            <UIcon name="i-lucide-map-pin" class="h-5 w-5" />
          </div>
          <div class="min-w-0">
            <p class="text-[11px] font-semibold uppercase tracking-wider text-[#52605A]">
              {{ msg.locationAreaHeading }}
            </p>
            <p v-if="areaSummary" class="text-sm font-bold text-[#17251F]">{{ areaSummary }}</p>
            <p v-if="branding?.addressLine" class="mt-0.5 text-xs text-[#52605A]">
              {{ branding.addressLine }}
            </p>
          </div>
        </section>

        <div class="flex flex-col gap-2.5 sm:flex-row">
          <UButton
            color="primary"
            variant="solid"
            block
            class="min-h-12"
            icon="i-lucide-share-2"
            @click="shareStatus"
          >
            {{ copied ? msg.linkCopied : msg.shareButton }}
          </UButton>
          <UButton
            v-if="productsList.length > 0"
            color="neutral"
            variant="outline"
            block
            class="min-h-12 bg-white"
            icon="i-lucide-shopping-bag"
            @click="setTab('products')"
          >
            Browse {{ productsList.length }} Products
          </UButton>
        </div>

        <!-- Optional, Non-Blocking PWA Install Banner -->
        <div
          v-if="installPrompt && !installDismissed"
          class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4 text-sm"
        >
          <div>
            <p class="font-semibold text-[#17251F]">{{ msg.installTitle }}</p>
            <p class="text-xs text-[#52605A]">{{ msg.installDescription }}</p>
          </div>
          <div class="flex items-center gap-2">
            <UButton color="primary" size="sm" class="min-h-10" @click="triggerInstall">
              {{ msg.installButton }}
            </UButton>
            <button
              type="button"
              class="touch-target px-2 text-xs text-[#52605A]"
              aria-label="Dismiss install prompt"
              @click="installDismissed = true"
            >
              Dismiss
            </button>
          </div>
        </div>
      </div>

      <!-- TAB 2: PRODUCTS -->
      <div v-else role="tabpanel" class="space-y-4">
        <AppEmptyState
          v-if="productsList.length === 0"
          icon="i-lucide-shopping-bag"
          :title="msg.noProductsTitle"
          :description="msg.noProductsDescription"
          action-label="Back to Live Track"
          @action="setTab('live')"
        />

        <section
          v-else
          class="rounded-3xl border border-[#E4E0D6] bg-white p-4 sm:p-5"
        >
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-base font-bold text-[#17251F]">{{ msg.productsHeading }}</h2>
              <p class="text-xs text-[#52605A]">{{ msg.productsSubheading }}</p>
            </div>
            <a
              :href="`${config.public.shopOrigin}/s/${encodeURIComponent(slug)}`"
              class="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[#203D32] px-3 text-xs font-bold text-white hover:bg-[#172B23]"
            >
              <UIcon name="i-lucide-shopping-bag" class="h-3.5 w-3.5" />
              <span>Reserve on Shop →</span>
            </a>
          </div>

          <div v-if="productCategories.length > 1" class="mb-3 flex flex-wrap gap-1.5">
            <button
              type="button"
              class="min-h-9 rounded-full px-3 text-xs font-semibold"
              :class="
                selectedProductCategory === ''
                  ? 'bg-[#203D32] text-white'
                  : 'bg-[#EFECE4] text-[#52605A]'
              "
              @click="selectedProductCategory = ''"
            >
              All
            </button>
            <button
              v-for="cat in productCategories"
              :key="cat"
              type="button"
              class="min-h-9 rounded-full px-3 text-xs font-semibold"
              :class="
                selectedProductCategory === cat
                  ? 'bg-[#203D32] text-white'
                  : 'bg-[#EFECE4] text-[#52605A]'
              "
              @click="selectedProductCategory = cat"
            >
              {{ cat }}
            </button>
          </div>

          <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <button
              v-for="prod in filteredProducts"
              :key="prod.id"
              type="button"
              class="flex flex-col overflow-hidden rounded-2xl border border-[#E4E0D6] bg-[#F7F6F2] text-left transition hover:border-[#203D32]"
              @click="selectedProduct = prod"
            >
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
                  <UIcon name="i-lucide-sparkles" class="h-8 w-8 opacity-75" />
                </div>

                <span
                  class="absolute bottom-2 left-2 rounded-full px-2 py-0.5 text-[10px] font-bold"
                  :class="
                    prod.inStock
                      ? 'bg-[#E6F6EE] text-[#146B43]'
                      : 'bg-slate-200 text-slate-700'
                  "
                >
                  {{ prod.inStock ? `${prod.availableQty} ${msg.inStockSuffix}` : msg.outOfStockLabel }}
                </span>
              </div>

              <div class="flex flex-1 flex-col justify-between p-2.5">
                <div>
                  <p class="truncate text-[10px] font-semibold uppercase tracking-wide text-[#52605A]">
                    {{ prod.category }}
                  </p>
                  <p class="mt-0.5 line-clamp-2 text-xs font-bold text-[#17251F]">
                    {{ prod.name }}
                  </p>
                </div>
                <p class="mt-2 text-sm font-extrabold tabular-nums text-[#203D32]">
                  {{ formatInrFromPaise(prod.pricePaise) }}
                </p>
              </div>
            </button>
          </div>
        </section>

        <!-- Product Quick-View Card -->
        <section
          v-if="selectedProduct"
          class="rounded-2xl border-2 border-[#203D32] bg-white p-4 shadow-sm"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-start gap-3">
              <div
                class="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#E4E0D6] bg-[#F7F6F2]"
              >
                <img
                  v-if="selectedProduct.imageUrl"
                  :src="selectedProduct.imageUrl"
                  :alt="selectedProduct.name"
                  class="h-full w-full object-cover"
                >
                <UIcon v-else name="i-lucide-package" class="h-6 w-6 text-[#203D32]" />
              </div>
              <div class="min-w-0">
                <p class="text-[11px] font-semibold uppercase tracking-wide text-[#52605A]">
                  {{ selectedProduct.category }}
                  <template v-if="selectedProduct.brand"> • {{ selectedProduct.brand }}</template>
                </p>
                <h3 class="text-base font-bold text-[#17251F]">{{ selectedProduct.name }}</h3>
                <p class="mt-0.5 text-base font-extrabold tabular-nums text-[#203D32]">
                  {{ formatInrFromPaise(selectedProduct.pricePaise) }}
                </p>
              </div>
            </div>

            <button
              type="button"
              class="touch-target px-2 text-xs font-semibold text-[#52605A]"
              @click="selectedProduct = null"
            >
              Close
            </button>
          </div>

          <p v-if="selectedProduct.description" class="mt-3 text-xs leading-relaxed text-[#52605A]">
            {{ selectedProduct.description }}
          </p>

          <div
            class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F7F6F2] p-3 text-xs text-[#17251F]"
          >
            <div>
              <span class="font-bold">
                {{
                  selectedProduct.inStock
                    ? `${selectedProduct.availableQty} available in shop`
                    : 'Currently out of stock'
                }}
              </span>
              • Pay cash at counter on pickup.
            </div>
            <a
              v-if="selectedProduct.inStock"
              :href="`${config.public.shopOrigin}/s/${encodeURIComponent(slug)}`"
              class="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#203D32] px-3 text-xs font-bold text-white"
            >
              Reserve Pickup →
            </a>
          </div>
        </section>
      </div>
    </template>

    <!-- Sticky Mobile Bottom 2-Tab Bar -->
    <nav
      v-if="traffic && !unavailable"
      aria-label="Mobile client navigation"
      class="fixed inset-x-0 bottom-0 z-30 grid grid-cols-2 border-t border-[#E4E0D6] bg-white px-2 py-1.5 md:hidden"
    >
      <button
        type="button"
        class="touch-target flex items-center justify-center gap-2 rounded-xl py-2 text-xs font-bold transition-colors"
        :class="
          activeTab === 'live'
            ? 'bg-[#203D32] text-white'
            : 'text-[#52605A] hover:text-[#17251F]'
        "
        :disabled="!hydrated"
        @click="setTab('live')"
      >
        <UIcon name="i-lucide-radio" class="h-4 w-4" />
        <span>{{ msg.tabLiveTrack }}</span>
      </button>

      <button
        type="button"
        class="touch-target flex items-center justify-center gap-2 rounded-xl py-2 text-xs font-bold transition-colors"
        :class="
          activeTab === 'products'
            ? 'bg-[#203D32] text-white'
            : 'text-[#52605A] hover:text-[#17251F]'
        "
        :disabled="!hydrated"
        @click="setTab('products')"
      >
        <UIcon name="i-lucide-shopping-bag" class="h-4 w-4" />
        <span>{{ msg.tabProducts }}</span>
        <span
          v-if="productsList.length > 0"
          class="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums"
          :class="
            activeTab === 'products'
              ? 'bg-white text-[#203D32]'
              : 'bg-[#EFECE4] text-[#17251F]'
          "
        >
          {{ productsList.length }}
        </span>
      </button>
    </nav>
  </div>
</template>
