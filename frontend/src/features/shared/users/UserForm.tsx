import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SideField, SideForm } from '@/components/shared/forms/SideForm';
import { Initials } from '@/components/shared/data/Initials';
import { CampusSelect } from '@/components/shared/forms/CampusSelect';
import { createRoleAssignment, createUser, deactivateUser, getRoleAssignments, reactivateUser, updateUser } from '@/lib/api/users';
import { useTrades } from '@/hooks/useCatalogue';
import { useCampuses } from '@/hooks/useOrganizations';
import { useRefreshPeople } from '@/hooks/useRefreshPeople';
import { cn } from '@/lib/utils';
import { handleDRFError } from '@/utils/handleDRFError';
import { deriveIdentity } from '@/utils/identity';
import { shortDateTime } from '@/utils/date';
import { ROLE_ORDER, ROLE_SHORT, ROLES_REQUIRING_CAMPUS } from '@/constants/roles';
import type { User, UserRole } from '@/types';

/**
 * An account and the one role it holds, in the setup side panel (A3): the
 * only writer of a role in the frontend, so the Users page and the
 * Technicians page both come through here.
 *
 * The name and username come from the email, never typed. The campus is
 * where the person is based, and the campus a technician's, HOS's or HOD's
 * role covers. Deactivating stops sign-in; the account and its history stay.
 */
