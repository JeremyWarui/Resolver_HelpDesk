import { useQuery } from '@tanstack/react-query';
import { getProfile } from '@/lib/api/auth';
import { reconcileRole } from '@/lib/api/client';
import { useAuthStore } from '@/stores/authStore';

/**
 * Checks the stored user against the server when a signed-in page opens.
 * A changed role signs the person out; anything else that changed is saved.
 */
export function useRoleCheck() {
  const userId = useAuthStore((s) => s.user?.id);

  useQuery({
    queryKey: ['currentUser', userId],
    queryFn: async () => {
      const profile = await getProfile();
      const { token, setUser } = useAuthStore.getState();
      if (!reconcileRole(profile.role) && token) setUser(profile, token);
      return profile.role;
    },
    enabled: userId != null,
    staleTime: 10 * 60 * 1000,
    // A failed check keeps the session. The API client handles expired tokens.
    retry: false,
  });
}
