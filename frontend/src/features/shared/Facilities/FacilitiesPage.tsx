import { SetupPage, type SetupChip } from '@/components/shared/data/SetupPage';
import type { FigureColumn } from '@/components/shared/data/FigureTable';
import { useFacilityHealth, type FacilityHealthRow } from '@/hooks/useAnalytics';
import { FacilityForm } from './FacilityForm';

/** Ever, for this system: a row with no tickets really has none. */
const ALL_TIME = { days: 3650 };

const COLUMNS: FigureColumn<FacilityHealthRow>[] = [
  { header: 'Facility', track: 'minmax(0,1.5fr)', cell: (f) => <span className="block truncate font-semibold">{f.name}</span> },
  { header: 'Type', track: '130px', cell: (f) => <span className="inline-flex h-6 items-center rounded-full bg-subtle px-2.5 text-xs font-semibold text-text-label">{f.type}</span> },
  { header: 'Campus', track: '110px', cell: (f) => f.campus },
  { header: 'Jobs', track: '80px', right: true, cell: (f) => f.total },
  { header: 'Open', track: '80px', right: true, cell: (f) => f.open },
  { header: 'Most in', track: 'minmax(0,1fr)', cell: (f) => <span className="block truncate text-text-muted">{f.topTrade ?? '—'}</span> },
];

/**
 * The estate register (A3's pattern): every facility the institution
 * maintains, by campus, with the jobs raised at it ever and open now. A
 * facility with no jobs is still a row. Every source is scoped server-side,
 * so an HOS or HOD reads their campus; `manage`, the admin's, opens the form.
 */
export default function FacilitiesPage({ manage = true }: { manage?: boolean }) {
  const { rows, loading, refetch } = useFacilityHealth(ALL_TIME);
  const campuses = [...new Set(rows.map((f) => f.campus))].sort();
  const chips: SetupChip<FacilityHealthRow>[] = [
    { key: 'all', label: 'All' },
    ...campuses.map((c) => ({ key: c, label: c, match: (f: FacilityHealthRow) => f.campus === c })),
  ];
  return (
    <SetupPage
      label="Facilities"
      rows={loading ? null : rows}
      rowKey={(f) => f.id}
      chips={chips}
      search={{ label: 'Search facilities', placeholder: 'Search name, campus or type', text: (f) => `${f.name} ${f.campus} ${f.type}` }}
      columns={COLUMNS}
      empty={{ title: 'No facilities', body: 'Facilities show here as they are added to the register.' }}
      form={manage ? (row, close) => <FacilityForm facility={row?.facility ?? null} onSaved={refetch} onClose={close} /> : undefined}
    />
  );
}
