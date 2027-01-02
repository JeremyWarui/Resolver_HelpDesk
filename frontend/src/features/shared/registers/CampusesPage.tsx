import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { BoxedRows, Popup, PopupActions, PopupSection, SmallFigures } from '@/components/layout/Popup';
import { PanelRow } from '@/components/shared/data/Panel';
import { Register } from '@/components/shared/data/Register';
import { Bad, type RowColumn } from '@/components/shared/data/RowTable';
import { Flagged } from '@/components/shared/data/FigureTable';
import { Fields, FormError, TextField } from '@/components/shared/forms/Field';
import { AppointPanel } from '@/features/shared/people/AppointPanel';
import { UserPanel } from '@/features/shared/people/UserPanel';
import { ROLE_SHORT } from '@/constants/roles';
import { sectionHref } from '@/constants/roleNav';
import { useDelete } from '@/hooks/useDelete';
import { joined } from '@/hooks/load';
import { useStanding } from '@/hooks/useAnalytics';
import { useTrades } from '@/hooks/useCatalogue';
import { useCampusRoster } from '@/hooks/useOrganizations';
import { useSave } from '@/hooks/useSave';
import { useTechnicians } from '@/hooks/useTechnicians';
import { createCampus, deleteCampus, updateCampus } from '@/lib/api/organizations';
import { useRole } from '@/lib/auth/permissions';
import type { CampusRosterRow, StandingRow } from '@/types';
import { plural, roundPct } from '@/utils/format';

type Row = CampusRosterRow & { standing?: StandingRow };

const TABS = [
  { key: 'all', label: 'All', keep: () => true },
  { key: 'empty', label: 'Post empty', keep: (c: Row) => !c.hos_name || !c.hod_name },
  { key: 'overdue', label: 'With overdue', keep: (c: Row) => !!c.standing?.overdue },
];

const COLUMNS: RowColumn<Row>[] = [
  { header: 'Campus', width: 120, sort: (c) => c.name, phone: 'top left', cell: (c) => c.name },
  { header: 'HOS', width: 150, phone: 'low left', cell: (c) => c.hos_name ?? <Bad>Nobody</Bad> },
  { header: 'HOD', width: 150, cell: (c) => c.hod_name ?? <Bad>Nobody</Bad> },
  { header: 'Technicians', width: 104, sort: (c) => c.technician_count, cell: (c) => c.technician_count },
  { header: 'Buildings', width: 94, sort: (c) => c.facility_count, cell: (c) => c.facility_count },
  { header: 'Open', width: 70, sort: (c) => c.standing?.open_now ?? 0, phone: 'top right', phoneLabel: 'Open', cell: (c) => c.standing?.open_now ?? 0 },
  { header: 'Overdue', width: 84, sort: (c) => c.standing?.overdue ?? 0, phone: 'low right', phoneLabel: 'Overdue', cell: (c) => (c.standing?.overdue ? <Bad>{c.standing.overdue}</Bad> : 0) },
  { header: 'On time', width: 84, sort: (c) => c.standing?.resolution_sla_pct ?? -1, cell: (c) => roundPct(c.standing?.resolution_sla_pct) },
];

/** Every campus: who runs it, and how it is doing. Only the admin adds or edits one. */
export default function CampusesPage() {
  const isAdmin = useRole() === 'admin';
  const { campuses, ...load } = useCampusRoster();
  const { standing, ...figures } = useStanding('campus');
  return (
    <Register noun="campus" many="campuses" rows={campuses.map((c) => ({ ...c, standing: standing.get(c.id) }))} load={joined(load, figures)} rowKey={(c) => c.id}
      tabs={TABS} columns={COLUMNS} add={isAdmin ? 'Add campus' : undefined} text={(c) => [c.name, c.code, c.hos_name, c.hod_name].join(' ')}
      note="On time covers the last 30 days."
      panel={(c, close) => (c ? <CampusPanel campus={c} onClose={close} /> : <CampusForm campus={null} onClose={close} />)} />
  );
}

/** What a button in a campus's panel opens in its place: its form, an empty post, or a technician for a section. */
type Doing = 'edit' | 'hos' | 'hod' | { trade: number };

