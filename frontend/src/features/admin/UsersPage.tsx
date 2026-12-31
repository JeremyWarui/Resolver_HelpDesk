import { PersonCell } from '@/components/shared/data/Initials';
import { Pill } from '@/components/shared/ticket/Pill';
import { SetupPage, type SetupChip } from '@/components/shared/data/SetupPage';
import type { FigureColumn } from '@/components/shared/data/FigureTable';
import { UserForm } from '@/features/shared/users/UserForm';
import { useUsers } from '@/hooks/useUsers';
import { useCampuses } from '@/hooks/useOrganizations';
import { EVERY_CAMPUS_ROLES, ROLE_BADGE_STYLES, ROLE_SHORT } from '@/constants/roles';
import type { User } from '@/types';

const active = (u: User) => u.is_active;

const CHIPS: SetupChip<User>[] = [
  { key: 'all', label: 'All' },
  { key: 'technicians', label: 'Technicians', match: (u) => active(u) && u.role === 'technician' },
  { key: 'heads', label: 'Heads', match: (u) => active(u) && (u.role === 'hos' || u.role === 'hod') },
  { key: 'requesters', label: 'Requesters', match: (u) => active(u) && u.role === 'user' },
  // Accounts that can sign in but will not work, as `get_problems` in `accounts/serializers.py` finds them.
  { key: 'fix', label: 'Needs fixing', match: (u) => active(u) && u.problems.length > 0 },
  { key: 'off', label: 'Deactivated', match: (u) => !active(u) },
];

const COLUMNS: FigureColumn<User>[] = [
  { header: 'Person', track: 'minmax(0,1.5fr)', cell: (u) => <PersonCell name={u.full_name} colourKey={u.id} sub={u.email} /> },
  { header: 'Role', track: '120px', cell: (u) => <Pill colours={ROLE_BADGE_STYLES[u.role]}>{ROLE_SHORT[u.role]}</Pill> },
  { header: 'Campus', track: '110px', cell: (u) => (EVERY_CAMPUS_ROLES.includes(u.role) ? 'Every campus' : u.home_campus_name ?? '—') },
  {
    header: 'Sections', track: 'minmax(0,1.3fr)', cell: (u) => (
      <span className="block truncate">{u.role === 'technician' ? (u.trade_names.join(', ') || '—') : u.role === 'hos' || u.role === 'hod' ? 'Every section' : '—'}</span>
    ),
  },
  { header: 'Status', track: '90px', cell: (u) => (active(u) ? <span className="font-semibold text-green-ink">Active</span> : <span className="text-text-muted">Off</span>) },
];

/** Every account. One is deactivated, never deleted, so its history stays. */
export default function UsersPage() {
  const { data } = useUsers();
  return (
    <SetupPage
      label="Users"
      rows={data ?? null}
      rowKey={(u) => u.id}
      chips={CHIPS}
      search={{ label: 'Search users', placeholder: 'Search name or email', text: (u) => `${u.full_name} ${u.email}` }}
      columns={COLUMNS}
      empty={{ title: 'Nobody here', body: 'Accounts show here as they are made.' }}
      form={(user, close) => <UserForm user={user} onClose={close} />}
    />
  );
}

/** The Users page's header line: "214 people across 5 campuses". */
export function UsersLine() {
  const { data } = useUsers();
  const { campuses } = useCampuses();
  return <>{data ? `${data.length} people across ${campuses.length} campuses` : 'Loading…'}</>;
}
