// One facility in a kind of work, and the issues in it. A computer picks the
// type and then the facility; a phone picks the facility from one list.

import { MapPin, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { FACILITY_TILES, type FacilityTypeValue } from '@/constants/catalogue';
import { FIELD, ISSUE_GRID, IssueRow } from '@/components/shared/request/IssueRow';
import { newIssue, type FacilityDraft } from '@/components/shared/request/draft';
import type { CatalogItem } from '@/lib/api/catalogue';
import type { Facility } from '@/types';

export function FacilityBlock({ block, facilities, items, first, start, onChange, onRemove }: {
  block: FacilityDraft;
  /** Every facility at the requester's campus. */
  facilities: Facility[];
  items: CatalogItem[];
  /** The first block in its section carries the column labels. */
  first: boolean;
  /** The number of its first issue in the section. */
  start: number;
  onChange: (block: FacilityDraft) => void;
  onRemove: () => void;
}) {
  const types = [...new Set(facilities.map((f) => f.facility_type_code))];
  const ofType = facilities.filter((f) => f.facility_type_code === block.typeCode);
  const chosen = facilities.find((f) => f.id === block.facilityId);
  const hint = block.typeCode ? FACILITY_TILES[block.typeCode].hint : 'Room or spot';
  const setIssues = (issues: FacilityDraft['issues']) => onChange({ ...block, issues });
  const pick = (id: string) => {
    const facility = facilities.find((f) => String(f.id) === id);
    onChange({ ...block, facilityId: facility?.id ?? null, typeCode: facility?.facility_type_code ?? block.typeCode });
  };

  return (
    <div className={cn('flex flex-col gap-2 sm:gap-0 sm:pt-3 sm:pb-2', !first && 'sm:border-t sm:border-divider')}>
      <div className={cn('flex items-center gap-2 sm:items-center sm:pb-1.5', ISSUE_GRID)}>
        <MapPin className="size-4 shrink-0 text-text-muted sm:justify-self-center" aria-hidden />
        {/* A phone: the facility and its type in one choice. */}
        <Select value={block.facilityId == null ? '' : String(block.facilityId)} onValueChange={pick}>
          <SelectTrigger aria-label="Facility" className={cn(FIELD, 'w-full flex-1 px-2.5 font-semibold sm:hidden')}>
            <SelectValue placeholder="Choose a facility" />
          </SelectTrigger>
          <SelectContent>
            {facilities.map((f) => (
              <SelectItem key={f.id} value={String(f.id)}>{f.name} · {FACILITY_TILES[f.facility_type_code]?.label ?? f.facility_type_name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {/* A computer: the type, then the facility of that type. */}
        <span className="hidden gap-2 sm:col-span-2 sm:flex">
          <Select value={block.typeCode ?? ''} onValueChange={(v) => onChange({ ...block, typeCode: v as FacilityTypeValue, facilityId: null })}>
            <SelectTrigger aria-label="Type of facility" className={cn(FIELD, 'w-32.5 px-2.5')}>
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent>
              {types.map((code) => <SelectItem key={code} value={code}>{FACILITY_TILES[code]?.label ?? code}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={chosen && chosen.facility_type_code === block.typeCode ? String(chosen.id) : ''} onValueChange={pick} disabled={!block.typeCode}>
            <SelectTrigger aria-label="Facility of that type" className={cn(FIELD, 'flex-1 px-2.5 font-semibold')}>
              <SelectValue placeholder="Choose a facility" />
            </SelectTrigger>
            <SelectContent>
              {ofType.map((f) => <SelectItem key={f.id} value={String(f.id)}>{f.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </span>
        <span className="hidden sm:block" />
        <span className="hidden justify-end sm:flex">
          <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove ${chosen?.name ?? 'this facility'}`} onClick={onRemove}><X className="size-3.75" /></Button>
        </span>
      </div>

      {first && (
        <div className={cn('hidden pt-0.5 text-xs leading-natural font-medium text-text-muted', ISSUE_GRID)}>
          <span /><span>Issue</span><span>Room / area</span><span>Description</span><span />
        </div>
      )}

      {block.issues.map((issue, i) => (
        <IssueRow
          key={issue.key}
          n={start + i}
          issue={issue}
          items={items}
          hint={hint}
          onChange={(next) => setIssues(block.issues.map((x) => (x.key === issue.key ? next : x)))}
          onCopy={() => setIssues([...block.issues.slice(0, i + 1), newIssue({ itemId: issue.itemId, description: issue.description }), ...block.issues.slice(i + 1)])}
          onRemove={() => (block.issues.length > 1 ? setIssues(block.issues.filter((x) => x.key !== issue.key)) : onRemove())}
        />
      ))}

      <div className={ISSUE_GRID}>
        <Button variant="ghost" className="h-7.5 justify-self-start px-0 pl-6 text-link hover:bg-transparent sm:col-start-2 sm:pl-0"
          onClick={() => setIssues([...block.issues, newIssue()])}>
          <Plus className="size-3.5" />Add issue
        </Button>
      </div>
    </div>
  );
}
