import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { requestPasswordReset } from '@/lib/api/auth';
import { handleDRFError } from '@/utils/handleDRFError';
import { AuthShell } from './AuthShell';
import { AUTH_BUTTON, AUTH_FIELD, AUTH_LABEL } from './styles';

const schema = z.object({
  email: z.string().min(1, { message: 'Email is required' }).email({ message: 'Enter a valid email address' }),
});

/** Emails a link to choose a password: a forgotten one, or with `?first=1` a new account's first. */
export function ForgotPasswordForm() {
  const [params] = useSearchParams();
  const first = params.get('first') === '1';
  const [sent, setSent] = useState<string | null>(null);
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { email: '' } });
  const sending = form.formState.isSubmitting;

  const submit = async ({ email }: z.infer<typeof schema>) => {
    try {
      setSent(await requestPasswordReset(email.trim()));
    } catch (error) {
      handleDRFError(error, 'The link could not be sent. Try again in a moment.');
    }
  };

  const title = sent ? 'Check your email' : first ? 'Set up your password' : 'Forgot your password?';
  const description = sent ?? (first
    ? 'Your administrator creates your account. Enter your KSG email and we will send a link to choose your password.'
    : 'Enter the email you sign in with, and we will send a link to choose a new password.');

  return (
    <AuthShell title={title} description={description}>
      {sent ? (
        <p className="text-ui text-text-muted">
          The link works for one hour. Nothing arrived? Check your spam folder, or{' '}
          <button type="button" onClick={() => setSent(null)} className="font-semibold text-link">try again</button>.
        </p>
      ) : (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submit)} className="flex flex-col gap-4">
            <FormField
              control={form.control}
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
            <Button type="submit" className={AUTH_BUTTON} disabled={sending}>{sending ? 'Sending…' : 'Send the link'}</Button>
          </form>
        </Form>
      )}
      <Link to="/login" className="text-center text-ui font-semibold text-link">Back to sign in</Link>
    </AuthShell>
  );
}
