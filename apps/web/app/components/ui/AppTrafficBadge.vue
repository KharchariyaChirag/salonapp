<script setup lang="ts">
import type { CrowdLevel } from '@salonlive/shared';
import { EN_PUBLIC_MESSAGES } from '~/i18n/messages';

const props = defineProps<{
  level: CrowdLevel;
}>();

const iconsAndClasses: Record<CrowdLevel, { icon: string; badgeClass: string }> = {
  QUIET: {
    icon: 'i-lucide-sparkles',
    badgeClass: 'bg-[#E6F6EE] text-[#146B43] border-[#1E8E5A]/30',
  },
  MODERATE: {
    icon: 'i-lucide-clock',
    badgeClass: 'bg-[#FEF3DF] text-[#9A580B] border-[#D98218]/30',
  },
  BUSY: {
    icon: 'i-lucide-users',
    badgeClass: 'bg-[#FDECE6] text-[#A83816] border-[#D95326]/30',
  },
  FULL: {
    icon: 'i-lucide-alert-circle',
    badgeClass: 'bg-[#FDE8E8] text-[#9B1C1C] border-[#C42B2B]/30',
  },
  CLOSED: {
    icon: 'i-lucide-moon',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  UNKNOWN: {
    icon: 'i-lucide-help-circle',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
  },
};

const current = computed(() => ({
  ...iconsAndClasses[props.level],
  label: EN_PUBLIC_MESSAGES.crowdLabels[props.level].label,
}));
</script>

<template>
  <span
    class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold"
    :class="current.badgeClass"
  >
    <UIcon :name="current.icon" class="h-4 w-4" aria-hidden="true" />
    <span>{{ current.label }}</span>
  </span>
</template>
