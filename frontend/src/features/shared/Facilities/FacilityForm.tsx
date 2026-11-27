import { useId, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SidePanel } from '@/components/layout/SidePanel';
import { CampusSelect } from '@/components/shared/forms/CampusSelect';
import { createFacility, updateFacility } from '@/lib/api/organizations';
import { useFacilityTypes } from '@/hooks/useCatalogue';
import { handleDRFError } from '@/utils/handleDRFError';
import type { Facility } from '@/types';

/** A facility on the register, in the setup side panel: its name, campus and type. */
export function FacilityForm({ facility, onSaved, onClose }: { facility: Facility | null; onSaved: () => void; onClose: () => void }) {
  const titleId = useId();
  const { facilityTypes } = useFacilityTypes();
  const [name, setName] = useState(facility?.name ?? '');
  const [campus, setCampus] = useState(facility ? String(facility.campus) : '');
  const [type, setType] = useState(facility ? String(facility.facility_type) : '');
  const [saving, setSaving] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !campus || !type) return toast.error('A facility needs a name, a campus and a type');
    setSaving(true);
    try {
      const payload = { name: name.trim(), campus: Number(campus), facility_type: Number(type) };
      if (facility) await updateFacility(facility.id, payload);
      else await createFacility(payload);
      toast.success(facility ? 'Saved' : `${name.trim()} added`);
      onSaved();
      onClose();
    } catch (error) {
      handleDRFError(error, { fallbackMessage: 'The facility could not be saved' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SidePanel labelledBy={titleId} width="form" onClose={onClose}>
      <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-3 border-b border-divider px-4.5 py-4">
          <h2 id={titleId} className="flex-1 truncate text-lg leading-natural font-extrabold tracking-[-0.02em]">{facility?.name ?? 'New facility'}</h2>
          <Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={onClose}><X /></Button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4.5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="facility-name" className="text-detail font-semibold">Name</Label>
            <Input id="facility-name" value={name} onChange={(e) => setName(e.target.value)} className="h-9" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="facility-campus" className="text-detail font-semibold">Campus</Label>
              <CampusSelect id="facility-campus" value={campus} onValueChange={setCampus} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="facility-type" className="text-detail font-semibold">Type</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger id="facility-type" className="h-9 w-full"><SelectValue placeholder="Pick a type" /></SelectTrigger>
                <SelectContent>{facilityTypes.map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-divider px-4.5 py-3">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : facility ? 'Save changes' : 'Add facility'}</Button>
        </div>
      </form>
    </SidePanel>
  );
}
