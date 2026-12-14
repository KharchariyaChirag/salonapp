<script setup lang="ts">
const route = useRoute();
const config = useRuntimeConfig();
</script>

<template>
  <div class="min-h-screen bg-[#F7F6F2] text-[#17251F]">
    <header class="sticky top-0 z-30 border-b border-[#E4E0D6] bg-white/95 backdrop-blur">
      <div class="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-3">
        <NuxtLink to="/" class="flex min-w-0 items-center gap-2.5">
          <div
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#203D32] text-[#F7F6F2]"
          >
            <UIcon name="i-lucide-shopping-bag" class="h-5 w-5" />
          </div>
          <div class="min-w-0">
            <p class="truncate text-sm font-extrabold leading-tight text-[#17251F]">
              SalonLive Shop
            </p>
            <p class="truncate text-[11px] font-medium text-[#52605A]">
              Reserve online • Pay cash at salon
            </p>
          </div>
        </NuxtLink>

        <nav class="flex shrink-0 items-center gap-2" aria-label="Shop navigation">
          <NuxtLink
            to="/orders"
            class="touch-target inline-flex items-center gap-1.5 rounded-xl border border-[#E4E0D6] px-3 text-xs font-semibold transition-colors"
            :class="
              route.path.startsWith('/orders')
                ? 'border-[#203D32] bg-[#203D32] text-white'
                : 'bg-white text-[#17251F] hover:bg-[#EFECE4]'
            "
          >
            <UIcon name="i-lucide-ticket" class="h-4 w-4" />
            <span>Track Order</span>
          </NuxtLink>
          <a
            :href="config.public.mainOrigin"
            class="hidden min-h-11 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-[#52605A] hover:bg-[#EFECE4] hover:text-[#17251F] sm:inline-flex"
          >
            <UIcon name="i-lucide-sparkles" class="h-3.5 w-3.5" />
            <span>Salon Portal</span>
          </a>
        </nav>
      </div>
    </header>

    <main class="mx-auto max-w-5xl px-4 py-5">
      <slot />
    </main>

    <footer class="mt-10 border-t border-[#E4E0D6] bg-white px-4 py-5 text-center text-xs text-[#52605A]">
      <p>
        Pay Cash at Shop Pickup • Check live salon wait times before you walk in.
      </p>
    </footer>
  </div>
</template>
