import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { toast } from 'sonner';
import { ROLE_BASE } from '@/constants/roles';
import { AuthShell } from './AuthShell';
import { AUTH_BUTTON, AUTH_FIELD, AUTH_LABEL } from './styles';

const loginSchema = z.object({
  email: z.string().min(1, { message: 'Email is required' })
    .email({ message: 'Enter a valid email address' }),
  password: z.string().min(1, { message: 'Password is required' })
});

export function LoginForm() {
  const { login, isLoading } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  // Set by apiClient's refresh interceptor when a silent token refresh finds
  // the user's role changed server-side (promoted/demoted) — their cached
  // session was already cleared, this just explains why they landed here.
  useEffect(() => {
    if (searchParams.get('reason') === 'role-changed') {
      // Sonner's <Toaster> subscribes to the toast store in its own effect —
      // calling toast() in the same tick as this component's mount can fire
      // before that subscription exists. Defer one tick so it's never missed.
      setTimeout(() => {
        toast.info('Your role was updated — please log in again to continue.');
      }, 0);
      setSearchParams((prev) => {
        prev.delete('reason');
        return prev;
      }, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loginForm = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' }
  });

  const handleLogin = async (values: z.infer<typeof loginSchema>) => {
    try {
      const result = await login({
        email: values.email.trim(),
        password: values.password,
      });

      toast.success('Welcome back!');

      const redirectPath = (result.role && ROLE_BASE[result.role as keyof typeof ROLE_BASE]) ?? '/user';
      // A full load, not a client navigation: the dashboard reads the session
      // the store hydrates at module load, and the axios interceptor picks up
      // the new token on the way.
      window.location.assign(redirectPath);
    } catch (error: unknown) {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err?.response?.data?.message || 'Login failed. Please check your credentials.');
    }
  };

  return (
    <AuthShell title="Sign in" description="Use your KSG email.">
      <Form {...loginForm}>
        <form onSubmit={loginForm.handleSubmit(handleLogin)} className="flex flex-col gap-4">
          <FormField
            control={loginForm.control}
            name="email"
            render={({ field }) => (
              <FormItem className="gap-1.5">
                <FormLabel className={AUTH_LABEL}>Email</FormLabel>
                <FormControl>
                  <Input type="email" autoComplete="email" placeholder="name@ksg.ac.ke" className={AUTH_FIELD} {...field} disabled={isLoading} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={loginForm.control}
            name="password"
            render={({ field }) => (
              <FormItem className="gap-1.5">
                <div className="flex items-center justify-between">
                  <FormLabel className={AUTH_LABEL}>Password</FormLabel>
                  <Link to="/forgot-password" className="text-detail font-semibold text-link">Forgot password?</Link>
                </div>
                <FormControl>
                  <PasswordInput autoComplete="current-password" className={AUTH_FIELD} {...field} disabled={isLoading} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" className={AUTH_BUTTON} disabled={isLoading}>{isLoading ? 'Signing in…' : 'Sign in'}</Button>
        </form>
      </Form>
      <p className="text-center text-ui">
        <span className="text-text-muted">First time here?</span>{' '}
        <Link to="/forgot-password?first=1" className="font-semibold text-link">Set up your password</Link>
      </p>
    </AuthShell>
  );
}
