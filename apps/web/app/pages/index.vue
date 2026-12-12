<script setup lang="ts">
definePageMeta({ layout: false });

const portals = [
  {
    title: 'Admin Dashboard (Preview)',
    description: '1-tap crowd control, daily staff earnings summary, and setup checklist.',
    to: '/admin',
    icon: 'i-lucide-layout-dashboard',
    cta: 'Open Admin Preview',
  },
  {
    title: 'Employee Quick Log (Preview)',
    description: 'Log completed services in 2–3 taps and see today’s pay immediately.',
    to: '/staff',
    icon: 'i-lucide-scissors',
    cta: 'Open Staff Preview',
  },
  {
    title: 'Customer Live Page (Preview)',
    description: 'Zero-login public link showing real-time crowd status and free stylists.',
    to: '/b/emerald-demo',
    icon: 'i-lucide-radio',
    cta: 'Open Public Preview',
  },
];
</script>

<template>
  <div class="min-h-screen bg-[#F7F6F2] px-4 py-10 text-[#17251F]">
    <div class="mx-auto max-w-4xl space-y-8">
      <header class="space-y-3 text-center">
        <span
          class="inline-flex items-center gap-2 rounded-full border border-[#C59B43]/40 bg-white px-3.5 py-1 text-xs font-semibold text-[#203D32]"
        >
          <UIcon name="i-lucide-sparkles" class="h-4 w-4 text-[#C59B43]" />
          Phase 0 Foundation Preview
        </span>
        <h1 class="text-3xl font-bold tracking-tight sm:text-4xl">
          SalonLive — Simple Salon Pay &amp; Live Walk-In Status
        </h1>
        <p class="mx-auto max-w-2xl text-base text-[#52605A]">
          Fast mobile-first tracking for salon owners and stylists, plus an instant live crowd link
          for walk-in customers.
        </p>
      </header>

      <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
        <article
          v-for="portal in portals"
          :key="portal.to"
          class="flex flex-col justify-between rounded-2xl border border-[#E4E0D6] bg-white p-5 shadow-xs"
        >
          <div>
            <div
              class="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-[#203D32] text-white"
            >
              <UIcon :name="portal.icon" class="h-5 w-5" />
            </div>
            <h2 class="text-lg font-bold">{{ portal.title }}</h2>
            <p class="mt-1.5 text-sm text-[#52605A]">{{ portal.description }}</p>
          </div>
          <UButton
            :to="portal.to"
            color="primary"
            variant="solid"
            block
            class="mt-5 min-h-11"
          >
            {{ portal.cta }}
          </UButton>
        </article>
      </div>

      <div class="text-center">
        <UButton to="/login" color="neutral" variant="outline" class="min-h-11">
          Go to Staff &amp; Admin Sign In
        </UButton>
      </div>
    </div>
  </div>
</template>
