import { useQuery } from '@tanstack/react-query';
import { Initials } from '@/components/shared/data/Initials';
import { SetupPage, type SetupChip } from '@/components/shared/data/SetupPage';
import type { FigureColumn } from '@/components/shared/data/FigureTable';
import { UserForm } from '@/features/shared/users/UserForm';
import { getUsers } from '@/lib/api/users';
import { USERS_KEY } from '@/hooks/useRefreshPeople';
import { useCampuses } from '@/hooks/useOrganizations';
import { cn } from '@/lib/utils';
import { PERSON } from '@/constants/colors';
import { EVERY_CAMPUS_ROLES, ROLE_BADGE_STYLES, ROLE_SHORT } from '@/constants/roles';
import type { User } from '@/types';

const active = (u: User) => u.is_active !== false;

const CHIPS: SetupChip<User>[] = [
  { key: 'all', label: 'All' },
  { key: 'technicians', label: 'Technicians', match: (u) => active(u) && u.role === 'technician' },
  { key: 'heads', label: 'Heads', match: (u) => active(u) && (u.role === 'hos' || u.role === 'hod') },
  { key: 'requesters', label: 'Requesters', match: (u) => active(u) && u.role === 'user' },
  // Accounts that can sign in but will not work, as `accounts/health.py` finds them.
  { key: 'fix', label: 'Needs fixing', match: (u) => active(u) && (u.problems ?? []).length > 0 },
  { key: 'off', label: 'Deactivated', match: (u) => !active(u) },
];

/** Their initials' colour, by their id, so a person keeps theirs whatever the list shows. */
const colourOf = (u: User) => PERSON[u.id % PERSON.length];

const COLUMNS: FigureColumn<User>[] = [
  {
    header: 'Person', track: 'minmax(0,1.5fr)', cell: (u) => (
      <span className="flex min-w-0 items-center gap-2.5">
        <Initials name={u.full_name} className={cn('size-7.5 text-xs font-bold text-white', colourOf(u))} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold">{u.full_name}</span>
          <span className="truncate text-xs text-text-muted">{u.email}</span>
        </span>
      </span>
    ),
  },
  { header: 'Role', track: '120px', cell: (u) => <span className={cn('inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold', ROLE_BADGE_STYLES[u.role])}>{ROLE_SHORT[u.role]}</span> },
  { header: 'Campus', track: '110px', cell: (u) => (EVERY_CAMPUS_ROLES.includes(u.role) ? 'Every campus' : u.home_campus_name ?? '—') },
  {
    header: 'Trades', track: 'minmax(0,1.3fr)', cell: (u) => (
      <span className="block truncate">{u.role === 'technician' ? (u.trade_names?.join(', ') || '—') : u.role === 'hos' || u.role === 'hod' ? 'Every trade' : '—'}</span>
    ),
  },
  { header: 'Status', track: '90px', cell: (u) => (active(u) ? <span className="font-semibold text-tone-green">Active</span> : <span className="text-text-muted">Off</span>) },
];

/**
 * The account register (A3): everyone, by what they do, with the accounts
 * that need fixing and the deactivated apart, and each one's form in the side
 * panel. An account is deactivated, never deleted, so its history stays.
 */
export default function UsersPage() {
  const { data } = useQuery({ queryKey: USERS_KEY, queryFn: getUsers });
  return (
    <SetupPage
      label="Users"
      rows={data ?? null}
      rowKey={(u) => u.id}
      chips={CHIPS}
      search={{ label: 'Search users', placeholder: 'Search name or email', text: (u) => `${u.full_name} ${u.email}` }}
      columns={COLUMNS}
      empty={{ title: 'Nobody here', body: 'Accounts show here as they are made.' }}
      form={(user, close) => <UserForm user={user} colour={user ? colourOf(user) : undefined} onClose={close} />}
    />
  );
}

/** The Users page's header line: "214 people across 5 campuses". */
export function UsersLine() {
  const { data } = useQuery({ queryKey: USERS_KEY, queryFn: getUsers });
  const { campuses } = useCampuses();
  return <>{data ? `${data.length} people across ${campuses.length} campuses` : 'Loading…'}</>;
}
