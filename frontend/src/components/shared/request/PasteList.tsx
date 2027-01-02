import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Popup, PopupActions } from '@/components/layout/Popup';
import { TextBox } from '@/components/shared/forms/Field';
import { BuildingField } from '@/components/shared/request/BuildingField';
import type { Facility } from '@/types';
import { withParam } from '@/utils/address';

/** The page header's way into the list, which opens as `?paste=1`. */
export function PasteListButton() {
  const [, setParams] = useSearchParams();
  return <Button variant="outline" onClick={() => setParams(withParam('paste', '1'))}>Paste a list</Button>;
}

/** Several problems in one building, a line for each, added to the form as rows. */
export function PasteList({ facilities, building, onAdd, onClose }: {
  facilities: Facility[];
  /** The building it starts on. */
  building: number | null;
  onAdd: (text: string, facility: Facility) => void;
  onClose: () => void;
}) {
  const [facilityId, setFacilityId] = useState(building);
  const [text, setText] = useState('');
  const facility = facilities.find((f) => f.id === facilityId);
  return (
    <Popup shape="small" title="Paste a list" sub="One problem on each line, room first." onClose={onClose} onSubmit={() => facility && onAdd(text, facility)}
      footer={<PopupActions onCancel={onClose} submit="Add to the table" disabled={!facility || !text.trim()} />}>
      <div>
        <Label htmlFor="paste-building">Building</Label>
        <BuildingField id="paste-building" label="Building" facilities={facilities} value={facilityId} onPick={(f) => setFacilityId(f?.id ?? null)}
          className="h-10 w-full rounded-md border border-control-border bg-card px-2.75 text-sm outline-none placeholder:text-text-muted focus:border-ring focus:ring-3 focus:ring-ring/50 max-sm:text-base" />
      </div>
      <TextBox label="Problems" rows={9} value={text} placeholder={'12 tap dripping\n14, 15 light blown'} onChange={setText} />
    </Popup>
  );
}
