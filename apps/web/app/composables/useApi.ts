export function extractErrorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  if (typeof err === 'object' && err !== null) {
    const record = err as { data?: { detail?: string; title?: string }; message?: string };
    if (record.data?.detail) return record.data.detail;
    if (record.data?.title) return record.data.title;
    if (record.message) return record.message;
  }
  return fallback;
}

export function useApi() {
  const auth = useAuthStore();
  const config = useRuntimeConfig();

  async function apiFetch<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      body?: Record<string, unknown>;
      query?: Record<string, string | number | boolean | undefined>;
    } = {},
  ): Promise<T> {
    const method = options.method ?? 'GET';
    const needsCsrf = method !== 'GET';

    if (needsCsrf && !auth.csrfToken) {
      await auth.fetchMe(true);
    }

    if (import.meta.server) {
      return await $fetch<T>(`${config.apiProxyTarget}${config.public.apiBase}${path}`, {
        method,
        query: options.query,
        body: options.body,
        headers: {
          ...useRequestHeaders(['cookie']),
          ...(needsCsrf && auth.csrfToken ? { 'X-CSRF-Token': auth.csrfToken } : {}),
        },
      });
    }

    return await $fetch<T>(`${config.public.apiBase}${path}`, {
      method,
      credentials: 'include',
      query: options.query,
      body: options.body,
      headers: needsCsrf && auth.csrfToken ? { 'X-CSRF-Token': auth.csrfToken } : undefined,
    });
  }

  async function uploadBinaryFile<T>(path: string, file: File): Promise<T> {
    if (!auth.csrfToken) {
      await auth.fetchMe(true);
    }

    return await $fetch<T>(`${config.public.apiBase}${path}`, {
      method: 'POST',
      credentials: 'include',
      body: file,
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        ...(auth.csrfToken ? { 'X-CSRF-Token': auth.csrfToken } : {}),
      },
    });
  }

  return { apiFetch, uploadBinaryFile };
}