/** One campus: how it stands, who is in charge, and who works in each section. */
function CampusPanel({ campus: c, onClose }: { campus: Row; onClose: () => void }) {
  const role = useRole() ?? 'manager';
  const isAdmin = role === 'admin';
  const { technicians, loading, failed } = useTechnicians({ campus: c.id });
  const { trades } = useTrades();
  const [doing, setDoing] = useState<Doing | null>(null);
  if (doing === 'edit') return <CampusForm campus={c} onClose={onClose} />;
  if (doing === 'hos' || doing === 'hod') return <AppointPanel role={doing} campus={c} onClose={onClose} />;
  if (doing) return <UserPanel user={null} start={{ role: 'technician', campusId: c.id, tradeIds: [doing.trade] }} onClose={onClose} />;

  const s = c.standing;
  const act = (label: string, name: string, to: Doing) => isAdmin && <Button size="sm" variant="outline" aria-label={`${label} ${name}`} onClick={() => setDoing(to)}>{label}</Button>;
  return (
    <Popup title={c.name} sub={`${plural(c.facility_count, 'building')}, ${plural(c.technician_count, 'technician')}`} onClose={onClose}
      footer={<>
        {isAdmin && <Button variant="outline" className="mr-auto" onClick={() => setDoing('edit')}>Edit</Button>}
        <Button asChild variant="outline"><Link to={sectionHref(role, 'tickets', { campus: c.id })}>See its tickets</Link></Button>
      </>}>
      <SmallFigures figures={[
        { label: 'Open', value: s?.open_now ?? 0 },
        { label: 'Overdue', value: s?.overdue ?? 0, bad: !!s?.overdue },
        { label: 'Resolved', value: s?.settled ?? 0 },
        { label: 'On time', value: roundPct(s?.resolution_sla_pct) },
      ]} />
      <PopupSection title="In charge">
        <BoxedRows>
          {(['hos', 'hod'] as const).map((post) => {
            const name = post === 'hos' ? c.hos_name : c.hod_name;
            return <PanelRow key={post} title={ROLE_SHORT[post]} sub={name ?? <Flagged bad>Nobody</Flagged>} right={!name && act('Appoint', ROLE_SHORT[post], post)} />;
          })}
        </BoxedRows>
      </PopupSection>
      <PopupSection title="Technicians by section">
        <BoxedRows>
          {trades.map((t) => {
            const names = technicians.filter((x) => x.trade_ids.includes(t.id)).map((x) => x.full_name).join(', ');
            return <PanelRow key={t.id} title={t.name} sub={names || (loading ? 'Loading…' : failed ? 'Could not load' : <Flagged bad>No technician</Flagged>)} right={!names && !loading && !failed && act('Add', `a ${t.name} technician`, { trade: t.id })} />;
          })}
        </BoxedRows>
      </PopupSection>
    </Popup>
  );
}

function CampusForm({ campus, onClose }: { campus: CampusRosterRow | null; onClose: () => void }) {
  const { refetch } = useCampusRoster();
  const { save, busy } = useSave();
  const [name, setName] = useState(campus?.name ?? '');
  const [code, setCode] = useState(campus?.code ?? '');
  const [error, setError] = useState('');
  const done = () => { refetch(); onClose(); };
  const del = useDelete({ name: campus?.name ?? '', run: () => deleteCampus(campus!.id), failed: 'The campus was not deleted.', after: done });

  async function submit() {
    if (!name.trim() || !code.trim()) return setError('Write its name and its code.');
    const payload = { name: name.trim(), code: code.trim().toUpperCase() };
    if (await save(() => (campus ? updateCampus(campus.id, payload) : createCampus(payload)), { done: campus ? 'Saved.' : `${payload.name} added.`, failed: 'The campus was not saved.' })) done();
  }

  if (del.confirm) return del.confirm;
  return (
    <Popup title={campus?.name ?? 'Add campus'} sub={campus ? undefined : 'It can have its own people and buildings'} onClose={onClose} onSubmit={submit}
      footer={<PopupActions onCancel={onClose} submit={campus ? 'Save' : 'Add campus'} busy={busy} left={campus && campus.facility_count === 0 && campus.technician_count === 0 && del.button} />}>
      <Fields>
        <TextField label="Name" value={name} onChange={setName} />
        <TextField label="Code" value={code} maxLength={10} placeholder="NRB" help="It is in every ticket number." onChange={setCode} />
      </Fields>
      <FormError>{error}</FormError>
    </Popup>
  );
}
