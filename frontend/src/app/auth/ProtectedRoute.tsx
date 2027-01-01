import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { ROLE_BASE } from '@/constants/roles';
import { signInAddress } from '@/utils/address';
import type { UserRole } from '@/types';

/** Lets a signed-in person through; with `requiredRoles`, only those roles. */
export function ProtectedRoute({ children, requiredRoles }: { children: ReactNode; requiredRoles?: UserRole[] }) {
  const isAuthenticated = useAuthStore((s) => !!s.token);
  const user = useAuthStore((s) => s.user);

  if (!isAuthenticated) return <Navigate to={signInAddress()} replace />;
  if (!requiredRoles || !user || requiredRoles.includes(user.role)) return <>{children}</>;

  return (
    <div className="flex min-h-screen items-center justify-center text-center">
      <div>
        <h2 className="mb-2 text-2xl font-bold text-tone-red">Access Denied</h2>
        <p className="mb-4 text-text-body">You don't have permission to access this page.</p>
        <p className="text-sm text-text-muted">
          Required role: {requiredRoles.join(' or ')}<br />
          Your role: {user.role}
        </p>
      </div>
    </div>
  );
}

/** The app's start page: the person's own dashboard, or sign in. */
export function HomeRedirect() {
  const isAuthenticated = useAuthStore((s) => !!s.token);
  const role = useAuthStore((s) => s.user?.role);

  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <Navigate to={(role && ROLE_BASE[role]) || '/user'} replace />;
}
