import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { AREA, FIELD } from '@/components/shared/forms/field';
import { DialogActions } from '@/components/shared/forms/DialogActions';
import { BuildingField } from '@/components/shared/request/BuildingField';
import { cn } from '@/lib/utils';
import type { Facility } from '@/types';
import { withParam } from '@/utils/address';

/** The page header's way into the list, which opens as `?paste=1`. */
export function PasteListButton() {
  const [, setParams] = useSearchParams();
  return <Button variant="outline" className="h-10.5 bg-sheet px-4 text-sm" onClick={() => setParams(withParam('paste', '1'))}>Paste a list</Button>;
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
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (facility) onAdd(text, facility);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-130">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Paste a list</DialogTitle>
            <DialogDescription>One problem on each line, room first.</DialogDescription>
          </DialogHeader>
          <label className="flex flex-col gap-1.5 text-ui font-semibold" htmlFor="paste-building">Building
            <BuildingField id="paste-building" label="Building" facilities={facilities} value={facilityId} onPick={(f) => setFacilityId(f?.id ?? null)}
              className={cn(FIELD, 'w-full border bg-card px-3 font-normal outline-none placeholder:text-text-muted focus:border-ring focus:ring-3 focus:ring-ring/50')} />
          </label>
          <label className="flex flex-col gap-1.5 text-ui font-semibold">Problems
            <Textarea rows={9} value={text} onChange={(e) => setText(e.target.value)} placeholder={'12 tap dripping\n14, 15 light blown'} className={cn(AREA, 'font-normal')} />
          </label>
          <DialogActions onCancel={onClose} submitLabel="Add to the table" disabled={!facility || !text.trim()} />
        </form>
      </DialogContent>
    </Dialog>
  );
}
