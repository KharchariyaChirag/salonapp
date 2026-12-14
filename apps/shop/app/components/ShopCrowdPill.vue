<script setup lang="ts">
import type { CrowdLevel } from '@salonlive/shared';

const props = defineProps<{
  isOpen: boolean;
  crowdLevel: CrowdLevel;
  updatedAtUtc?: string | null;
  staleAfterMinutes?: number;
  liveConnected?: boolean;
}>();

const isStale = computed(() => {
  if (!props.updatedAtUtc || !props.isOpen) return false;
  const ms = Date.now() - new Date(props.updatedAtUtc).getTime();
  return Number.isFinite(ms) && ms > (props.staleAfterMinutes ?? 30) * 60_000;
});

const badge = computed(() => {
  if (!props.isOpen || props.crowdLevel === 'CLOSED') {
    return {
      label: 'Closed',
      icon: 'i-lucide-moon',
      cls: 'bg-slate-200 text-slate-700',
      dot: 'bg-slate-500',
    };
  }
  switch (props.crowdLevel) {
    case 'QUIET':
      return {
        label: isStale.value ? 'Open • Quiet (Older)' : 'Open • Quiet',
        icon: 'i-lucide-sparkles',
        cls: 'bg-[#E6F6EE] text-[#146B43]',
        dot: 'bg-[#1E8E5A]',
      };
    case 'MODERATE':
      return {
        label: 'Open • Moderate',
        icon: 'i-lucide-clock',
        cls: 'bg-[#FEF4E6] text-[#9A5B13]',
        dot: 'bg-[#D98218]',
      };
    case 'BUSY':
      return {
        label: 'Open • Busy',
        icon: 'i-lucide-users',
        cls: 'bg-[#FDEEE9] text-[#A93918]',
        dot: 'bg-[#D95326]',
      };
    case 'FULL':
      return {
        label: 'Open • Full',
        icon: 'i-lucide-alert-circle',
        cls: 'bg-[#FDECEC] text-[#991B1B]',
        dot: 'bg-[#C42B2B]',
      };
    default:
      return {
        label: 'Open',
        icon: 'i-lucide-help-circle',
        cls: 'bg-[#EFECE4] text-[#52605A]',
        dot: 'bg-slate-500',
      };
  }
});
</script>

<template>
  <span
    class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold"
    :class="badge.cls"
  >
    <span
      class="h-1.5 w-1.5 rounded-full"
      :class="liveConnected && !isStale && isOpen ? 'bg-[#1E8E5A]' : badge.dot"
    />
    <UIcon :name="badge.icon" class="h-3.5 w-3.5 shrink-0" />
    <span>{{ badge.label }}</span>
  </span>
</template>
