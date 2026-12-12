<script setup lang="ts">
import QRCode from 'qrcode';

const props = defineProps<{
  slug: string;
  displayName: string;
}>();

const qrDataUrl = ref('');
const posterCanvas = ref<HTMLCanvasElement | null>(null);

const publicUrl = computed(() => {
  if (import.meta.client) {
    return `${window.location.origin}/b/${props.slug}`;
  }
  return `/b/${props.slug}`;
});

async function generateQr() {
  if (!import.meta.client || !props.slug) return;
  qrDataUrl.value = await QRCode.toDataURL(publicUrl.value, {
    width: 360,
    margin: 2,
    color: {
      dark: '#17251F',
      light: '#FFFFFF',
    },
  });
}

onMounted(() => void generateQr());
watch(publicUrl, () => void generateQr());

async function downloadPosterPng() {
  if (!qrDataUrl.value) return;
  const canvas = posterCanvas.value ?? document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 1200;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background
  ctx.fillStyle = '#F7F6F2';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Top dark emerald header band
  ctx.fillStyle = '#203D32';
  ctx.fillRect(0, 0, canvas.width, 240);

  ctx.fillStyle = '#F7F6F2';
  ctx.textAlign = 'center';
  ctx.font = 'bold 44px Inter, sans-serif';
  ctx.fillText(props.displayName, 450, 118);

  ctx.fillStyle = '#C59B43';
  ctx.font = '600 28px Inter, sans-serif';
  ctx.fillText('CHECK LIVE WALK-IN STATUS', 450, 178);

  // White QR card
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(150, 310, 600, 620);

  const img = new Image();
  img.src = qrDataUrl.value;
  await new Promise<void>((resolve) => {
    img.onload = () => resolve();
  });
  ctx.drawImage(img, 230, 355, 440, 440);

  ctx.fillStyle = '#17251F';
  ctx.font = 'bold 30px Inter, sans-serif';
  ctx.fillText('Scan before walking in!', 450, 865);

  ctx.fillStyle = '#52605A';
  ctx.font = '22px Inter, sans-serif';
  ctx.fillText(publicUrl.value, 450, 1020);
  ctx.fillText('Powered by SalonLive • No app install required', 450, 1075);

  const link = document.createElement('a');
  link.download = `${props.slug}-live-qr-poster.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

function printPoster() {
  window.print();
}
</script>

<template>
  <section class="rounded-2xl border border-[#E4E0D6] bg-white p-4 sm:p-5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 class="text-base font-bold text-[#17251F]">Printable Door / Mirror QR Poster</h2>
        <p class="text-xs text-[#52605A]">
          Walk-in customers can scan this code to see if chairs are free right now.
        </p>
      </div>
    </div>

    <div
      id="printable-qr-poster"
      class="mt-4 flex flex-col items-center rounded-2xl border border-[#E4E0D6] bg-[#F7F6F2] p-5 text-center"
    >
      <p class="text-sm font-bold text-[#203D32]">{{ displayName }}</p>
      <p class="mt-0.5 text-xs font-semibold uppercase tracking-wider text-[#52605A]">
        Scan for Live Walk-In Status
      </p>
      <div class="mt-3 rounded-2xl bg-white p-3 shadow-xs">
        <img
          v-if="qrDataUrl"
          :src="qrDataUrl"
          :alt="`QR code for ${displayName} live status`"
          class="h-44 w-44"
        />
        <div v-else class="h-44 w-44 animate-pulse rounded-xl bg-[#EFECE4]" />
      </div>
      <p class="mt-3 break-all text-xs font-medium text-[#52605A]">{{ publicUrl }}</p>
    </div>

    <canvas ref="posterCanvas" class="hidden" />

    <div class="mt-3 flex flex-wrap gap-2">
      <UButton
        color="primary"
        variant="solid"
        class="min-h-11 flex-1"
        icon="i-lucide-download"
        :disabled="!qrDataUrl"
        @click="downloadPosterPng"
      >
        Download QR Poster (PNG)
      </UButton>
      <UButton
        color="neutral"
        variant="outline"
        class="min-h-11"
        icon="i-lucide-printer"
        @click="printPoster"
      >
        Print
      </UButton>
    </div>
  </section>
</template>
