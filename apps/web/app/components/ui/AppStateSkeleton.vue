<script setup lang="ts">
withDefaults(
  defineProps<{
    lines?: number;
  }>(),
  { lines: 3 },
);
</script>

<template>
  <div class="space-y-3 rounded-2xl border border-[#E4E0D6] bg-white p-4" aria-busy="true">
    <div class="h-4 w-1/3 animate-pulse rounded-md bg-[#EFECE4]" />
    <div
      v-for="idx in lines"
      :key="idx"
      class="h-3 animate-pulse rounded-md bg-[#EFECE4]"
      :class="idx === lines ? 'w-2/3' : 'w-full'"
    />
  </div>
</template>
