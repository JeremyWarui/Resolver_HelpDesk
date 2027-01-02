import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Popup, PopupSection } from '@/components/layout/Popup';
import { placeOf } from '@/components/shared/data/groups';
import { Register } from '@/components/shared/data/Register';
import { Bad, NONE, type RowColumn } from '@/components/shared/data/RowTable';
import { JobRows } from '@/components/shared/ticket/JobRows';
import { TechnicianPanel } from '@/features/shared/people/TechnicianPanel';
import { UserPanel } from '@/features/shared/people/UserPanel';
import { sectionHref } from '@/constants/roleNav';
import { EVERY_CAMPUS_ROLES } from '@/constants/roles';
import { useTickets } from '@/hooks/tickets/useTickets';
import { joined } from '@/hooks/load';
import { useGaps, useStanding } from '@/hooks/useAnalytics';
import { useTrades } from '@/hooks/useCatalogue';
import { useCampuses } from '@/hooks/useOrganizations';
import { useTechnicians } from '@/hooks/useTechnicians';
import { useRole } from '@/lib/auth/permissions';
import { cn } from '@/lib/utils';
import type { Gap, StandingRow, Technician } from '@/types';
import { formatRating, roundPct } from '@/utils/format';
import { formatPhoneLocal } from '@/utils/phone';

/** A technician with how they stand, or a section at a campus that has none. */
type Row = { id: number; active: number; standing?: StandingRow } & ({ tech: Technician; gap?: undefined } | { tech?: undefined; gap: Gap });

/** Jobs at once that fill the bar, and the most before it turns red. */
const FULL = 8;
const BUSY = 6;

const TABS = [
  { key: 'all', label: 'All', keep: (r: Row) => !r.gap },
  { key: 'free', label: 'Free now', keep: (r: Row) => !!r.tech && r.active === 0 && r.tech.trade_ids.length > 0 },
  { key: 'behind', label: 'Behind', keep: (r: Row) => (r.standing?.overdue ?? 0) > 0 },
  { key: 'gaps', label: 'No technician', keep: (r: Row) => !!r.gap, noun: 'section with no technician', many: 'sections with no technician' },
];

