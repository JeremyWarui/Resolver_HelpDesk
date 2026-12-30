import { Outlet } from 'react-router-dom';
import { useRoleCheck } from '@/hooks/useRoleCheck';

/** Wraps every signed-in page, and checks the stored role is still right. */
export function DashboardShell() {
  useRoleCheck();
  return <Outlet />;
}
