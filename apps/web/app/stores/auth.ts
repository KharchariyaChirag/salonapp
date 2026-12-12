import type { AuthSessionDto } from '@salonlive/shared';
import { defineStore } from 'pinia';

export const useAuthStore = defineStore('auth', () => {
  const session = ref<AuthSessionDto | null>(null);
  const initialized = ref(false);
  const loading = ref(false);

  const isAuthenticated = computed(() => session.value !== null);
  const role = computed(() => session.value?.membership.role ?? null);
  const csrfToken = computed(() => session.value?.csrfToken ?? null);

  async function fetchMe(force = false): Promise<AuthSessionDto | null> {
    if (initialized.value && !force) {
      return session.value;
    }
    loading.value = true;
    try {
      const config = useRuntimeConfig();
      const data = import.meta.server
        ? await $fetch<AuthSessionDto>(`${config.apiProxyTarget}${config.public.apiBase}/auth/me`, {
            headers: useRequestHeaders(['cookie']),
          })
        : await $fetch<AuthSessionDto>(`${config.public.apiBase}/auth/me`, {
            credentials: 'include',
          });
      session.value = data;
      return data;
    } catch {
      session.value = null;
      return null;
    } finally {
      initialized.value = true;
      loading.value = false;
    }
  }

  async function login(identifier: string, password: string): Promise<AuthSessionDto> {
    const config = useRuntimeConfig();
    const data = await $fetch<AuthSessionDto>(`${config.public.apiBase}/auth/login`, {
      method: 'POST',
      credentials: 'include',
      body: { identifier, password },
    });
    session.value = data;
    initialized.value = true;
    return data;
  }

  async function logout(): Promise<void> {
    const config = useRuntimeConfig();
    try {
      await $fetch(`${config.public.apiBase}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
        headers: csrfToken.value ? { 'X-CSRF-Token': csrfToken.value } : {},
      });
    } finally {
      session.value = null;
      initialized.value = true;
    }
  }

  return {
    session,
    initialized,
    loading,
    isAuthenticated,
    role,
    csrfToken,
    fetchMe,
    login,
    logout,
  };
});