/** Every technician: who is free, who is behind, and the sections with nobody. Only the admin adds or edits one. */
export default function TechniciansPage() {
  const role = useRole() ?? 'hos';
  const isAdmin = role === 'admin';
  const everyCampus = EVERY_CAMPUS_ROLES.includes(role);
  const { technicians, ...load } = useTechnicians();
  const { trades } = useTrades();
  const { campuses } = useCampuses();
  const { standing, ...figures } = useStanding('technician');
  const { gaps, ...gapsLoad } = useGaps();

  const rows: Row[] = [
    ...technicians.map((tech) => ({ id: tech.id, active: tech.active, tech, standing: standing.get(tech.id) })),
    // Below zero, so a gap's id never meets a person's in the address.
    ...gaps.map((gap) => ({ id: -(gap.campus_id * 1000 + gap.trade_id), active: gap.open, gap })),
  ];
  const figure = (pick: (s: StandingRow) => number | null) => (r: Row) => (r.standing && pick(r.standing)) ?? (r.gap ? -2 : -1);
  const campusOf = (r: Row) => (r.gap ? r.gap.campus : r.tech.primary_campus_name ?? '');

  const columns: RowColumn<Row>[] = [
    { header: 'Name', width: 164, sort: (r) => r.tech?.full_name ?? '', phone: 'top left', cell: (r) => r.tech?.full_name ?? <Bad>Nobody</Bad> },
    ...(everyCampus ? [{ header: 'Campus', width: 94, sort: campusOf, cell: (r: Row) => campusOf(r) || NONE }] : []),
    { header: 'Section', width: 142, phone: 'low left', cell: (r) => (r.gap ? r.gap.trade : r.tech.trade_names.join(', ') || <Bad>None</Bad>) },
    { header: 'Phone', width: 122, cell: (r) => formatPhoneLocal(r.tech?.phone) || NONE },
    { header: 'Active jobs', width: 132, sort: (r) => r.active, phone: 'top right', cell: (r) => <ActiveJobs row={r} /> },
    { header: 'On hold', width: 76, sort: figure((s) => s.on_hold), cell: (r) => r.standing?.on_hold ?? 0 },
    { header: 'Overdue', width: 82, sort: figure((s) => s.overdue), phone: 'low right', phoneLabel: 'Overdue', cell: (r) => (r.standing?.overdue ? <Bad>{r.standing.overdue}</Bad> : 0) },
    { header: 'Resolved', width: 88, sort: figure((s) => s.settled), cell: (r) => r.standing?.settled ?? 0 },
    { header: 'On time', width: 78, sort: figure((s) => s.resolution_sla_pct), cell: (r) => roundPct(r.standing?.resolution_sla_pct) },
    { header: 'Rating', width: 70, sort: figure((s) => s.rating_avg), cell: (r) => formatRating(r.standing?.rating_avg) },
  ];

  return (
    <Register noun="technician" rows={rows} load={joined(load, figures, gapsLoad)} rowKey={(r) => r.id} tabs={TABS} columns={columns} add={isAdmin ? 'Add technician' : undefined}
      text={(r) => (r.gap ? `${r.gap.campus} ${r.gap.trade}` : [r.tech.full_name, r.tech.primary_campus_name, ...r.tech.trade_names].join(' '))}
      filters={[
        ...(everyCampus ? [{ key: 'campus', label: 'Campus', options: campuses, keep: (r: Row, id: string) => (r.gap ? [r.gap.campus_id] : r.tech.campus_ids).includes(Number(id)) }] : []),
        { key: 'trade', label: 'Section', options: trades, keep: (r, id) => (r.gap ? [r.gap.trade_id] : r.tech.trade_ids).includes(Number(id)) },
      ]}
      note="Resolved, on time and rating cover the last 30 days."
      panel={(row, close) => {
        if (row?.tech) return <TechnicianPanel technician={row.tech} standing={row.standing} onClose={close} />;
        if (row?.gap && !isAdmin) return <GapPanel gap={row.gap} onClose={close} />;
        return <UserPanel user={null} start={{ role: 'technician', campusId: row?.gap?.campus_id ?? null, tradeIds: row?.gap ? [row.gap.trade_id] : [] }} onClose={close} />;
      }} />
  );
}

function ActiveJobs({ row }: { row: Row }) {
  if (row.gap) return <><b>{row.active}</b> waiting</>;
  return (
    <span className="flex items-center gap-2">
      <span className="h-2 w-17.5 overflow-hidden rounded-full bg-subtle max-sm:hidden" aria-hidden>
        <span className={cn('block h-full rounded-full', row.active > BUSY ? 'bg-tone-red' : 'bg-action')} style={{ width: `${Math.min(row.active / FULL, 1) * 100}%` }} />
      </span>
      <span><span className="text-text-muted sm:hidden">Active </span><b>{row.active}</b></span>
    </span>
  );
}

/** A section with no technician, and the work open in it, for someone who cannot add one. */
function GapPanel({ gap, onClose }: { gap: Gap; onClose: () => void }) {
  const role = useRole() ?? 'hos';
  const everyCampus = EVERY_CAMPUS_ROLES.includes(role);
  const { tickets, loading } = useTickets({ trade: gap.trade_id, campus: everyCampus ? gap.campus_id : undefined, status: 'active', ordering: 'resolution_due_at', page_size: 50 });
  return (
    <Popup title={`${gap.trade}, ${gap.campus}`} sub="No technician" onClose={onClose}
      footer={<Button asChild variant="outline"><Link to={sectionHref(role, 'tickets', { campus: everyCampus ? gap.campus_id : undefined, trade: gap.trade_id })}>See in Tickets</Link></Button>}>
      <PopupSection title="Open now"><JobRows jobs={tickets} sub={placeOf} empty={loading ? 'Loading…' : 'Nothing is open.'} /></PopupSection>
    </Popup>
  );
}
