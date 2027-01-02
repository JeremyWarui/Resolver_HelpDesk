import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Popup, PopupActions, PopupSection, SmallFigures } from '@/components/layout/Popup';
import { Register } from '@/components/shared/data/Register';
import { Bad, NONE, type RowColumn } from '@/components/shared/data/RowTable';
import { ShareBars } from '@/components/shared/data/ShareBars';
import { Fields, FormError, PickField, TextField } from '@/components/shared/forms/Field';
import { JobRows } from '@/components/shared/ticket/JobRows';
import { sectionHref } from '@/constants/roleNav';
import { EVERY_CAMPUS_ROLES } from '@/constants/roles';
import { useTickets } from '@/hooks/tickets/useTickets';
import { joined } from '@/hooks/load';
import { useStanding } from '@/hooks/useAnalytics';
import { useFacilityTypes } from '@/hooks/useCatalogue';
import { useCampuses, useFacilities } from '@/hooks/useOrganizations';
import { useSave } from '@/hooks/useSave';
import { createFacility, updateFacility } from '@/lib/api/organizations';
import { useRole } from '@/lib/auth/permissions';
import type { Facility, StandingRow } from '@/types';
import { dayOf } from '@/utils/date';
import { plural, roundPct } from '@/utils/format';

type Row = Facility & { standing?: StandingRow };

/** One issue this many times in 30 days: the building keeps breaking. */
const REPEATS_FROM = 3;
const SHOWN = 8;

const TABS = [
  { key: 'all', label: 'All', keep: () => true },
  { key: 'open', label: 'With open jobs', keep: (f: Row) => !!f.standing?.open_now },
  { key: 'overdue', label: 'Overdue', keep: (f: Row) => !!f.standing?.overdue },
  { key: 'repeats', label: 'Keeps breaking', keep: (f: Row) => (f.standing?.top_issue?.count ?? 0) >= REPEATS_FROM },
];

/** Every building: what is open at each, and what keeps breaking. Only the admin adds or edits one. */
export default function FacilitiesPage() {
  const role = useRole() ?? 'hos';
  const everyCampus = EVERY_CAMPUS_ROLES.includes(role);
  const { facilities, ...load } = useFacilities();
  const { facilityTypes } = useFacilityTypes();
  const { campuses } = useCampuses();
  const { standing, ...figures } = useStanding('facility');

  const columns: RowColumn<Row>[] = [
    { header: 'Building', width: 188, sort: (f) => f.name, phone: 'top left', cell: (f) => f.name },
    { header: 'Type', width: 114, sort: (f) => f.facility_type_name, phone: 'low left', cell: (f) => f.facility_type_name },
    ...(everyCampus ? [{ header: 'Campus', width: 92, sort: (f: Row) => f.campus_name, cell: (f: Row) => f.campus_name }] : []),
    { header: 'About', width: 146, cell: (f) => f.detail || NONE },
    { header: 'Open', width: 62, sort: (f) => f.standing?.open_now ?? 0, phone: 'top right', phoneLabel: 'Open', cell: (f) => f.standing?.open_now ?? 0 },
    { header: 'Overdue', width: 82, sort: (f) => f.standing?.overdue ?? 0, phone: 'low right', phoneLabel: 'Overdue', cell: (f) => (f.standing?.overdue ? <Bad>{f.standing.overdue}</Bad> : 0) },
    { header: '30 days', width: 80, sort: (f) => f.standing?.total ?? 0, cell: (f) => f.standing?.total ?? 0 },
    {
      header: 'Most reported', width: 178, sort: (f) => f.standing?.top_issue?.count ?? 0,
      cell: (f) => { const top = f.standing?.top_issue; return top ? `${top.name}${top.count > 1 ? ` (${top.count})` : ''}` : NONE; },
    },
    { header: 'Last ticket', width: 106, sort: (f) => Date.parse(f.standing?.last_raised_at ?? '') || 0, cell: (f) => (f.standing?.last_raised_at ? dayOf(f.standing.last_raised_at) : NONE) },
  ];

  return (
    <Register noun="facility" many="facilities" rows={facilities.map((f) => ({ ...f, standing: standing.get(f.id) }))} load={joined(load, figures)} rowKey={(f) => f.id}
      tabs={TABS} columns={columns} add={role === 'admin' ? 'Add facility' : undefined}
      text={(f) => `${f.name} ${f.facility_type_name} ${f.detail}`}
      filters={[
        ...(everyCampus ? [{ key: 'campus', label: 'Campus', options: campuses, keep: (f: Row, id: string) => String(f.campus) === id }] : []),
        { key: 'type', label: 'Type', options: facilityTypes, keep: (f, id) => String(f.facility_type) === id },
      ]}
      panel={(f, close) => (f ? <FacilityPanel facility={f} onClose={close} /> : <FacilityForm facility={null} onClose={close} />)} />
  );
}

