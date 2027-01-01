import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { toast } from 'sonner';
import { login } from '@/lib/api/auth';
import { afterSignIn, withParam } from '@/utils/address';
import { drfMessages } from '@/utils/handleDRFError';
import { ROLE_BASE } from '@/constants/roles';
import { AuthShell } from './AuthShell';
import { AUTH_BUTTON, AUTH_FIELD, AUTH_LABEL } from './styles';

const loginSchema = z.object({
  email: z.string().min(1, { message: 'Email is required' })
    .email({ message: 'Enter a valid email address' }),
  password: z.string().min(1, { message: 'Password is required' })
});

export function LoginForm() {
  const [searchParams, setSearchParams] = useSearchParams();

  // Set by `reconcileRole` when the server's role no longer matches the stored one.
  useEffect(() => {
    if (searchParams.get('reason') === 'role-changed') {
      // A tick later: the Toaster subscribes in its own effect.
      setTimeout(() => {
        toast.info('Your role was updated — please log in again to continue.');
      }, 0);
      setSearchParams(withParam('reason', null), { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loginForm = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' }
  });
  const { isSubmitting: sending, errors } = loginForm.formState;

  const handleLogin = async (values: z.infer<typeof loginSchema>) => {
    try {
      const user = await login({ email: values.email.trim(), password: values.password });
      // A full page load, so nothing cached for the last person is left.
      window.location.assign(afterSignIn(searchParams.get('next'), ROLE_BASE[user.role]));
    } catch (error) {
      loginForm.setError('root', { message: drfMessages(error).join(' ') || 'Sign in failed. Check your connection and try again.' });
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
                  <Input type="email" autoComplete="email" placeholder="name@ksg.ac.ke" className={AUTH_FIELD} {...field} readOnly={sending} />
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
                  <PasswordInput autoComplete="current-password" className={AUTH_FIELD} {...field} readOnly={sending} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
          <Button type="submit" className={AUTH_BUTTON} disabled={sending}>{sending ? 'Signing in…' : 'Sign in'}</Button>
        </form>
      </Form>
      <p className="text-center text-ui">
        <span className="text-text-muted">First time here?</span>{' '}
        <Link to="/forgot-password?first=1" className="font-semibold text-link">Set up your password</Link>
      </p>
    </AuthShell>
  );
}
