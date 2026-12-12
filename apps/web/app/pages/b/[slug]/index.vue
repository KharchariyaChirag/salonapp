<script setup lang="ts">
import type { PublicBrandingDto, PublicTrafficDto, TrafficWsServerMessage } from '@salonlive/shared';
import { EN_PUBLIC_MESSAGES } from '~/i18n/messages';

definePageMeta({ layout: 'public' });

const route = useRoute();
const config = useRuntimeConfig();
const msg = EN_PUBLIC_MESSAGES;
const slug = computed(() => String(route.params.slug ?? '').trim().toLowerCase());

const loading = ref(true);
const unavailable = ref(false);
const traffic = ref<PublicTrafficDto | null>(null);
const branding = ref<PublicBrandingDto | null>(null);
const isConnected = ref(false);
const nowMs = ref(Date.now());
const copied = ref(false);

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
const installPrompt = ref<BeforeInstallPromptEvent | null>(null);
const installDismissed = ref(false);

useHead(() => ({
  title: branding.value
    ? `${branding.value.displayName} — Live Status`
    : 'SalonLive — Live Walk-In Status',
}));

let ws: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let reconnectAttempt = 0;
let unmounted = false;

const isStale = computed(() => {
  if (!traffic.value) return false;
  const updatedMs = new Date(traffic.value.updatedAtUtc).getTime();
  return nowMs.value - updatedMs > traffic.value.staleAfterMinutes * 60_000;
});

function applySnapshot(next: PublicTrafficDto) {
  if (!traffic.value || next.version >= traffic.value.version) {
    traffic.value = next;
    unavailable.value = false;
  }
}

async function fetchBranding() {
  if (!slug.value) return;
  try {
    const url = import.meta.server
      ? `${config.apiProxyTarget}${config.public.apiBase}/public/locations/${encodeURIComponent(slug.value)}/branding`
      : `${config.public.apiBase}/public/locations/${encodeURIComponent(slug.value)}/branding`;
    branding.value = await $fetch<PublicBrandingDto>(url);
  } catch {
    // Handled via traffic snapshot / unavailable state
  }
}

async function fetchSnapshot() {
  if (!slug.value) return;
  try {
    const data = await $fetch<PublicTrafficDto>(
      `${config.public.apiBase}/public/locations/${encodeURIComponent(slug.value)}/traffic`,
    );
    applySnapshot(data);
  } catch {
    if (!traffic.value) {
      unavailable.value = true;
    }
  } finally {
    loading.value = false;
  }
}

function scheduleReconnect() {
  if (unmounted || unavailable.value) return;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  const baseMs = Math.min(30_000, 1000 * 2 ** reconnectAttempt);
  const jitterMs = Math.floor(Math.random() * 500);
  reconnectAttempt = Math.min(reconnectAttempt + 1, 5);
  reconnectTimer = setTimeout(() => {
    connectWebSocket();
  }, baseMs + jitterMs);
}

function connectWebSocket() {
  if (unmounted || !import.meta.client || !slug.value) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${proto}//${window.location.host}${config.public.wsPath}`;

  try {
    ws = new WebSocket(wsUrl);
  } catch {
    isConnected.value = false;
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    isConnected.value = true;
    reconnectAttempt = 0;
    // Subscribe BEFORE fetching snapshot so no updates are missed
    ws?.send(JSON.stringify({ type: 'subscribe', slug: slug.value }));
    void fetchSnapshot();
  };

  ws.onmessage = (event) => {
    try {
      const msgFrame = JSON.parse(String(event.data)) as TrafficWsServerMessage;
      if (msgFrame.type === 'subscribed' || msgFrame.type === 'traffic_updated') {
        applySnapshot(msgFrame.data);
        loading.value = false;
      } else if (msgFrame.type === 'location_unavailable') {
        unavailable.value = true;
        traffic.value = null;
        isConnected.value = false;
        loading.value = false;
        ws?.close();
      }
    } catch {
      // Ignore malformed frame
    }
  };

  ws.onclose = () => {
    isConnected.value = false;
    scheduleReconnect();
  };

  ws.onerror = () => {
    isConnected.value = false;
  };
}

function onVisibilityChange() {
  if (document.visibilityState === 'visible') {
    void fetchSnapshot();
    if (!isConnected.value) {
      connectWebSocket();
    }
  }
}

function onBeforeInstallPrompt(e: Event) {
  e.preventDefault();
  installPrompt.value = e as BeforeInstallPromptEvent;
}

async function triggerInstall() {
  if (!installPrompt.value) return;
  await installPrompt.value.prompt();
  await installPrompt.value.userChoice;
  installPrompt.value = null;
}

await fetchBranding();

onMounted(async () => {
  connectWebSocket();
  await fetchSnapshot();
  tickTimer = setInterval(() => {
    nowMs.value = Date.now();
  }, 15_000);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
});

onBeforeUnmount(() => {
  unmounted = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (tickTimer) clearInterval(tickTimer);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
  ws?.close();
  ws = null;
});

async function shareStatus() {
  if (!traffic.value) return;
  const url = window.location.href;
  if (navigator.share) {
    try {
      await navigator.share({
        title: `${traffic.value.displayName} — Live Status`,
        text: 'Check live walk-in wait status before heading to the salon:',
        url,
      });
      return;
    } catch {
      // Fallback to clipboard copy
    }
  }
  await navigator.clipboard?.writeText(url);
  copied.value = true;
  setTimeout(() => {
    copied.value = false;
  }, 2500);
}
</script>

<template>
  <div class="space-y-4">
    <AppStateSkeleton v-if="loading && !traffic" :lines="4" />

    <AppEmptyState
      v-else-if="unavailable || !traffic"
      icon="i-lucide-store"
      :title="msg.unavailableTitle"
      :description="msg.unavailableDescription"
    />

    <template v-else>
      <AppStatusBanner
        v-if="!isConnected"
        variant="warning"
        :title="msg.pausedTitle"
        :message="msg.pausedMessage"
        :retry-label="msg.refreshNow"
        @retry="fetchSnapshot"
      />

      <AppStatusBanner
        v-else-if="isStale && traffic.isOpen"
        variant="warning"
        :title="msg.staleBannerTitle"
        :message="`Last verified over ${traffic.staleAfterMinutes} minutes ago. Please confirm directly with the business.`"
      />

      <TrafficStatusCard
        :traffic="traffic"
        :is-connected="isConnected"
        :is-stale="isStale"
      />

      <div class="flex flex-col gap-2.5 sm:flex-row">
        <UButton
          color="primary"
          variant="solid"
          block
          class="min-h-12"
          icon="i-lucide-share-2"
          @click="shareStatus"
        >
          {{ copied ? msg.linkCopied : msg.shareButton }}
        </UButton>
      </div>

      <!-- Optional, Non-Blocking PWA Install Banner -->
      <div
        v-if="installPrompt && !installDismissed"
        class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4 text-sm"
      >
        <div>
          <p class="font-semibold text-[#17251F]">{{ msg.installTitle }}</p>
          <p class="text-xs text-[#52605A]">{{ msg.installDescription }}</p>
        </div>
        <div class="flex items-center gap-2">
          <UButton color="primary" size="sm" class="min-h-10" @click="triggerInstall">
            {{ msg.installButton }}
          </UButton>
          <button
            type="button"
            class="touch-target px-2 text-xs text-[#52605A]"
            aria-label="Dismiss install prompt"
            @click="installDismissed = true"
          >
            Dismiss
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
