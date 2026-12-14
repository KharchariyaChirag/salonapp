<script setup lang="ts">
import { formatInrFromPaise, type ProductDto } from '@salonlive/shared';
import { extractErrorMessage } from '~/composables/useApi';

definePageMeta({
  layout: 'admin',
  middleware: ['auth'],
});

const { apiFetch, uploadBinaryFile } = useApi();

const CATEGORY_PRESETS = ['Hair Care', 'Styling', 'Beard & Grooming', 'Skin Care', 'Tools'];

const loading = ref(true);
const saving = ref(false);
const uploading = ref(false);
const adjustingId = ref<string | null>(null);
const errorMessage = ref('');
const successMessage = ref('');
const search = ref('');
const categoryFilter = ref('');
const productsList = ref<ProductDto[]>([]);

const showForm = ref(false);
const editingProduct = ref<ProductDto | null>(null);
const formName = ref('');
const formCategory = ref('Hair Care');
const formBrand = ref('');
const formPriceRupees = ref('399');
const formAvailableQty = ref('5');
const formDescription = ref('');
const formImageUrl = ref<string | null>(null);
const formActive = ref(true);

async function loadProducts() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const res = await apiFetch<{ items: ProductDto[] }>('/products', {
      query: {
        limit: 100,
        search: search.value.trim() || undefined,
        category: categoryFilter.value || undefined,
      },
    });
    productsList.value = res.items;
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not load salon products.');
  } finally {
    loading.value = false;
  }
}

onMounted(() => void loadProducts());

function openCreate() {
  editingProduct.value = null;
  formName.value = '';
  formCategory.value = 'Hair Care';
  formBrand.value = '';
  formPriceRupees.value = '399';
  formAvailableQty.value = '5';
  formDescription.value = '';
  formImageUrl.value = null;
  formActive.value = true;
  showForm.value = true;
}

function openEdit(product: ProductDto) {
  editingProduct.value = product;
  formName.value = product.name;
  formCategory.value = product.category;
  formBrand.value = product.brand ?? '';
  formPriceRupees.value = String(product.pricePaise / 100);
  formAvailableQty.value = String(product.availableQty);
  formDescription.value = product.description ?? '';
  formImageUrl.value = product.imageUrl;
  formActive.value = product.active;
  showForm.value = true;
}

function parseRupeesToPaise(val: string): number | null {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

async function handleImageSelected(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  errorMessage.value = '';
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    errorMessage.value = 'Please choose a JPEG, PNG, or WebP photo.';
    input.value = '';
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    errorMessage.value = 'Photo must be 2 MB or smaller.';
    input.value = '';
    return;
  }

  uploading.value = true;
  try {
    const res = await uploadBinaryFile<{ imageUrl: string }>('/products/upload-image', file);
    formImageUrl.value = res.imageUrl;
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not upload photo.');
  } finally {
    uploading.value = false;
    input.value = '';
  }
}

async function submitForm() {
  errorMessage.value = '';
  successMessage.value = '';

  const pricePaise = parseRupeesToPaise(formPriceRupees.value);
  if (pricePaise === null) {
    errorMessage.value = 'Please enter a valid price in rupees (0 or higher).';
    return;
  }

  const qty = Number(formAvailableQty.value);
  if (!Number.isInteger(qty) || qty < 0) {
    errorMessage.value = 'Available stock must be 0 or higher.';
    return;
  }

  saving.value = true;
  try {
    const payloadBase = {
      name: formName.value.trim(),
      category: formCategory.value.trim() || 'Hair Care',
      brand: formBrand.value.trim() || null,
      description: formDescription.value.trim() || null,
      imageUrl: formImageUrl.value,
      pricePaise,
      availableQty: qty,
      active: formActive.value,
    };

    if (editingProduct.value) {
      await apiFetch(`/products/${editingProduct.value.id}`, {
        method: 'PATCH',
        body: {
          version: editingProduct.value.version,
          ...payloadBase,
        },
      });
      successMessage.value = `Updated "${payloadBase.name}".`;
    } else {
      await apiFetch('/products', {
        method: 'POST',
        body: payloadBase,
      });
      successMessage.value = `Added "${payloadBase.name}" to your shop catalog.`;
    }
    showForm.value = false;
    await loadProducts();
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not save product.');
  } finally {
    saving.value = false;
  }
}

