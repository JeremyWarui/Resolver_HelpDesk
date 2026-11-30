import { Initials } from '@/components/shared/data/Initials';
import { SetupPage, type SetupChip } from '@/components/shared/data/SetupPage';
import type { FigureColumn } from '@/components/shared/data/FigureTable';
import { UserForm } from '@/features/shared/users/UserForm';
import { useTechnicians } from '@/hooks/useTechnicians';
import { useAnalytics, useCover } from '@/hooks/useAnalytics';
import { cn } from '@/lib/utils';
import { personColour } from '@/constants/colors';
import type { CoverEnvelope, Technician } from '@/types';

/** A technician, or a campus and trade with nobody to send: the gap the No cover chip lists. */
type Row =
  | { kind: 'tech'; id: number; tech: Technician; open?: number }
  | { kind: 'gap'; id: number; campus: CoverEnvelope['campuses'][number]; trade: CoverEnvelope['trades'][number]; open: number };


const COLUMNS: FigureColumn<Row>[] = [
  {
    header: 'Technician', track: 'minmax(0,1.5fr)', cell: (r) => (r.kind === 'gap' ? <span className="text-text-muted">Nobody</span> : (
      <span className="flex min-w-0 items-center gap-2.5">
        <Initials name={r.tech.full_name} className={cn('size-7.5 text-xs font-bold text-white', personColour(r.tech.id))} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold">{r.tech.full_name}</span>
          <span className="truncate text-xs text-text-muted">{r.tech.email}</span>
        </span>
      </span>
    )),
  },
  { header: 'Campus', track: '120px', cell: (r) => (r.kind === 'gap' ? r.campus.name : r.tech.primary_campus_name ?? '—') },
  { header: 'Trades', track: 'minmax(0,1.3fr)', cell: (r) => <span className="block truncate">{r.kind === 'gap' ? r.trade.name : r.tech.trade_names.join(', ') || '—'}</span> },
  { header: 'Open jobs', track: '90px', right: true, cell: (r) => r.open ?? '—' },
  {
    header: 'Status', track: '100px', cell: (r) => (r.kind === 'gap'
      ? <span className="font-semibold text-tone-red">No cover</span>
      : r.tech.is_active === false ? <span className="text-text-muted">Off</span> : <span className="font-semibold text-tone-green">Active</span>),
  },
];

/**
 * The technician roster (A3's pattern), and the campus and trade pairs with
 * nobody to send, under No cover: tickets route to such a pair regardless,
 * so the gap is the most useful thing the page shows. Every source is scoped
 * server-side, so an HOS or HOD reads their campus; `manage`, the admin's,
 * opens the form, and a gap opens it filled in to close that gap.
 */
export default function TechniciansPage({ manage = true }: { manage?: boolean }) {
  const { technicians, loading } = useTechnicians();
  const { cover } = useCover();
  // Live load per technician, beside the roster. Unknown leaves the column blank rather than claiming everyone is idle.
  const { data: load } = useAnalytics({ days: 30, group_by: 'technician' });
  const openOf = new Map((load?.breakdown ?? []).map((b) => [Number(b.key), b.open]));

  const gaps: Row[] = (cover?.cells ?? []).filter((c) => c.technicians === 0).flatMap((c) => {
    const campus = cover!.campuses.find((x) => x.id === c.campus);
    const trade = cover!.trades.find((x) => x.id === c.trade);
    // A gap's id is below zero, so it never meets a person's in the address.
    return campus && trade ? [{ kind: 'gap' as const, id: -(c.campus * 1000 + c.trade), campus, trade, open: c.open }] : [];
  });
  const rows: Row[] | null = loading ? null : [
    ...technicians.map((tech) => ({ kind: 'tech' as const, id: tech.id, tech, open: load ? openOf.get(tech.id) ?? 0 : undefined })),
    ...gaps,
  ];

  const chips: SetupChip<Row>[] = [
    { key: 'all', label: 'All', match: (r) => r.kind === 'tech' },
    // A campus chip only sorts something when the viewer covers more than one.
    ...(cover && cover.campuses.length > 1 ? cover.campuses : []).map((c) => ({ key: `campus:${c.id}`, label: c.name, match: (r: Row) => r.kind === 'tech' && r.tech.campus_ids.includes(c.id) })),
    { key: 'gaps', label: 'No cover', match: (r) => r.kind === 'gap' },
  ];

  return (
    <SetupPage
      label="Technicians"
      rows={rows}
      rowKey={(r) => r.id}
      chips={chips}
      search={{ label: 'Search technicians', placeholder: 'Search name, email or campus', text: (r) => (r.kind === 'tech' ? `${r.tech.full_name} ${r.tech.email} ${r.tech.primary_campus_name ?? ''}` : `${r.campus.name} ${r.trade.name}`) }}
      columns={COLUMNS}
      empty={{ title: 'Nobody here', body: 'Technicians show here once they hold a trade at a campus.' }}
      form={manage ? (row, close) => (
        <UserForm
          user={row?.kind === 'tech' ? row.tech : null}
          lockRole="technician"
          preset={row?.kind === 'gap' ? { campusId: row.campus.id, tradeId: row.trade.id } : undefined}
          colour={row?.kind === 'tech' ? personColour(row.tech.id) : undefined}
          onClose={close}
        />
      ) : undefined}
    />
  );
}
