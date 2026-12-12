<script setup lang="ts">
defineProps<{
  icon?: string;
  title: string;
  description: string;
  actionLabel?: string;
}>();

defineEmits<{
  action: [];
}>();
</script>

<template>
  <div
    class="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D6D0C2] bg-white px-5 py-8 text-center"
  >
    <div
      class="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#EFECE4] text-[#203D32]"
    >
      <UIcon :name="icon ?? 'i-lucide-inbox'" class="h-6 w-6" aria-hidden="true" />
    </div>
    <h3 class="text-base font-semibold text-[#17251F]">{{ title }}</h3>
    <p class="mt-1 max-w-sm text-sm text-[#52605A]">{{ description }}</p>
    <UButton
      v-if="actionLabel"
      class="mt-4 min-h-11"
      color="primary"
      variant="solid"
      @click="$emit('action')"
    >
      {{ actionLabel }}
    </UButton>
  </div>
</template>
