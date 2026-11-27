import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SetupPage, type SetupChip } from '@/components/shared/data/SetupPage';
import type { FigureColumn } from '@/components/shared/data/FigureTable';
import { SideField, SideForm } from '@/components/shared/forms/SideForm';
import { ConfirmDialog } from '@/components/shared/feedback/ConfirmDialog';
import { createCampus, deleteCampus, updateCampus } from '@/lib/api/organizations';
import { useCampusRoster } from '@/hooks/useOrganizations';
import { handleDRFError } from '@/utils/handleDRFError';
import type { CampusRosterRow } from '@/types';

const CHIPS: SetupChip<CampusRosterRow>[] = [
  { key: 'all', label: 'All' },
  { key: 'vacant', label: 'No head of section', match: (c) => !c.hos_name },
];

const COLUMNS: FigureColumn<CampusRosterRow>[] = [
  {
    header: 'Campus', track: 'minmax(0,1.3fr)', cell: (c) => (
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate font-semibold">{c.name}</span>
        <span className="rounded-sm border border-chip-border px-1.5 font-mono text-micro text-text-muted">{c.code}</span>
      </span>
    ),
  },
  { header: 'Location', track: 'minmax(0,1.3fr)', cell: (c) => <span className="block truncate text-text-body">{c.location || '—'}</span> },
  { header: 'Head of section', track: 'minmax(0,1.2fr)', cell: (c) => (c.hos_name ? c.hos_name : <span className="font-semibold text-amber-ink">Vacant</span>) },
  { header: 'Technicians', track: '100px', right: true, cell: (c) => c.technician_count },
];

/**
 * The campus register (A3's pattern): each campus with its head of section
 * and technician count. Each has one Maintenance section, and a ticket goes to
 * the campus its requester is based at. The admin manages it; the manager
 * reads it with `manage={false}`.
 */
export default function CampusesPage({ manage = true }: { manage?: boolean }) {
  const { campuses, loading, refetch } = useCampusRoster();
  return (
    <SetupPage
      label="Campuses"
      rows={loading ? null : campuses}
      rowKey={(c) => c.id}
      chips={CHIPS}
      search={{ label: 'Search campuses', placeholder: 'Search name, code or place', text: (c) => `${c.name} ${c.code} ${c.location}` }}
      columns={COLUMNS}
      empty={{ title: 'No campuses yet', body: 'Add one so tickets can be routed to it.' }}
      form={manage ? (row, close) => <CampusForm campus={row} onSaved={refetch} onClose={close} /> : undefined}
    />
  );
}

/** A campus: its name, code and where it is; an existing one can be deleted, once confirmed. */
function CampusForm({ campus, onSaved, onClose }: { campus: CampusRosterRow | null; onSaved: () => void; onClose: () => void }) {
  const [name, setName] = useState(campus?.name ?? '');
  const [code, setCode] = useState(campus?.code ?? '');
  const [location, setLocation] = useState(campus?.location ?? '');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function save() {
    if (!name.trim() || !code.trim()) return toast.error('A campus needs a name and a code');
    setSaving(true);
    try {
      if (campus) await updateCampus(campus.id, { name, code, location });
      else await createCampus({ name, code, location });
      toast.success(campus ? 'Saved' : `${name} added`);
      onSaved();
      onClose();
    } catch (error) {
      handleDRFError(error, { fallbackMessage: 'The campus could not be saved' });
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!campus) return;
    setDeleting(true);
    try {
      await deleteCampus(campus.id);
      toast.success(`${campus.name} deleted`);
      onSaved();
      onClose();
    } catch (error) {
      handleDRFError(error, { fallbackMessage: 'The campus could not be deleted' });
    } finally {
      setDeleting(false);
    }
  }

  return (
    <SideForm
      title={campus?.name ?? 'New campus'}
      saving={saving}
      submitLabel={campus ? 'Save changes' : 'Add campus'}
      aside={campus && <Button type="button" variant="ghost" className="text-tone-red" onClick={() => setConfirming(true)}>Delete</Button>}
      onSubmit={save}
      onClose={onClose}
    >
      <SideField label="Name" htmlFor="campus-name"><Input id="campus-name" value={name} onChange={(e) => setName(e.target.value)} className="h-9" /></SideField>
      <SideField label="Code" htmlFor="campus-code"><Input id="campus-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. NRB" className="h-9" /></SideField>
      <SideField label="Location" htmlFor="campus-location"><Input id="campus-location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Where it is" className="h-9" /></SideField>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Delete ${campus?.name}?`}
        description="It is deleted for good. This cannot be undone."
        confirmLabel="Delete"
        variant="destructive"
        loading={deleting}
        onConfirm={remove}
      />
    </SideForm>
  );
}
