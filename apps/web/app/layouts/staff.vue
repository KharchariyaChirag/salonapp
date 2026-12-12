<script setup lang="ts">
const auth = useAuthStore();

const route = useRoute();

const tabs = [
  { label: 'Home', to: '/staff', icon: 'i-lucide-home' },
  { label: 'Quick Add', to: '/staff#quick-add', icon: 'i-lucide-plus-circle' },
  { label: 'History', to: '/staff/history', icon: 'i-lucide-calendar' },
];

async function handleLogout() {
  await auth.logout();
  await navigateTo('/login');
}
</script>

<template>
  <div class="min-h-screen bg-[#F7F6F2] pb-20 text-[#17251F]">
    <header class="border-b border-[#E4E0D6] bg-white px-4 py-3">
      <div class="mx-auto flex max-w-2xl items-center justify-between gap-2">
        <NuxtLink to="/staff" class="flex min-w-0 items-center gap-2">
          <div
            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#203D32] text-white"
          >
            <UIcon name="i-lucide-scissors" class="h-4 w-4" />
          </div>
          <div class="min-w-0">
            <p class="truncate text-sm font-bold leading-tight">
              {{ auth.session?.membership.businessName ?? 'SalonLive Staff' }}
            </p>
            <p class="truncate text-[11px] text-[#52605A]">
              {{ auth.session?.user.displayName ?? 'Stylist' }}
            </p>
          </div>
        </NuxtLink>
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          class="min-h-11 shrink-0"
          icon="i-lucide-log-out"
          @click="handleLogout"
        >
          Sign Out
        </UButton>
      </div>
    </header>

    <main class="mx-auto max-w-2xl px-4 py-5">
      <slot />
    </main>

    <nav
      aria-label="Employee bottom navigation"
      class="fixed inset-x-0 bottom-0 z-30 border-t border-[#E4E0D6] bg-white"
    >
      <div class="mx-auto grid max-w-2xl grid-cols-3 px-2 py-1">
        <NuxtLink
          v-for="tab in tabs"
          :key="tab.to"
          :to="tab.to"
          class="touch-target flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[11px] font-medium"
          :class="route.path === tab.to ? 'font-bold text-[#203D32]' : 'text-[#52605A]'"
        >
          <UIcon :name="tab.icon" class="h-5 w-5" />
          <span>{{ tab.label }}</span>
        </NuxtLink>
      </div>
    </nav>
  </div>
</template>
