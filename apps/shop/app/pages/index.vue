<script setup lang="ts">
import {
  formatDistanceLabel,
  formatInrFromPaise,
  type PublicMarketplaceProductDto,
  type PublicMarketplaceProductsResponse,
  type PublicMarketplaceSalonsResponse,
  type PublicShopAreasResponse,
  type PublicShopSalonSummary,
} from '@salonlive/shared';
import type { ReservableProductItem } from '~/components/ReservePickupModal.vue';

const config = useRuntimeConfig();

const activeTab = ref<'products' | 'salons'>('products');
const loading = ref(true);
const hydrated = ref(false);
const locating = ref(false);
const locationMessage = ref('');
const errorMessage = ref('');

const search = ref('');
const selectedArea = ref('');
const selectedCategory = ref('');
const openNowOnly = ref(false);
const inStockOnly = ref(true);

const userCoords = ref<{ lat: number; lng: number } | null>(null);

const areasData = ref<PublicShopAreasResponse | null>(null);
const salonsList = ref<PublicShopSalonSummary[]>([]);
const productsData = ref<PublicMarketplaceProductsResponse | null>(null);
const selectedProduct = ref<ReservableProductItem | null>(null);

function apiBase(): string {
  return import.meta.server
    ? `${config.apiProxyTarget}${config.public.apiBase}`
    : config.public.apiBase;
}

async function loadAreas() {
  try {
    areasData.value = await $fetch<PublicShopAreasResponse>(`${apiBase()}/public/shop/areas`);
  } catch {
    // Non-blocking
  }
}

async function loadMarketplace() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const query = {
      search: search.value.trim() || undefined,
      area: selectedArea.value || undefined,
      category: selectedCategory.value || undefined,
      openNowOnly: openNowOnly.value ? 'true' : undefined,
      inStockOnly: inStockOnly.value ? 'true' : undefined,
      lat: userCoords.value?.lat,
      lng: userCoords.value?.lng,
      limit: 24,
    };

    const [prodsRes, salonsRes] = await Promise.all([
      $fetch<PublicMarketplaceProductsResponse>(`${apiBase()}/public/shop/products`, { query }),
      $fetch<PublicMarketplaceSalonsResponse>(`${apiBase()}/public/shop/salons`, {
        query: {
          search: search.value.trim() || undefined,
          area: selectedArea.value || undefined,
          openNowOnly: openNowOnly.value ? 'true' : undefined,
          lat: userCoords.value?.lat,
          lng: userCoords.value?.lng,
          limit: 8,
        },
      }),
    ]);

    productsData.value = prodsRes;
    salonsList.value = salonsRes.items;
  } catch {
    errorMessage.value = 'Could not load nearby salon products. Please try again.';
  } finally {
    loading.value = false;
  }
}

await Promise.all([loadAreas(), loadMarketplace()]);

onMounted(() => {
  hydrated.value = true;
});

function toggleNearMe() {
  if (userCoords.value) {
    userCoords.value = null;
    locationMessage.value = '';
    void loadMarketplace();
    return;
  }
  if (!import.meta.client || !('geolocation' in navigator)) {
    locationMessage.value = 'GPS location is not available on this browser — filter by area or pincode instead.';
    return;
  }
  locating.value = true;
  locationMessage.value = '';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      userCoords.value = {
        lat: Number(pos.coords.latitude.toFixed(6)),
        lng: Number(pos.coords.longitude.toFixed(6)),
      };
      locating.value = false;
      void loadMarketplace();
    },
    () => {
      locationMessage.value = 'Could not access GPS permission — pick your area or enter a pincode below.';
      locating.value = false;
    },
    { enableHighAccuracy: false, timeout: 8000 },
  );
}

function selectArea(areaName: string) {
  selectedArea.value = selectedArea.value === areaName ? '' : areaName;
  void loadMarketplace();
}

function selectCategory(cat: string) {
  selectedCategory.value = selectedCategory.value === cat ? '' : cat;
  void loadMarketplace();
}

function openReserve(item: PublicMarketplaceProductDto) {
  selectedProduct.value = item;
}

function formatSalonArea(s: PublicShopSalonSummary): string {
  return [s.areaName, s.city, s.pincode].filter(Boolean).join(' • ');
}
</script>

