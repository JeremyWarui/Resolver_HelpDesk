import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { AppShell } from '@/components/layout/AppShell';
import { Columns } from '@/components/layout/Columns';
import { PageBody } from '@/components/layout/PageHeader';
import { Panel } from '@/components/shared/data/Panel';
import { Fields, TextField } from '@/components/shared/forms/Field';
import { ROLE_SHORT } from '@/constants/roles';
import { useSave } from '@/hooks/useSave';
import { changePassword, updatePhone } from '@/lib/api/auth';
import { useAuthStore } from '@/stores/authStore';
import { formatPhoneLocal } from '@/utils/phone';

/** The signed-in person's own account. They change only their phone and password. */
export function ProfilePage() {
  const user = useAuthStore((s) => s.user);
  const [phone, setPhone] = useState(() => formatPhoneLocal(user?.phone));
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const phoneForm = useSave();
  const passwordForm = useSave();
  if (!user) return null;

  const savePhone = (e: FormEvent) => {
    e.preventDefault();
    void phoneForm.save(async () => setPhone(formatPhoneLocal((await updatePhone(phone.trim())).phone)), { done: 'Your phone is saved.', failed: 'Your phone was not saved.' });
  };
  const savePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (await passwordForm.save(() => changePassword(current, next), { done: 'Your password is changed.', failed: 'Your password was not changed.' })) { setCurrent(''); setNext(''); }
  };

  return (
    <AppShell subtitle="Your details and password">
      <PageBody>
        <Columns shape="even">
          <Panel title="Your details">
            <form onSubmit={savePhone} className="px-4 pb-4">
              <Fields>
                <TextField label="Name" wide value={user.full_name} disabled />
                <TextField label="Email" wide value={user.email} disabled />
                <TextField label="Role" value={ROLE_SHORT[user.role]} disabled />
                <TextField label="Campus" value={user.home_campus_name ?? ''} disabled />
                <TextField label="Phone" wide type="tel" value={phone} placeholder="0712 345 678" onChange={setPhone} />
              </Fields>
              <p className="mt-2.5 mb-3.5 text-sm text-text-muted">The system admin changes the rest.</p>
              <Button type="submit" disabled={phoneForm.busy}>Save phone</Button>
            </form>
          </Panel>
          <Panel title="Password">
            <form onSubmit={savePassword} className="px-4 pb-4">
              <Fields>
                <TextField label="Current password" wide type="password" autoComplete="current-password" value={current} onChange={setCurrent} />
                <TextField label="New password" wide type="password" autoComplete="new-password" value={next} onChange={setNext} />
              </Fields>
              <p className="mt-2.5 mb-3.5 text-sm text-text-muted">At least 10 characters. You are signed out on other devices.</p>
              <Button type="submit" variant="outline" disabled={passwordForm.busy || !current || !next}>Change password</Button>
            </form>
          </Panel>
        </Columns>
      </PageBody>
    </AppShell>
  );
}
