import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { PasswordInput } from '@/components/ui/password-input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { confirmPasswordReset } from '@/lib/api/auth';
import { handleDRFError } from '@/utils/handleDRFError';
import { AuthShell } from './AuthShell';
import { AUTH_BUTTON, AUTH_FIELD, AUTH_LABEL } from './styles';

const schema = z.object({
  password: z.string().min(10, 'Use at least 10 characters'),
  confirm: z.string().min(1, 'Type the password again'),
}).refine((v) => v.password === v.confirm, { message: 'The two passwords differ', path: ['confirm'] });

type DRFBody = { token?: string[]; password?: string[] };

/** Sets a password from the uid and token in an emailed link: a forgotten one, or the first. */
export function ResetPasswordForm() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  // Kept in state, then taken out of the address bar, so the token is not left
  // in the history of a shared computer.
  const [{ uid, token }] = useState(() => ({ uid: params.get('uid') ?? '', token: params.get('token') ?? '' }));
  const [dead, setDead] = useState(!uid || !token);
  useEffect(() => {
    window.history.replaceState(null, '', '/reset-password');
  }, []);
  const [saving, setSaving] = useState(false);
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { password: '', confirm: '' } });

  const submit = async ({ password }: z.infer<typeof schema>) => {
    setSaving(true);
    try {
      toast.success(await confirmPasswordReset({ uid, token, password }));
      navigate('/login', { replace: true });
    } catch (error) {
      const body = (error as { response?: { data?: DRFBody } })?.response?.data;
      if (body?.token) setDead(true);
      else if (body?.password) form.setError('password', { message: body.password.join(' ') });
      else handleDRFError(error, { fallbackMessage: 'The password could not be changed. Try again in a moment.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <AuthShell
      title={dead ? 'This link no longer works' : 'Choose your password'}
      description={dead
        ? 'A link works once, for one hour. Ask for a new one and use the latest email.'
        : 'You will sign in with it from now on, and every other device is signed out.'}
    >
      {dead ? (
        <Button asChild className={AUTH_BUTTON}><Link to="/forgot-password">Send a new link</Link></Button>
      ) : (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submit)} className="flex flex-col gap-4">
            {(['password', 'confirm'] as const).map((name) => (
              <FormField
                key={name}
                control={form.control}
                name={name}
                render={({ field }) => (
                  <FormItem className="gap-1.5">
                    <FormLabel className={AUTH_LABEL}>{name === 'password' ? 'New password' : 'Type it again'}</FormLabel>
                    <FormControl>
                      <PasswordInput autoComplete="new-password" className={AUTH_FIELD} {...field} disabled={saving} />
                    </FormControl>
                    {name === 'password' && <span className="text-xs text-text-muted">At least 10 characters.</span>}
                    <FormMessage />
                  </FormItem>
                )}
              />
            ))}
            <Button type="submit" className={AUTH_BUTTON} disabled={saving}>{saving ? 'Saving…' : 'Set the password'}</Button>
          </form>
        </Form>
      )}
      <Link to="/login" className="text-center text-ui font-semibold text-link">Back to sign in</Link>
    </AuthShell>
  );
}
