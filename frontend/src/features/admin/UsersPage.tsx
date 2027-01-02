import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Register } from '@/components/shared/data/Register';
import { Bad, NONE, type RowColumn } from '@/components/shared/data/RowTable';
import { CellSelect } from '@/components/shared/ticket/CellSelect';
import { Pill } from '@/components/shared/ticket/Pill';
import { UserPanel } from '@/features/shared/people/UserPanel';
import { EVERY_CAMPUS_ROLES, ROLE_ORDER, ROLE_SHORT } from '@/constants/roles';
import { useTrades } from '@/hooks/useCatalogue';
import { loadOf } from '@/hooks/load';
import { useCampuses } from '@/hooks/useOrganizations';
import { useJobsLeft } from '@/hooks/useJobsLeft';
import { useRecord } from '@/hooks/useRecord';
import { useSave } from '@/hooks/useSave';
import { accountOf, useAccounts, useUsers, type Account } from '@/hooks/useUsers';
import { useAuthStore } from '@/stores/authStore';
import type { User, UserRole } from '@/types';
import { lately } from '@/utils/date';
import { plural } from '@/utils/format';

const isHead = (u: User) => u.role === 'hos' || u.role === 'hod';
/** A technician with no section cannot be saved without one. */
const needsSection = (u: User) => u.role === 'technician' && !u.trade_ids.length;

const TABS = [
  { key: 'all', label: 'All', keep: () => true },
  { key: 'technicians', label: 'Technicians', keep: (u: User) => u.is_active && u.role === 'technician' },
  { key: 'heads', label: 'Heads', keep: (u: User) => u.is_active && isHead(u) },
  { key: 'requesters', label: 'Requesters', keep: (u: User) => u.is_active && u.role === 'user' },
  { key: 'fix', label: 'Needs fixing', keep: (u: User) => u.is_active && u.problems.length > 0 },
  { key: 'off', label: 'Deactivated', keep: (u: User) => !u.is_active },
];

