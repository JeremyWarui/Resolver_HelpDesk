import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import { Suspense, lazy } from "react";
import { Toaster } from "./components/ui/sonner";
import { HomeRedirect, ProtectedRoute } from "./app/auth/ProtectedRoute";
import { LoginForm } from "./app/auth/LoginForm";
import { ForgotPasswordForm } from "./app/auth/ForgotPasswordForm";
import { ResetPasswordForm } from "./app/auth/ResetPasswordForm";
import { DashboardShell } from "./app/dashboard/DashboardShell";
import { NotFoundPage } from "./app/NotFoundPage";
import { SkeletonRows } from "./components/shared/feedback/EmptyState";
import { useRegisterSW } from 'virtual:pwa-register/react';
import { ROLE_BASE } from "./constants/roles";
import type { UserRole } from "./types";

const RoleSections = lazy(() => import("./app/dashboard/RoleSections").then(m => ({ default: m.RoleSections })));
const ProfilePage = lazy(() => import("./features/shared/ProfilePage").then(m => ({ default: m.ProfilePage })));

const RouteLoading = () => <SkeletonRows label="Loading…" className="min-h-svh bg-sheet p-6" />;

const App = () => {
  useRegisterSW({ immediate: true });

  return (
    <Router>
      <Suspense fallback={<RouteLoading />}>
        <Routes>
          <Route path="/login" element={<LoginForm />} />
          <Route path="/forgot-password" element={<ForgotPasswordForm />} />
          <Route path="/reset-password" element={<ResetPasswordForm />} />

          <Route element={<DashboardShell />}>
            {(Object.keys(ROLE_BASE) as UserRole[]).map((role) => (
              <Route
                key={role}
                path={`${ROLE_BASE[role]}/*`}
                element={
                  // Every role may raise tickets, so the requester's pages admit anyone signed in.
                  <ProtectedRoute requiredRoles={role === 'user' ? undefined : [role]}>
                    <RoleSections role={role} />
                  </ProtectedRoute>
                }
              />
            ))}
            <Route
              path="/profile"
              element={
                <ProtectedRoute>
                  <ProfilePage />
                </ProtectedRoute>
              }
            />
          </Route>

          <Route path="/" element={<HomeRedirect />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
      {/* Left of centre, clear of the side panel on a computer; on a phone, below the panel's buttons. */}
      <Toaster richColors position="top-center" mobileOffset={{ top: 68 }} className="sm:-ml-20!" />
    </Router>
  );
};

export default App;
