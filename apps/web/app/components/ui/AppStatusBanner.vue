<script setup lang="ts">
defineProps<{
  variant: 'info' | 'warning' | 'error' | 'demo';
  title: string;
  message: string;
  retryLabel?: string;
}>();

defineEmits<{
  retry: [];
}>();

const styles: Record<'info' | 'warning' | 'error' | 'demo', string> = {
  info: 'border-emerald-200 bg-emerald-50 text-emerald-950',
  warning: 'border-amber-300 bg-amber-50 text-amber-950',
  error: 'border-red-300 bg-red-50 text-red-950',
  demo: 'border-[#C59B43]/50 bg-[#FFFBF0] text-[#17251F]',
};

const icons: Record<'info' | 'warning' | 'error' | 'demo', string> = {
  info: 'i-lucide-info',
  warning: 'i-lucide-wifi-off',
  error: 'i-lucide-alert-circle',
  demo: 'i-lucide-flask-conical',
};
</script>

<template>
  <div
    role="status"
    class="flex flex-col gap-3 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
    :class="styles[variant]"
  >
    <div class="flex items-start gap-3">
      <UIcon :name="icons[variant]" class="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div>
        <p class="font-semibold">{{ title }}</p>
        <p class="opacity-90">{{ message }}</p>
      </div>
    </div>
    <UButton
      v-if="retryLabel"
      size="md"
      color="neutral"
      variant="outline"
      class="min-h-11 shrink-0 self-start sm:self-center"
      @click="$emit('retry')"
    >
      {{ retryLabel }}
    </UButton>
  </div>
</template>