async function adjustStock(product: ProductDto, delta: number) {
  if (product.availableQty + delta < 0 || adjustingId.value === product.id) return;
  errorMessage.value = '';
  successMessage.value = '';
  adjustingId.value = product.id;
  try {
    await apiFetch(`/products/${product.id}`, {
      method: 'PATCH',
      body: {
        version: product.version,
        adjustAvailableQty: delta,
      },
    });
    await loadProducts();
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Stock changed elsewhere. Refreshing list.');
    await loadProducts();
  } finally {
    adjustingId.value = null;
  }
}

async function toggleActive(product: ProductDto) {
  errorMessage.value = '';
  successMessage.value = '';
  try {
    await apiFetch(`/products/${product.id}`, {
      method: 'PATCH',
      body: {
        version: product.version,
        active: !product.active,
      },
    });
    successMessage.value = `${product.name} is now ${!product.active ? 'visible to customers' : 'hidden'}.`;
    await loadProducts();
  } catch (err) {
    errorMessage.value = extractErrorMessage(err, 'Could not update product status.');
    await loadProducts();
  }
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold text-[#17251F]">Salon Products</h1>
        <p class="text-sm text-[#52605A]">
          Add shampoos, serums, and grooming items customers can reserve for shop pickup.
        </p>
      </div>
      <UButton color="primary" class="min-h-11" icon="i-lucide-plus" @click="openCreate">
        Add Product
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

    <!-- Create / Edit Product Card -->
    <section
      v-if="showForm"
      class="rounded-2xl border-2 border-[#203D32] bg-white p-4 shadow-sm sm:p-5"
    >
      <div class="mb-4 flex items-center justify-between">
        <h2 class="text-base font-bold text-[#17251F]">
          {{ editingProduct ? 'Edit Product' : 'New Salon Product' }}
        </h2>
        <button
          type="button"
          class="touch-target px-2 text-sm text-[#52605A]"
          @click="showForm = false"
        >
          Close
        </button>
      </div>

      <form class="space-y-4" @submit.prevent="submitForm">
        <!-- Photo Upload -->
        <div class="flex flex-wrap items-center gap-4 rounded-xl bg-[#F7F6F2] p-3">
          <div
            class="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#E4E0D6] bg-white"
          >
            <img
              v-if="formImageUrl"
              :src="formImageUrl"
              alt="Product preview"
              class="h-full w-full object-cover"
            >
            <UIcon v-else name="i-lucide-image" class="h-7 w-7 text-[#52605A]" />
          </div>
          <div class="min-w-0 flex-1 space-y-2">
            <p class="text-xs font-semibold text-[#17251F]">Product Photo (JPEG, PNG, or WebP • max 2 MB)</p>
            <div class="flex flex-wrap items-center gap-2">
              <label
                class="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[#E4E0D6] bg-white px-3 text-xs font-semibold text-[#17251F] hover:bg-[#EFECE4]"
              >
                <UIcon name="i-lucide-upload" class="h-4 w-4" />
                <span>{{ uploading ? 'Uploading...' : formImageUrl ? 'Change Photo' : 'Upload Photo' }}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  class="hidden"
                  :disabled="uploading"
                  @change="handleImageSelected"
                >
              </label>
              <UButton
                v-if="formImageUrl"
                type="button"
                color="neutral"
                variant="ghost"
                size="sm"
                class="min-h-11"
                @click="formImageUrl = null"
              >
                Remove
              </UButton>
            </div>
          </div>
        </div>

        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label for="prod-name" class="mb-1 block text-xs font-semibold text-[#52605A]">
              Product Name
            </label>
            <UInput
              id="prod-name"
              v-model="formName"
              placeholder="e.g. Argan Hair Serum 100ml"
              size="lg"
              required
            />
          </div>
          <div>
            <label for="prod-brand" class="mb-1 block text-xs font-semibold text-[#52605A]">
              Brand (optional)
            </label>
            <UInput id="prod-brand" v-model="formBrand" placeholder="e.g. Botanica" size="lg" />
          </div>
        </div>

        <div>
          <label for="prod-cat" class="mb-1 block text-xs font-semibold text-[#52605A]">
            Category
          </label>
          <div class="mb-2 flex flex-wrap gap-1.5">
            <button
              v-for="cat in CATEGORY_PRESETS"
              :key="cat"
              type="button"
              class="min-h-9 rounded-full px-3 text-xs font-semibold transition-colors"
              :class="
                formCategory === cat
                  ? 'bg-[#203D32] text-white'
                  : 'bg-[#EFECE4] text-[#52605A] hover:text-[#17251F]'
              "
              @click="formCategory = cat"
            >
              {{ cat }}
            </button>
          </div>
          <UInput id="prod-cat" v-model="formCategory" size="lg" required />
        </div>

        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label for="prod-price" class="mb-1 block text-xs font-semibold text-[#52605A]">
              Price (₹)
            </label>
            <UInput
              id="prod-price"
              v-model="formPriceRupees"
              type="number"
              min="0"
              step="1"
              size="lg"
              required
            />
          </div>
          <div>
            <label for="prod-qty" class="mb-1 block text-xs font-semibold text-[#52605A]">
              Available Stock on Shelf
            </label>
            <UInput
              id="prod-qty"
              v-model="formAvailableQty"
              type="number"
              min="0"
              step="1"
              size="lg"
              required
            />
          </div>
        </div>

        <div>
          <label for="prod-desc" class="mb-1 block text-xs font-semibold text-[#52605A]">
            Short Description (optional)
          </label>
          <textarea
            id="prod-desc"
            v-model="formDescription"
            rows="2"
            placeholder="Best for dry or frizzy hair. Pay cash when you pick it up at our salon."
            class="w-full rounded-xl border border-[#E4E0D6] bg-white px-3 py-2 text-sm text-[#17251F] focus:border-[#203D32] focus:outline-none"
          />
        </div>

        <label class="flex min-h-11 items-center gap-3 text-sm font-medium text-[#17251F]">
          <input v-model="formActive" type="checkbox" class="h-4 w-4 rounded" />
          <span>Show this product on our customer shop page</span>
        </label>

        <div class="flex flex-wrap justify-end gap-2">
          <UButton color="neutral" variant="outline" class="min-h-11" @click="showForm = false">
            Cancel
          </UButton>
          <UButton type="submit" color="primary" :loading="saving || uploading" class="min-h-11 px-6">
            {{ editingProduct ? 'Save Changes' : 'Add Product' }}
          </UButton>
        </div>
      </form>
    </section>

    <!-- Search & Category Filter -->
    <div class="flex flex-wrap items-center gap-2">
      <UInput
        v-model="search"
        placeholder="Search product or brand..."
        icon="i-lucide-search"
        size="lg"
        class="min-w-0 flex-1"
        @keyup.enter="loadProducts"
      />
      <UButton color="neutral" variant="outline" class="min-h-11" @click="loadProducts">
        Search
      </UButton>
    </div>

    <div class="flex flex-wrap gap-1.5">
      <button
        type="button"
        class="min-h-10 rounded-full px-3.5 text-xs font-semibold transition-colors"
        :class="categoryFilter === '' ? 'bg-[#203D32] text-white' : 'bg-[#EFECE4] text-[#52605A]'"
        @click="categoryFilter = ''; loadProducts()"
      >
        All
      </button>
      <button
        v-for="cat in CATEGORY_PRESETS"
        :key="cat"
        type="button"
        class="min-h-10 rounded-full px-3.5 text-xs font-semibold transition-colors"
        :class="categoryFilter === cat ? 'bg-[#203D32] text-white' : 'bg-[#EFECE4] text-[#52605A]'"
        @click="categoryFilter = cat; loadProducts()"
      >
        {{ cat }}
      </button>
    </div>

    <AppStateSkeleton v-if="loading" :lines="4" />

    <AppEmptyState
      v-else-if="productsList.length === 0"
      icon="i-lucide-shopping-bag"
      title="No salon products yet"
      description="Add your salon hair care or grooming items so nearby customers can reserve them for pickup."
      action-label="Add First Product"
      @action="openCreate"
    />

    <div v-else class="grid gap-3 md:grid-cols-2">
      <article
        v-for="prod in productsList"
        :key="prod.id"
        class="flex flex-col justify-between gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4"
        :class="{ 'opacity-65': !prod.active }"
      >
        <div class="flex items-start gap-3">
          <div
            class="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#E4E0D6] bg-[#F7F6F2]"
          >
            <img
              v-if="prod.imageUrl"
              :src="prod.imageUrl"
              :alt="prod.name"
              class="h-full w-full object-cover"
            >
            <UIcon v-else name="i-lucide-package" class="h-7 w-7 text-[#52605A]" />
          </div>

          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="rounded-full bg-[#EFECE4] px-2 py-0.5 text-[11px] font-semibold text-[#52605A]">
                {{ prod.category }}
              </span>
              <span
                v-if="!prod.active"
                class="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700"
              >
                Hidden
              </span>
              <span
                v-if="prod.reservedQty > 0"
                class="rounded-full bg-[#FEF4E6] px-2 py-0.5 text-[11px] font-semibold text-[#9A5B13]"
              >
                {{ prod.reservedQty }} on hold
              </span>
            </div>

            <h3 class="mt-1 truncate text-base font-bold text-[#17251F]">{{ prod.name }}</h3>
            <p v-if="prod.brand" class="text-xs text-[#52605A]">{{ prod.brand }}</p>
            <p class="mt-1 text-base font-extrabold tabular-nums text-[#203D32]">
              {{ formatInrFromPaise(prod.pricePaise) }}
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE4] pt-3">
          <!-- 1-Tap Shelf Stock Stepper -->
          <div class="flex items-center gap-2">
            <span class="text-xs font-medium text-[#52605A]">In Shelf:</span>
            <button
              type="button"
              class="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4E0D6] bg-[#F7F6F2] text-base font-bold text-[#17251F] disabled:opacity-40"
              aria-label="Decrease stock"
              :disabled="prod.availableQty <= 0 || adjustingId === prod.id"
              @click="adjustStock(prod, -1)"
            >
              -
            </button>
            <span class="min-w-8 text-center text-sm font-bold tabular-nums text-[#17251F]">
              {{ prod.availableQty }}
            </span>
            <button
              type="button"
              class="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4E0D6] bg-[#F7F6F2] text-base font-bold text-[#17251F] disabled:opacity-40"
              aria-label="Increase stock"
              :disabled="adjustingId === prod.id"
              @click="adjustStock(prod, 1)"
            >
              +
            </button>
          </div>

          <div class="flex items-center gap-2">
            <UButton
              color="neutral"
              variant="outline"
              size="sm"
              class="min-h-11"
              @click="openEdit(prod)"
            >
              Edit
            </UButton>
            <UButton
              color="neutral"
              variant="ghost"
              size="sm"
              class="min-h-11"
              @click="toggleActive(prod)"
            >
              {{ prod.active ? 'Hide' : 'Show' }}
            </UButton>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>
