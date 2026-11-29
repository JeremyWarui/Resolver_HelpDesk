import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { AppShell } from '@/components/layout/AppShell';
import { Initials } from '@/components/shared/data/Initials';
import { SideField } from '@/components/shared/forms/SideForm';
import { FIELD } from '@/components/shared/forms/field';
import { changePassword, updatePhone } from '@/lib/api/auth';
import { useAuthStore } from '@/stores/authStore';
import { ROLE_SHORT } from '@/constants/roles';
import { drfMessages } from '@/utils/handleDRFError';
import { formatPhoneLocal } from '@/utils/phone';

const CARD = 'flex flex-col gap-3.5 rounded-lg border border-card-border bg-card p-4.5';
const FIXED = `${FIELD} bg-row-group text-text-muted`;

/** The signed-in account (N9): its phone, which fills in the contact on new requests, and its password. The rest is the administrator's. */
export function ProfilePage() {
  const user = useAuthStore((s) => s.user);
  const [phone, setPhone] = useState(() => formatPhoneLocal(user?.phone));
  const [saving, setSaving] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [changing, setChanging] = useState(false);
  if (!user) return null;

  async function savePhone(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await updatePhone(phone.trim());
      setPhone(formatPhoneLocal(saved.phone));
      toast.success('Your phone is saved.');
    } catch (error) {
      toast.error(drfMessages(error).join(' ') || 'Your phone did not save.');
    } finally {
      setSaving(false);
    }
  }

  async function savePassword(e: FormEvent) {
    e.preventDefault();
    setChanging(true);
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      toast.success('Your password is changed. Other devices are signed out.');
    } catch (error) {
      toast.error(drfMessages(error).join(' ') || 'Your password did not change.');
    } finally {
      setChanging(false);
    }
  }

  return (
    <AppShell subtitle="Your details and password">
      <div className="grid max-w-260 items-start gap-3.5 px-5 py-4 md:grid-cols-2">
        <form onSubmit={savePhone} aria-label="Your details" className={CARD}>
          <div className="flex items-center gap-3.5">
            <Initials name={user.full_name} className="size-13 bg-tone-pink text-lg font-bold text-white" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <h2 className="truncate text-lg leading-natural font-extrabold tracking-[-0.02em]">{user.full_name}</h2>
              <span className="text-ui text-text-muted">{ROLE_SHORT[user.role]}{user.home_campus_name && ` · ${user.home_campus_name} campus`}</span>
            </div>
          </div>
          <SideField label="Full name" htmlFor="profile-name"><Input id="profile-name" value={user.full_name} readOnly className={FIXED} /></SideField>
          <div className="flex flex-col gap-1.5">
            <SideField label="Phone" htmlFor="profile-phone">
              <Input id="profile-phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0712 345 678" className={FIELD} />
            </SideField>
            <span className="text-xs text-text-muted">Filled in as the contact on your new requests.</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <SideField label="Email" htmlFor="profile-email"><Input id="profile-email" value={user.email} readOnly className={FIXED} /></SideField>
            <SideField label="Campus" htmlFor="profile-campus"><Input id="profile-campus" value={user.home_campus_name ?? '—'} readOnly className={FIXED} /></SideField>
          </div>
          <span className="text-xs text-text-muted">Name, email and campus are set by the administrator.</span>
          <div className="flex justify-end"><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</Button></div>
        </form>

        <form onSubmit={savePassword} aria-label="Password" className={CARD}>
          <h2 className="text-sm font-bold">Password</h2>
          <SideField label="Current password" htmlFor="profile-current">
            <PasswordInput id="profile-current" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={FIELD} />
          </SideField>
          <div className="flex flex-col gap-1.5">
            <SideField label="New password" htmlFor="profile-new">
              <PasswordInput id="profile-new" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={FIELD} />
            </SideField>
            <span className="text-xs text-text-muted">At least 10 characters.</span>
          </div>
          <div className="flex justify-end">
            <Button type="submit" variant="outline" disabled={changing}>{changing ? 'Changing…' : 'Change password'}</Button>
          </div>
        </form>
      </div>
    </AppShell>
  );
}