export function UserForm({ user, lockRole, preset, colour, onClose }: {
  user: User | null;
  /** Fix the role, for a page that only ever manages one: the Technicians page. */
  lockRole?: UserRole;
  /** A new account's campus and trade, from the gap it is meant to close. */
  preset?: { campusId: number; tradeId: number };
  /** The colour of their initials, as their row has it. */
  colour?: string;
  onClose: () => void;
}) {
  const { trades } = useTrades();
  const { campuses } = useCampuses();
  const refresh = useRefreshPeople();
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>(lockRole ?? user?.role ?? 'user');
  const [campus, setCampus] = useState(String(user?.home_campus_id ?? preset?.campusId ?? ''));
  const [tradeIds, setTradeIds] = useState<number[]>(preset && !user ? [preset.tradeId] : []);
  const [active, setActive] = useState(user?.is_active !== false);
  const [saving, setSaving] = useState(false);

  // The role assignment is the only source for a technician's trades.
  useEffect(() => {
    if (!user || user.role !== 'technician') return;
    let live = true;
    getRoleAssignments(user.id).then(([assignment]) => {
      if (live && assignment) setTradeIds((had) => (had.length ? had : assignment.trade_ids ?? []));
    }).catch(() => { /* the form still opens; the admin re-picks */ });
    return () => { live = false; };
  }, [user]);

  const name = user?.full_name ?? deriveIdentity(email)?.name ?? '';
  const first = name.split(' ')[0];
  const campusName = campuses.find((c) => String(c.id) === campus)?.name;
  const tradeNames = trades.filter((t) => tradeIds.includes(t.id)).map((t) => t.name);

  async function save() {
    if (!email.trim()) return toast.error('An email address is required');
    if (!user && !password.trim()) return toast.error('A password is required for a new account');
    if (!campus) return toast.error("Pick the person's campus");
    if (role === 'technician' && tradeIds.length === 0) return toast.error('Pick at least one trade: a technician with none sees no tickets');

    setSaving(true);
    try {
      const id = user
        ? (await updateUser(user.id, { email: email.trim(), campus_id: Number(campus) }), user.id)
        : (await createUser({ email: email.trim(), password, campus_id: Number(campus) })).id;
      // Always posted, never diffed: the role write also syncs a technician's trade rows.
      const assignment = await createRoleAssignment(id, {
        role,
        campus_id: ROLES_REQUIRING_CAMPUS.includes(role) ? Number(campus) : null,
        trade_ids: role === 'technician' ? tradeIds : undefined,
      });
      // A post holds one person, so filling it demotes whoever had it, which nothing else on screen shows.
      if (assignment.displaced) {
        toast.warning(`${assignment.displaced.full_name} was removed from this post`, { description: assignment.displaced.detail, duration: 10000 });
      }
      if (user && active !== (user.is_active !== false)) await (active ? reactivateUser(id) : deactivateUser(id));
      toast.success(user ? 'Saved' : `${deriveIdentity(email)?.name ?? 'The account'} can now sign in`);
      refresh();
      onClose();
    } catch (error) {
      handleDRFError(error, { fallbackMessage: 'The account could not be saved' });
      refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <SideForm
      title={user ? user.full_name : 'New user'}
      subtitle={user ? (user.last_login ? `Last signed in ${shortDateTime(user.last_login)}` : 'Not signed in yet') : 'Their name comes from the email'}
      lead={name ? <Initials name={name} className={cn('size-10 text-sm font-bold text-white', colour ?? 'bg-tone-teal')} /> : undefined}
      saving={saving}
      submitLabel={user ? 'Save changes' : 'Create'}
      onSubmit={save}
      onClose={onClose}
    >
          {user?.problems?.map((p) => (
            <p key={p.code} role="note" className="rounded-[10px] bg-pill-progress-bg px-3.5 py-2.5 text-detail text-pill-progress"><b className="font-semibold">{p.label}.</b> {p.effect}</p>
          ))}
          <SideField label="Full name" htmlFor="user-name"><Input id="user-name" value={name} readOnly className="h-9" /></SideField>
          <SideField label="Email" htmlFor="user-email"><Input id="user-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="first.last@ksg.ac.ke" className="h-9" /></SideField>
          {!user && <SideField label="Password" htmlFor="user-password"><PasswordInput id="user-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" /></SideField>}
          <div className="grid grid-cols-2 gap-3">
            <SideField label="Role" htmlFor="user-role">
              <Select value={role} onValueChange={(v) => { setRole(v as UserRole); setTradeIds([]); }} disabled={!!lockRole}>
                <SelectTrigger id="user-role" className="h-9 w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{ROLE_ORDER.map((r) => <SelectItem key={r} value={r}>{ROLE_SHORT[r]}</SelectItem>)}</SelectContent>
              </Select>
            </SideField>
            <SideField label="Campus" htmlFor="user-campus"><CampusSelect id="user-campus" value={campus} onValueChange={setCampus} /></SideField>
          </div>

          {role === 'technician' && (
            <div className="flex flex-col gap-2">
              <span className="text-detail font-semibold">Trades</span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Trades">
                {trades.map((t) => {
                  const on = tradeIds.includes(t.id);
                  return (
                    <button key={t.id} type="button" aria-pressed={on} onClick={() => setTradeIds(on ? tradeIds.filter((x) => x !== t.id) : [...tradeIds, t.id])}
                      className={cn('h-7.5 rounded-full border px-3 text-ui font-semibold', on ? 'border-dark bg-dark text-white' : 'border-chip-border bg-page text-text-body hover:bg-subtle')}>
                      {t.name}
                    </button>
                  );
                })}
              </div>
              <span className="text-xs text-text-muted">
                {tradeNames.length && campusName && first ? `${first} gets ${tradeNames.join(', ')} jobs at ${campusName}.` : 'At least one: a technician sees a job only where the campus and the trade both line up.'}
              </span>
            </div>
          )}

          {user && (
            <div className="flex items-center gap-3 rounded-[10px] bg-row-group px-3.5 py-3">
              <span className="flex flex-1 flex-col">
                <span className="text-ui font-semibold">Active</span>
                <span className="text-xs text-text-muted">Turn off to stop sign-in. Their open jobs stay assigned.</span>
              </span>
              <button type="button" role="switch" aria-checked={active} aria-label="Active" onClick={() => setActive(!active)}
                className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', active ? 'bg-tone-green' : 'bg-chip-border')}>
                <span className={cn('absolute top-0.5 size-4 rounded-full bg-white transition-all', active ? 'right-0.5' : 'left-0.5')} />
              </button>
            </div>
          )}
    </SideForm>
  );
}