/** Every account: a role or a campus changes in its cell, or several people at once. One is deactivated, never deleted. */
export default function UsersPage() {
  const users = useUsers();
  const { campuses } = useCampuses();
  useTrades(); // Loaded with the page, so an account opens with its sections drawn.
  const me = useAuthStore((s) => s.user?.id);
  const { open } = useRecord();
  const { write } = useAccounts();
  const { save } = useSave();
  const left = useJobsLeft();
  // Picked in a cell and not complete: the panel opens on it, to choose the sections or the campus.
  const [picked, setPicked] = useState<{ id: number; start: Partial<Account> } | null>(null);

  const change = async (u: User, to: Partial<Account>, done: string) => {
    if (await save(() => write(u, { ...accountOf(u), ...to }), { done, failed: 'The account was not changed.' })) left.warn([u]);
  };
  const finish = (u: User, start: Partial<Account>) => { setPicked({ id: u.id, start }); open(u.id); };
  const setRole = (u: User, role: UserRole) => {
    if (role === 'technician' || u.home_campus_id == null) return finish(u, { role });
    void change(u, { role }, `${u.full_name} is now ${ROLE_SHORT[role]}.`);
  };
  const setCampus = (u: User, campusId: number) => {
    if (needsSection(u)) return finish(u, { campusId });
    void change(u, { campusId }, `${u.full_name} is now at ${campuses.find((c) => c.id === campusId)?.name}.`);
  };

  const columns: RowColumn<User>[] = [
    { header: 'Name', width: 148, sort: (u) => u.full_name, phone: 'top left', cell: (u) => u.full_name },
    { header: 'Email', width: 232, sort: (u) => u.email, phone: 'low left', cell: (u) => u.email },
    {
      header: 'Role', width: 124, sort: (u) => ROLE_SHORT[u.role], phone: 'low right',
      cell: (u) => (u.id === me || !u.is_active ? ROLE_SHORT[u.role] : (
        <CellSelect label={`Role of ${u.full_name}`} value={u.role} onPick={(r) => setRole(u, r as UserRole)} shown={ROLE_SHORT[u.role]}>
          {[...ROLE_ORDER].reverse().map((r) => <SelectItem key={r} value={r}>{ROLE_SHORT[r]}</SelectItem>)}
        </CellSelect>
      )),
    },
    {
      header: 'Campus', width: 118, sort: (u) => u.home_campus_name ?? '',
      cell: (u) => (EVERY_CAMPUS_ROLES.includes(u.role) ? 'Every campus' : u.is_active ? (
        <CellSelect label={`Campus of ${u.full_name}`} value={String(u.home_campus_id ?? '')} shown={u.home_campus_name ?? <Bad>None</Bad>}
          onPick={(id) => setCampus(u, Number(id))}>
          {campuses.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
        </CellSelect>
      ) : u.home_campus_name ?? NONE),
    },
    { header: 'Section', width: 136, cell: (u) => (u.role === 'technician' ? u.trade_names.join(', ') || <Bad>None</Bad> : isHead(u) ? 'Every section' : NONE) },
    { header: 'Last sign-in', width: 116, sort: (u) => (u.last_login ? Date.parse(u.last_login) : 0), cell: (u) => (u.last_login ? lately(u.last_login) : <span className="text-text-muted">Never</span>) },
    {
      header: 'Status', width: 132, phone: 'top right',
      cell: (u) => (!u.is_active ? <Pill tone="closed">Deactivated</Pill> : u.problems.length ? <Pill tone="overdue">Needs fixing</Pill> : <Pill tone="resolved">Active</Pill>),
    },
  ];

  return (
    <Register noun="person" many="people" rows={users.data ?? []} load={loadOf(users)} rowKey={(u) => u.id} tabs={TABS} columns={columns} add="Add user" search="users"
      filters={[{ key: 'campus', label: 'Campus', options: campuses, keep: (u, id) => String(u.home_campus_id) === id }]}
      text={(u) => `${u.full_name} ${u.email}`}
      bulk={{ can: (u) => u.id !== me, name: (u) => u.full_name, actions: (users, clear) => <BulkActions users={users} onDone={clear} /> }}
      panel={(user, close) => <UserPanel user={user} start={user && user.id === picked?.id ? picked.start : undefined} onClose={() => { setPicked(null); close(); }} />} />
  );
}

/** Moves the ticked people to a campus, or turns their accounts off or on. */
function BulkActions({ users, onDone }: { users: User[]; onDone: () => void }) {
  const { campuses } = useCampuses();
  const { write, setActive } = useAccounts();
  const left = useJobsLeft();
  const { save, busy } = useSave();
  const active = users.some((u) => u.is_active);
  const changing = users.filter((u) => u.is_active === active);
  /** One campus has one of each head, and a manager or an admin has every campus, so those move one at a time. */
  const movable = users.filter((u) => !isHead(u) && !EVERY_CAMPUS_ROLES.includes(u.role) && !needsSection(u));
  const stay = users.length - movable.length;

  const people = (list: User[]) => plural(list.length, 'person', 'people');

  const move = async (id: string) => {
    const campus = campuses.find((c) => String(c.id) === id)!;
    const why = stay ? `${stay} not moved: change a head, a manager, an admin or a technician with no section in their row.` : '';
    if (!movable.length) return void toast.error(why);
    const leaving = movable.filter((u) => u.home_campus_id !== campus.id);
    const moved = await save(async () => { for (const u of leaving) await write(u, { ...accountOf(u), campusId: campus.id }); }, { done: [`${people(movable)} moved to ${campus.name}.`, why].filter(Boolean).join(' '), failed: 'Not everyone was moved.' });
    if (!moved) return;
    left.warn(leaving);
    onDone();
  };
  const turn = async () => {
    const turned = await save(() => setActive(changing, !active), { done: `${people(changing)} ${active ? 'deactivated' : 'reactivated'}.`, failed: 'Not every account was changed.' });
    if (!turned) return;
    if (active) left.warn(changing);
    onDone();
  };
  return (
    <>
      <Select value="" onValueChange={move} disabled={busy}>
        <SelectTrigger size="sm" aria-label="Move to campus"><SelectValue placeholder="Move to campus" /></SelectTrigger>
        <SelectContent>{campuses.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}</SelectContent>
      </Select>
      <Button size="sm" variant="outline" disabled={busy} onClick={turn}>{active ? 'Deactivate' : 'Reactivate'}</Button>
    </>
  );
}

/** "214 people across 5 campuses". */
export function UsersLine() {
  const { data } = useUsers();
  const { campuses } = useCampuses();
  return <>{data ? `${plural(data.length, 'person', 'people')} across ${plural(campuses.length, 'campus', 'campuses')}` : '\u00a0'}</>;
}