<template>
  <div class="space-y-5 pb-20 md:pb-4">
    <!-- Hero Search & Local Discovery Card -->
    <section
      class="rounded-3xl border border-[#E4E0D6] bg-gradient-to-br from-[#203D32] to-[#172B23] p-5 text-white shadow-sm sm:p-6"
    >
      <div class="max-w-2xl">
        <span
          class="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold text-[#F5D78E]"
        >
          <UIcon name="i-lucide-map-pin" class="h-3.5 w-3.5" />
          Local Salons • Live Crowd Check • Pay Cash at Pickup
        </span>
        <h1 class="mt-3 text-2xl font-extrabold leading-tight sm:text-3xl">
          Find Salon Hair &amp; Grooming Products Nearby
        </h1>
        <p class="mt-1.5 text-xs text-white/80 sm:text-sm">
          Reserve products online with no advance payment — check if the salon is Quiet right now and
          pick up in store.
        </p>
      </div>

      <form class="mt-4 flex flex-col gap-2.5 sm:flex-row" @submit.prevent="loadMarketplace">
        <div class="min-w-0 flex-1">
          <UInput
            v-model="search"
            placeholder="Search serum, wax, pincode (380009), or area..."
            icon="i-lucide-search"
            size="xl"
            class="w-full"
          />
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton type="submit" color="warning" class="min-h-12 px-5 font-bold">
            Search
          </UButton>
          <UButton
            type="button"
            color="neutral"
            variant="solid"
            class="min-h-12 bg-white px-4 font-bold text-[#17251F] hover:bg-[#EFECE4]"
            icon="i-lucide-locate-fixed"
            :loading="locating"
            @click="toggleNearMe"
          >
            {{ userCoords ? 'Near Me: On' : 'Near Me' }}
          </UButton>
        </div>
      </form>

      <p v-if="locationMessage" class="mt-2 text-xs text-[#F5D78E]">
        {{ locationMessage }}
      </p>
    </section>

    <!-- Area & Quick Filters -->
    <section class="space-y-3">
      <div v-if="areasData && areasData.areas.length > 0" class="flex flex-wrap items-center gap-1.5">
        <span class="mr-1 text-xs font-semibold text-[#52605A]">Area:</span>
        <button
          type="button"
          class="min-h-10 rounded-full px-3.5 text-xs font-semibold transition-colors"
          :class="selectedArea === '' ? 'bg-[#203D32] text-white' : 'bg-[#EFECE4] text-[#52605A]'"
          @click="selectedArea = ''; loadMarketplace()"
        >
          All Areas
        </button>
        <button
          v-for="area in areasData.areas"
          :key="`${area.areaName}-${area.pincode ?? ''}`"
          type="button"
          class="min-h-10 rounded-full px-3.5 text-xs font-semibold transition-colors"
          :class="
            selectedArea === area.areaName
              ? 'bg-[#203D32] text-white'
              : 'bg-[#EFECE4] text-[#52605A] hover:text-[#17251F]'
          "
          @click="selectArea(area.areaName)"
        >
          {{ area.areaName }}
          <span v-if="area.pincode" class="opacity-75">({{ area.pincode }})</span>
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors"
          :class="
            openNowOnly
              ? 'border-[#146B43] bg-[#E6F6EE] text-[#146B43]'
              : 'border-[#E4E0D6] bg-white text-[#52605A]'
          "
          @click="openNowOnly = !openNowOnly; loadMarketplace()"
        >
          <UIcon name="i-lucide-radio" class="h-3.5 w-3.5" />
          Open Salons Only
        </button>

        <button
          type="button"
          class="inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors"
          :class="
            inStockOnly
              ? 'border-[#203D32] bg-[#203D32] text-white'
              : 'border-[#E4E0D6] bg-white text-[#52605A]'
          "
          @click="inStockOnly = !inStockOnly; loadMarketplace()"
        >
          <UIcon name="i-lucide-package-check" class="h-3.5 w-3.5" />
          In Stock Only
        </button>

        <template v-if="productsData && productsData.categories.length > 0">
          <button
            v-for="cat in productsData.categories"
            :key="cat"
            type="button"
            class="min-h-10 rounded-full px-3 text-xs font-semibold transition-colors"
            :class="
              selectedCategory === cat
                ? 'bg-[#C59B43] text-white'
                : 'bg-[#EFECE4] text-[#52605A] hover:text-[#17251F]'
            "
            @click="selectCategory(cat)"
          >
            {{ cat }}
          </button>
        </template>
      </div>
    </section>

    <div
      v-if="errorMessage"
      class="rounded-2xl border border-[#F2C6C6] bg-[#FDECEC] p-4 text-sm font-medium text-[#991B1B]"
    >
      {{ errorMessage }}
    </div>

    <!-- Clean 2-Tab Switcher (Products vs Live Salons) -->
    <div
      role="tablist"
      aria-label="Marketplace view"
      class="grid grid-cols-2 gap-1.5 rounded-2xl border border-[#E4E0D6] bg-white p-1"
    >
      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'products'"
        class="flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-xs font-bold transition-colors"
        :class="
          activeTab === 'products'
            ? 'bg-[#203D32] text-white'
            : 'text-[#52605A] hover:text-[#17251F]'
        "
        :disabled="!hydrated"
        @click="activeTab = 'products'"
      >
        <UIcon name="i-lucide-shopping-bag" class="h-4 w-4" />
        <span>Products</span>
        <span
          v-if="productsData"
          class="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums"
          :class="activeTab === 'products' ? 'bg-white/20 text-white' : 'bg-[#EFECE4] text-[#17251F]'"
        >
          {{ productsData.total }}
        </span>
      </button>

      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'salons'"
        class="flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-xs font-bold transition-colors"
        :class="
          activeTab === 'salons'
            ? 'bg-[#203D32] text-white'
            : 'text-[#52605A] hover:text-[#17251F]'
        "
        :disabled="!hydrated"
        @click="activeTab = 'salons'"
      >
        <UIcon name="i-lucide-radio" class="h-4 w-4" />
        <span>Live Track Salons</span>
        <span
          class="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums"
          :class="activeTab === 'salons' ? 'bg-white/20 text-white' : 'bg-[#EFECE4] text-[#17251F]'"
        >
          {{ salonsList.length }}
        </span>
      </button>
    </div>

    <!-- TAB 1: PRODUCTS GRID -->
    <section v-if="activeTab === 'products'" role="tabpanel" class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-base font-extrabold text-[#17251F]">
          Products Ready for Shop Pickup
        </h2>
        <span v-if="productsData" class="text-xs text-[#52605A] tabular-nums">
          {{ productsData.total }} item(s)
        </span>
      </div>

      <div v-if="loading && !productsData" class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <div
          v-for="n in 4"
          :key="n"
          class="h-64 animate-pulse rounded-2xl border border-[#E4E0D6] bg-white"
        />
      </div>

      <div
        v-else-if="!productsData || productsData.items.length === 0"
        class="rounded-3xl border border-[#E4E0D6] bg-white p-8 text-center"
      >
        <UIcon name="i-lucide-shopping-bag" class="mx-auto h-10 w-10 text-[#52605A]" />
        <h3 class="mt-3 text-base font-bold text-[#17251F]">No matching products found</h3>
        <p class="mt-1 text-xs text-[#52605A]">
          Try clearing your area/category filters or searching another nearby locality.
        </p>
        <UButton
          color="primary"
          class="mt-4 min-h-11"
          @click="
            search = '';
            selectedArea = '';
            selectedCategory = '';
            openNowOnly = false;
            inStockOnly = false;
            loadMarketplace();
          "
        >
          Show All Products
        </UButton>
      </div>

      <div v-else class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <article
          v-for="item in productsData.items"
          :key="item.id"
          class="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#E4E0D6] bg-white"
        >
          <div>
            <div class="relative aspect-square w-full bg-[#EFECE4]">
              <img
                v-if="item.imageUrl"
                :src="item.imageUrl"
                :alt="item.name"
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
                  item.inStock
                    ? 'bg-[#E6F6EE] text-[#146B43]'
                    : 'bg-slate-200 text-slate-700'
                "
              >
                {{ item.inStock ? `${item.availableQty} left` : 'Out of stock' }}
              </span>

              <span
                v-if="item.distanceKm !== null"
                class="absolute top-2 right-2 rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-bold text-[#17251F] shadow-xs tabular-nums"
              >
                {{ formatDistanceLabel(item.distanceKm) }}
              </span>
            </div>

            <div class="space-y-1.5 p-3">
              <p class="truncate text-[10px] font-semibold uppercase tracking-wide text-[#52605A]">
                {{ item.category }}
              </p>
              <h3 class="line-clamp-2 text-sm font-bold leading-snug text-[#17251F]">
                {{ item.name }}
              </h3>
              <p class="text-base font-extrabold tabular-nums text-[#203D32]">
                {{ formatInrFromPaise(item.pricePaise) }}
              </p>

              <NuxtLink
                :to="`/s/${item.salon.slug}`"
                class="block truncate text-[11px] font-semibold text-[#52605A] hover:text-[#203D32]"
              >
                {{ item.salon.displayName }}
                <template v-if="item.salon.areaName"> • {{ item.salon.areaName }}</template>
              </NuxtLink>

              <ShopCrowdPill
                :is-open="item.salon.isOpen"
                :crowd-level="item.salon.crowdLevel"
                :updated-at-utc="item.salon.trafficUpdatedAtUtc"
                :stale-after-minutes="item.salon.staleAfterMinutes"
              />
            </div>
          </div>

          <div class="border-t border-[#EFECE4] p-2.5">
            <UButton
              color="primary"
              block
              size="sm"
              class="min-h-11 justify-center text-xs font-bold"
              :disabled="!item.inStock || !hydrated"
              @click="openReserve(item)"
            >
              {{ item.inStock ? 'Reserve (Pay at Shop)' : 'Out of Stock' }}
            </UButton>
          </div>
        </article>
      </div>
    </section>

    <!-- TAB 2: LIVE TRACK SALONS NEARBY -->
    <section v-else role="tabpanel" class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-base font-extrabold text-[#17251F]">Live Salon Wait &amp; Shelves</h2>
        <span class="text-xs font-medium text-[#52605A]">Tap any salon for live gauge &amp; products</span>
      </div>

      <div
        v-if="salonsList.length === 0"
        class="rounded-3xl border border-[#E4E0D6] bg-white p-8 text-center"
      >
        <UIcon name="i-lucide-radio" class="mx-auto h-10 w-10 text-[#52605A]" />
        <p class="mt-3 text-base font-bold text-[#17251F]">No matching salons found</p>
        <p class="mt-1 text-xs text-[#52605A]">Clear your search or area filter to see nearby salons.</p>
      </div>

      <div v-else class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div
          v-for="salon in salonsList"
          :key="salon.slug"
          class="flex flex-col justify-between gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4"
        >
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="truncate text-sm font-bold text-[#17251F]">{{ salon.displayName }}</p>
              <p v-if="formatSalonArea(salon)" class="mt-0.5 truncate text-xs text-[#52605A]">
                {{ formatSalonArea(salon) }}
              </p>
              <p v-if="salon.addressLine" class="mt-0.5 truncate text-[11px] text-[#52605A]">
                {{ salon.addressLine }}
              </p>
            </div>
            <ShopCrowdPill
              :is-open="salon.isOpen"
              :crowd-level="salon.crowdLevel"
              :updated-at-utc="salon.trafficUpdatedAtUtc"
              :stale-after-minutes="salon.staleAfterMinutes"
            />
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE4] pt-2.5 text-xs">
            <span class="font-semibold text-[#52605A] tabular-nums">
              {{ salon.activeProductsCount ?? 0 }} product(s)
            </span>
            <div class="flex items-center gap-2">
              <NuxtLink
                :to="`/s/${salon.slug}?tab=live`"
                class="inline-flex min-h-10 items-center gap-1 rounded-xl border border-[#E4E0D6] px-3 font-bold text-[#17251F] hover:bg-[#EFECE4]"
              >
                Live Track
              </NuxtLink>
              <NuxtLink
                :to="`/s/${salon.slug}`"
                class="inline-flex min-h-10 items-center gap-1 rounded-xl bg-[#203D32] px-3 font-bold text-white"
              >
                Products →
              </NuxtLink>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- Sticky Mobile Bottom 2-Tab Bar -->
    <nav
      aria-label="Mobile marketplace navigation"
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
        <span>Products</span>
      </button>

      <button
        type="button"
        class="touch-target flex items-center justify-center gap-2 rounded-xl py-2 text-xs font-bold transition-colors"
        :class="
          activeTab === 'salons'
            ? 'bg-[#203D32] text-white'
            : 'text-[#52605A] hover:text-[#17251F]'
        "
        :disabled="!hydrated"
        @click="activeTab = 'salons'"
      >
        <UIcon name="i-lucide-radio" class="h-4 w-4" />
        <span>Live Track</span>
      </button>
    </nav>

    <ReservePickupModal
      :product="selectedProduct"
      @close="selectedProduct = null"
      @reserved="loadMarketplace()"
    />
  </div>
</template>
