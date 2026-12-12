export default defineNuxtRouteMiddleware(async (to) => {
  const auth = useAuthStore();
  const session = await auth.fetchMe();

  if (!session) {
    return navigateTo({
      path: '/login',
      query: to.fullPath !== '/login' ? { next: to.fullPath } : undefined,
    });
  }

  if (to.path.startsWith('/admin') && session.membership.role !== 'OWNER_ADMIN') {
    return navigateTo('/staff');
  }

  if (to.path.startsWith('/staff') && session.membership.role !== 'EMPLOYEE') {
    return navigateTo('/admin');
  }
});
