<script setup lang="ts">
const route = useRoute();
const auth = useAuthStore();

const navItems = [
  { label: 'Home', to: '/admin', icon: 'i-lucide-layout-dashboard' },
  { label: 'Live Traffic', to: '/admin/traffic', icon: 'i-lucide-radio' },
  { label: 'Entries', to: '/admin/entries', icon: 'i-lucide-receipt-text' },
  { label: 'Services', to: '/admin/services', icon: 'i-lucide-sparkles' },
  { label: 'Products', to: '/admin/products', icon: 'i-lucide-shopping-bag' },
  { label: 'Pickup Orders', to: '/admin/orders', icon: 'i-lucide-package-check' },
  { label: 'Staff', to: '/admin/employees', icon: 'i-lucide-users' },
  { label: 'Pay Rates', to: '/admin/rates', icon: 'i-lucide-indian-rupee' },
  { label: 'Settings', to: '/admin/settings', icon: 'i-lucide-settings' },
];

const mobileTabs = [
  { label: 'Home', to: '/admin', icon: 'i-lucide-layout-dashboard' },
  { label: 'Traffic', to: '/admin/traffic', icon: 'i-lucide-radio' },
  { label: 'Entries', to: '/admin/entries', icon: 'i-lucide-receipt-text' },
  { label: 'Staff', to: '/admin/employees', icon: 'i-lucide-users' },
  { label: 'Rates', to: '/admin/rates', icon: 'i-lucide-indian-rupee' },
];

async function handleLogout() {
  await auth.logout();
  await navigateTo('/login');
}
</script>

<template>
  <div class="min-h-screen bg-[#F7F6F2] text-[#17251F]">
    <div class="mx-auto flex min-h-screen max-w-6xl flex-col md:flex-row">
      <!-- Desktop Sidebar -->
      <aside
        class="hidden w-60 shrink-0 border-r border-[#E4E0D6] bg-white px-4 py-6 md:flex md:flex-col"
      >
        <NuxtLink to="/admin" class="mb-6 flex items-center gap-2.5 px-2">
          <div
            class="flex h-9 w-9 items-center justify-center rounded-xl bg-[#203D32] text-[#F7F6F2]"
          >
            <UIcon name="i-lucide-sparkles" class="h-5 w-5" />
          </div>
          <div class="min-w-0">
            <p class="truncate text-base font-bold leading-tight">SalonLive</p>
            <p class="truncate text-xs text-[#52605A]">
              {{ auth.session?.membership.businessName ?? 'Admin Portal' }}
            </p>
          </div>
        </NuxtLink>

        <nav class="flex-1 space-y-1" aria-label="Admin navigation">
          <NuxtLink
            v-for="item in navItems"
            :key="item.to"
            :to="item.to"
            class="touch-target flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors"
            :class="
              route.path === item.to
                ? 'bg-[#203D32] text-white'
                : 'text-[#52605A] hover:bg-[#EFECE4] hover:text-[#17251F]'
            "
          >
            <UIcon :name="item.icon" class="h-4 w-4 shrink-0" />
            <span>{{ item.label }}</span>
          </NuxtLink>
        </nav>

        <div class="border-t border-[#EFECE4] pt-4">
          <NuxtLink
            v-if="auth.session?.membership.locationSlug"
            :to="`/b/${auth.session.membership.locationSlug}`"
            class="touch-target mb-2 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-[#203D32] hover:bg-[#EFECE4]"
          >
            <UIcon name="i-lucide-external-link" class="h-4 w-4" />
            <span>Open Public Live Page</span>
          </NuxtLink>
          <button
            type="button"
            class="touch-target flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-[#52605A] hover:bg-[#EFECE4] hover:text-[#17251F]"
            @click="handleLogout"
          >
            <UIcon name="i-lucide-log-out" class="h-4 w-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <!-- Main Content -->
      <div class="flex min-w-0 flex-1 flex-col pb-20 md:pb-6">
        <header
          class="flex items-center justify-between gap-2 border-b border-[#E4E0D6] bg-white px-4 py-3 sm:px-6"
        >
          <div class="flex min-w-0 items-center gap-2 md:hidden">
            <div
              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#203D32] text-white"
            >
              <UIcon name="i-lucide-sparkles" class="h-4 w-4" />
            </div>
            <span class="truncate font-bold">
              {{ auth.session?.membership.businessName ?? 'SalonLive' }}
            </span>
          </div>
          <p class="hidden text-sm font-medium text-[#52605A] md:block">
            {{ auth.session?.membership.locationName ?? 'Salon Admin' }} • Signed in as
            <span class="font-semibold text-[#17251F]">{{ auth.session?.user.displayName }}</span>
          </p>
          <div class="flex items-center gap-2">
            <NuxtLink
              to="/admin/orders"
              class="touch-target inline-flex items-center justify-center rounded-xl border border-[#E4E0D6] px-2.5 text-sm text-[#52605A] md:hidden"
              aria-label="Pickup orders"
            >
              <UIcon name="i-lucide-package-check" class="h-4 w-4" />
            </NuxtLink>
            <NuxtLink
              to="/admin/products"
              class="touch-target inline-flex items-center justify-center rounded-xl border border-[#E4E0D6] px-2.5 text-sm text-[#52605A] md:hidden"
              aria-label="Shop products"
            >
              <UIcon name="i-lucide-shopping-bag" class="h-4 w-4" />
            </NuxtLink>
            <NuxtLink
              to="/admin/settings"
              class="touch-target inline-flex items-center justify-center rounded-xl border border-[#E4E0D6] px-2.5 text-sm text-[#52605A] md:hidden"
              aria-label="Salon settings"
            >
              <UIcon name="i-lucide-settings" class="h-4 w-4" />
            </NuxtLink>
            <UButton
              color="neutral"
              variant="outline"
              size="sm"
              class="min-h-11 md:hidden"
              icon="i-lucide-log-out"
              @click="handleLogout"
            >
              Sign Out
            </UButton>
          </div>
        </header>

        <main class="min-w-0 flex-1 px-4 py-5 sm:px-6">
          <slot />
        </main>
      </div>
    </div>

    <!-- Mobile Bottom Tabs -->
    <nav
      aria-label="Mobile admin navigation"
      class="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[#E4E0D6] bg-white px-1 py-1 md:hidden"
    >
      <NuxtLink
        v-for="item in mobileTabs"
        :key="item.to"
        :to="item.to"
        class="touch-target flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[11px] font-medium"
        :class="route.path === item.to ? 'text-[#203D32] font-bold' : 'text-[#52605A]'"
      >
        <UIcon :name="item.icon" class="h-5 w-5" />
        <span class="truncate">{{ item.label }}</span>
      </NuxtLink>
    </nav>
  </div>
</template>
