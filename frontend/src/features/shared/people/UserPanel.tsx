import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Popup, PopupActions } from '@/components/layout/Popup';
import { ChipField, Fields, FormError, FormWarning, PickField, TextField } from '@/components/shared/forms/Field';
import { ConfirmDialog } from '@/components/shared/feedback/ConfirmDialog';
import { ROLE_ORDER, ROLE_SHORT } from '@/constants/roles';
import { useTrades } from '@/hooks/useCatalogue';
import { useCampuses } from '@/hooks/useOrganizations';
import { useSave } from '@/hooks/useSave';
import { useJobsLeft } from '@/hooks/useJobsLeft';
import { accountOf, useAccounts, type Account } from '@/hooks/useUsers';
import { useAuthStore } from '@/stores/authStore';
import type { User, UserRole } from '@/types';
import { moment } from '@/utils/date';
import { plural } from '@/utils/format';

const ROLES = [...ROLE_ORDER].reverse().map((id) => ({ id, name: ROLE_SHORT[id] }));

/** An account: its email, its one role, and where it works. The server makes the name from the email. */
export function UserPanel({ user, start, onClose }: {
  /** Null for a new account. */
  user: User | null;
  /** What it starts on, when a page knows: a technician for a section with none. */
  start?: Partial<Account>;
  onClose: () => void;
}) {
  const me = useAuthStore((s) => s.user?.id);
  const { trades } = useTrades();
  const { campuses } = useCampuses();
  const { write, setActive } = useAccounts();
  const { save, busy } = useSave();
  const left = useJobsLeft(user?.role === 'technician');
  const [draft, setDraft] = useState<Account>({ email: '', role: 'user', campusId: null, tradeIds: [], ...(user && accountOf(user)), ...start });
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const set = (change: Partial<Account>) => { setDraft((was) => ({ ...was, ...change })); setError(''); };
  const jobs = user ? left.held([user]) : 0;

  async function submit() {
    if (!draft.email.trim()) return setError('Write their email address.');
    if (draft.campusId == null) return setError('Choose their campus.');
    if (draft.role === 'technician' && !draft.tradeIds.length) return setError('Choose at least one section, or they get no jobs.');
    const saved = await save(() => write(user, { ...draft, email: draft.email.trim() }), {
      done: user ? 'Saved.' : 'Account added. They get an email to set their password.', failed: 'The account was not saved.',
    });
    if (!saved) return;
    if (user && (draft.role !== user.role || draft.campusId !== user.home_campus_id)) left.warn([user]);
    onClose();
  }

  async function turn(active: boolean) {
    const done = await save(() => setActive([user!], active), { done: `${user!.full_name} is ${active ? 'active again' : 'deactivated'}.`, failed: 'The account was not changed.' });
    if (done && !active) left.warn([user!]);
    if (done) onClose();
  }

  if (leaving) {
    return (
      <ConfirmDialog title={`Deactivate ${user!.full_name}?`} confirm="Deactivate" busy={busy} onConfirm={() => turn(false)} onClose={() => setLeaving(false)}>
        They have {plural(jobs, 'job')} not finished. {jobs === 1 ? 'It stays' : 'They stay'} with them until you give {jobs === 1 ? 'it' : 'them'} to someone else.
      </ConfirmDialog>
    );
  }
  return (
    <Popup title={user?.full_name ?? 'Add user'} onClose={onClose} onSubmit={submit}
      sub={user ? `Last signed in: ${user.last_login ? moment(user.last_login) : 'never'}` : 'They get an email to set their password'}
      footer={<PopupActions onCancel={onClose} submit={user ? 'Save' : 'Add user'} busy={busy} left={user && user.id !== me && (
        <Button type="button" variant="outline" disabled={busy} onClick={() => (user.is_active && jobs ? setLeaving(true) : turn(!user.is_active))}>{user.is_active ? 'Deactivate' : 'Reactivate'}</Button>
      )} />}>
      {user?.is_active && user.problems.map((p) => <FormWarning key={p.code}><b>{p.label}.</b> {p.effect}</FormWarning>)}
      <Fields>
        <TextField label="Email" wide type="email" autoComplete="off" value={draft.email} placeholder="first.last@ksg.ac.ke" onChange={(email) => set({ email })} />
        <PickField label="Role" options={ROLES} value={draft.role} disabled={user?.id === me} help={user?.id === me && 'Another admin must change your role.'} onChange={(role) => set({ role: role as UserRole })} />
        <PickField label="Campus" options={campuses} value={draft.campusId} onChange={(id) => set({ campusId: Number(id) })} />
        {draft.role === 'technician' && <ChipField label="Sections" options={trades} chosen={draft.tradeIds} onChange={(tradeIds) => set({ tradeIds })} />}
      </Fields>
      <FormError>{error}</FormError>
    </Popup>
  );
}