/** "56 across 5 campuses", or "14 on the Nairobi register". */
export function FacilitiesLine() {
  const everyCampus = EVERY_CAMPUS_ROLES.includes(useRole() ?? 'hos');
  const { facilities, loading } = useFacilities();
  const { campuses } = useCampuses();
  if (loading) return <>{'\u00a0'}</>;
  return <>{everyCampus ? `${facilities.length} across ${plural(campuses.length, 'campus', 'campuses')}` : `${facilities.length} on the ${facilities[0]?.campus_name ?? 'campus'} register`}</>;
}

/** One building: how it stands, what is open there, and what is reported there most. */
function FacilityPanel({ facility: f, onClose }: { facility: Row; onClose: () => void }) {
  const role = useRole() ?? 'hos';
  const [editing, setEditing] = useState(false);
  const { tickets, totalTickets, loading } = useTickets({ facility: f.id, status: 'active', ordering: 'resolution_due_at', page_size: SHOWN });
  const issues = [...useStanding('service_item', f.id).standing.values()].filter((i) => i.total > 0).sort((a, b) => b.total - a.total).slice(0, 4);
  if (editing) return <FacilityForm facility={f} onClose={onClose} />;
  const overdue = f.standing?.overdue ?? 0;
  return (
    <Popup title={f.name} sub={[`${f.facility_type_name}, ${f.campus_name}`, f.detail].filter(Boolean).join('. ')} onClose={onClose}
      footer={<>
        {role === 'admin' && <Button variant="outline" className="mr-auto" onClick={() => setEditing(true)}>Edit</Button>}
        <Button asChild variant="outline"><Link to={sectionHref(role, 'tickets', { campus: EVERY_CAMPUS_ROLES.includes(role) ? f.campus : undefined, building: f.id })}>See its tickets</Link></Button>
      </>}>
      <SmallFigures figures={[
        { label: 'Open', value: f.standing?.open_now ?? 0 },
        { label: 'Overdue', value: overdue, bad: overdue > 0 },
        { label: '30 days', value: f.standing?.total ?? 0 },
        { label: 'On time', value: roundPct(f.standing?.resolution_sla_pct) },
      ]} />
      <PopupSection title="Open now">
        <JobRows jobs={tickets} sub={(t) => [t.location_detail, t.assigned_to?.full_name ?? 'nobody yet'].filter(Boolean).join(', ')} empty={loading ? 'Loading…' : 'Nothing is open here.'} />
        {totalTickets > SHOWN && <p className="mt-1.5 text-sm text-text-muted">{totalTickets - SHOWN} more</p>}
      </PopupSection>
      {issues.length > 0 && <PopupSection title="Most reported, 30 days"><ShareBars bars={issues.map((i) => ({ label: i.label, value: i.total }))} /></PopupSection>}
    </Popup>
  );
}

function FacilityForm({ facility, onClose }: { facility: Facility | null; onClose: () => void }) {
  const { facilityTypes } = useFacilityTypes();
  const { campuses } = useCampuses();
  const { refetch } = useFacilities();
  const { save, busy } = useSave();
  const [name, setName] = useState(facility?.name ?? '');
  const [detail, setDetail] = useState(facility?.detail ?? '');
  const [campus, setCampus] = useState<number | null>(facility?.campus ?? null);
  const [type, setType] = useState<number | null>(facility?.facility_type ?? null);
  const [error, setError] = useState('');

  async function submit() {
    if (!name.trim() || campus == null || type == null) return setError('Write its name and choose its type and campus.');
    const payload = { name: name.trim(), detail: detail.trim(), campus, facility_type: type };
    const saved = await save(() => (facility ? updateFacility(facility.id, payload) : createFacility(payload)), {
      done: facility ? 'Saved.' : `${payload.name} added.`, failed: 'The facility was not saved.',
    });
    if (!saved) return;
    void refetch();
    onClose();
  }

  return (
    <Popup title={facility?.name ?? 'Add facility'} sub={facility ? 'Changes show in New Ticket at once' : 'It shows in New Ticket at once'} onClose={onClose} onSubmit={submit}
      footer={<PopupActions onCancel={onClose} submit={facility ? 'Save' : 'Add facility'} busy={busy} />}>
      <Fields>
        <TextField label="Name" wide value={name} onChange={setName} />
        <PickField label="Type" options={facilityTypes} value={type} onChange={(id) => setType(Number(id))} />
        <PickField label="Campus" options={campuses} value={campus} onChange={(id) => setCampus(Number(id))} />
        <TextField label="About" wide value={detail} maxLength={80} placeholder="Block C, 120 rooms" onChange={setDetail} />
      </Fields>
      <FormError>{error}</FormError>
    </Popup>
  );
}
