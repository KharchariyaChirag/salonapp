<script setup lang="ts">
import type { PublicTrafficDto } from '@salonlive/shared';
import { EN_PUBLIC_MESSAGES } from '~/i18n/messages';

const props = defineProps<{
  traffic: PublicTrafficDto;
  isConnected?: boolean;
  isStale?: boolean;
}>();

const msg = EN_PUBLIC_MESSAGES;

const levelPercent: Record<PublicTrafficDto['crowdLevel'], number> = {
  CLOSED: 0,
  UNKNOWN: 0,
  QUIET: 25,
  MODERATE: 52,
  BUSY: 78,
  FULL: 96,
};

const levelColor: Record<PublicTrafficDto['crowdLevel'], string> = {
  CLOSED: '#64748B',
  UNKNOWN: '#64748B',
  QUIET: '#1E8E5A',
  MODERATE: '#D98218',
  BUSY: '#D95326',
  FULL: '#C42B2B',
};

const effectiveLevel = computed(() =>
  !props.traffic.isOpen ? 'CLOSED' : props.traffic.crowdLevel,
);

const arcLength = 157;
const strokeDashoffset = computed(() => {
  const pct = levelPercent[effectiveLevel.value];
  return arcLength - (arcLength * pct) / 100;
});

const updatedLabel = computed(() => {
  const d = new Date(props.traffic.updatedAtUtc);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
});
</script>

<template>
  <section
    class="rounded-3xl border border-[#E4E0D6] bg-white p-5 shadow-xs sm:p-6"
    :aria-label="`Live status for ${traffic.displayName}`"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <p class="text-xs font-medium uppercase tracking-wider text-[#52605A]">
          {{ msg.liveStatusHeading }}
        </p>
        <h2 class="text-xl font-bold text-[#17251F]">{{ traffic.displayName }}</h2>
      </div>
      <span
        class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide"
        :class="
          traffic.isOpen
            ? 'bg-[#E6F6EE] text-[#146B43]'
            : 'bg-slate-200 text-slate-700'
        "
      >
        <span
          class="h-2 w-2 rounded-full"
          :class="traffic.isOpen ? 'bg-[#1E8E5A]' : 'bg-slate-500'"
        />
        {{ traffic.isOpen ? msg.openNow : msg.closed }}
      </span>
    </div>

    <!-- Lightweight Accessible Inline SVG Gauge -->
    <div class="my-5 flex flex-col items-center text-center" aria-live="polite">
      <svg
        viewBox="0 0 120 70"
        class="h-28 w-44"
        role="img"
        :aria-label="`Crowd gauge: ${msg.crowdLabels[effectiveLevel].summary}`"
      >
        <path
          d="M 10 60 A 50 50 0 0 1 110 60"
          fill="none"
          stroke="#EFECE4"
          stroke-width="12"
          stroke-linecap="round"
        />
        <path
          d="M 10 60 A 50 50 0 0 1 110 60"
          fill="none"
          :stroke="levelColor[effectiveLevel]"
          stroke-width="12"
          stroke-linecap="round"
          :stroke-dasharray="arcLength"
          :stroke-dashoffset="strokeDashoffset"
          class="transition-all duration-500"
        />
      </svg>

      <div class="-mt-2 flex flex-col items-center gap-2">
        <AppTrafficBadge :level="effectiveLevel" />
        <p class="max-w-xs text-base font-medium text-[#17251F]">
          {{ msg.crowdLabels[effectiveLevel].summary }}
        </p>
      </div>
    </div>

    <!-- Anonymous Staff Dots & Wait Info (hidden when Closed) -->
    <div v-if="traffic.isOpen" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div class="rounded-2xl bg-[#F7F6F2] p-3.5">
        <p class="text-xs font-medium text-[#52605A]">
          {{ traffic.resourceLabel }} {{ msg.availabilitySuffix }}
        </p>
        <div class="mt-2 flex flex-wrap items-center gap-1.5" aria-hidden="true">
          <span
            v-for="i in traffic.availableCount"
            :key="`free-${i}`"
            class="h-3.5 w-3.5 rounded-full bg-[#1E8E5A]"
          />
          <span
            v-for="i in traffic.busyCount"
            :key="`busy-${i}`"
            class="h-3.5 w-3.5 rounded-full bg-[#D95326]"
          />
        </div>
        <p class="mt-2 text-sm font-semibold tabular-nums text-[#17251F]">
          {{ traffic.availableCount }} {{ msg.freeLabel }} • {{ traffic.busyCount }}
          {{ msg.busyLabel }}
        </p>
      </div>

      <div class="rounded-2xl bg-[#F7F6F2] p-3.5">
        <p class="text-xs font-medium text-[#52605A]">{{ msg.waitingTitle }}</p>
        <p class="mt-2 text-sm font-semibold tabular-nums text-[#17251F]">
          <template v-if="traffic.waitingCount !== null">
            {{ traffic.waitingCount }} {{ msg.waitingSuffix }}
          </template>
          <template v-else>{{ msg.walkInReady }}</template>
        </p>
        <p
          v-if="traffic.estimatedWaitMin !== null && traffic.estimatedWaitMax !== null"
          class="mt-1 text-xs text-[#52605A] tabular-nums"
        >
          {{ msg.estWaitPrefix }} {{ traffic.estimatedWaitMin }}–{{ traffic.estimatedWaitMax }}
          {{ msg.minsSuffix }}
        </p>
      </div>
    </div>

    <!-- Honest Freshness Strip -->
    <div
      class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE4] pt-3 text-xs text-[#52605A]"
    >
      <div class="flex items-center gap-1.5">
        <span
          class="h-2 w-2 rounded-full"
          :class="isConnected && !isStale ? 'bg-[#1E8E5A]' : 'bg-amber-500'"
        />
        <span v-if="isConnected && !isStale">
          {{ msg.liveConnectedPrefix }} {{ updatedLabel }}
        </span>
        <span v-else-if="isStale">{{ msg.staleLabel }} {{ updatedLabel }}</span>
        <span v-else>{{ msg.offlinePrefix }} {{ updatedLabel }}</span>
      </div>
      <span class="tabular-nums">v{{ traffic.version }}</span>
    </div>
  </section>
</template>
