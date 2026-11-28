import { useState } from 'react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SideField, SideForm } from '@/components/shared/forms/SideForm';
import { CampusSelect } from '@/components/shared/forms/CampusSelect';
import { createFacility, updateFacility } from '@/lib/api/organizations';
import { useFacilityTypes } from '@/hooks/useCatalogue';
import { handleDRFError } from '@/utils/handleDRFError';
import type { Facility } from '@/types';

/** A facility on the register, in the setup side panel: its name, a word on where it is, its campus and type. */
export function FacilityForm({ facility, onSaved, onClose }: { facility: Facility | null; onSaved: () => void; onClose: () => void }) {
  const { facilityTypes } = useFacilityTypes();
  const [name, setName] = useState(facility?.name ?? '');
  const [detail, setDetail] = useState(facility?.detail ?? '');
  const [campus, setCampus] = useState(facility ? String(facility.campus) : '');
  const [type, setType] = useState(facility ? String(facility.facility_type) : '');
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!name.trim() || !campus || !type) return toast.error('A facility needs a name, a campus and a type');
    setSaving(true);
    try {
      const payload = { name: name.trim(), detail: detail.trim(), campus: Number(campus), facility_type: Number(type) };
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
    <SideForm title={facility?.name ?? 'New facility'} saving={saving} submitLabel={facility ? 'Save changes' : 'Add facility'} onSubmit={save} onClose={onClose}>
      <SideField label="Name" htmlFor="facility-name"><Input id="facility-name" value={name} onChange={(e) => setName(e.target.value)} className="h-9" /></SideField>
      <SideField label="Where or what it is" htmlFor="facility-detail">
        <Input id="facility-detail" value={detail} maxLength={80} placeholder="Block C, or 120 rooms" onChange={(e) => setDetail(e.target.value)} className="h-9" />
      </SideField>
      <div className="grid grid-cols-2 gap-3">
        <SideField label="Campus" htmlFor="facility-campus"><CampusSelect id="facility-campus" value={campus} onValueChange={setCampus} /></SideField>
        <SideField label="Type" htmlFor="facility-type">
          <Select value={type} onValueChange={setType}>
            <SelectTrigger id="facility-type" className="h-9 w-full"><SelectValue placeholder="Pick a type" /></SelectTrigger>
            <SelectContent>{facilityTypes.map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>)}</SelectContent>
          </Select>
        </SideField>
      </div>
    </SideForm>
  );
}
