// One facility in a kind of work, and the issues in it: the facility picked
// from one searchable field, then a row per issue.

import { useEffect, useRef } from 'react';
import { MapPin, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { FacilityPicker } from '@/components/shared/request/FacilityPicker';
import { ISSUE_GRID, IssueRow } from '@/components/shared/request/IssueRow';
import { newIssue, type FacilityDraft, type Gap } from '@/components/shared/request/draft';
import type { CatalogItem } from '@/lib/api/catalogue';
import type { Facility } from '@/types';

export function FacilityBlock({ block, facilities, items, first, start, tenant, gap, onChange, onRemove }: {
  block: FacilityDraft;
  /** Every facility at the requester's campus. */
  facilities: Facility[];
  items: CatalogItem[];
  /** The first block in its section carries the column labels. */
  first: boolean;
  /** The number of its first issue in the section. */
  start: number;
  /** Who a job at Staff Quarters is for until said otherwise: the requester. */
  tenant: string;
  /** What stops the request going: outlined and focused here when it is this block's facility or one of its issues. */
  gap: Gap | null;
  onChange: (block: FacilityDraft) => void;
  onRemove: () => void;
}) {
  const chosen = facilities.find((f) => f.id === block.facilityId);
  const picker = useRef<HTMLSpanElement>(null);
  const noFacility = gap?.field === 'facility' && gap.key === block.key ? gap : null;
  useEffect(() => { if (noFacility) picker.current?.querySelector('button')?.focus(); }, [noFacility]);
  const quarters = block.typeCode === 'residential';
  const setIssues = (issues: FacilityDraft['issues']) => onChange({ ...block, issues });
  /** A new issue at Staff Quarters starts with the requester as the tenant. */
  const fresh = (from: Parameters<typeof newIssue>[0] = {}) => newIssue({ ...(quarters ? { where: tenant } : {}), ...from });
  const pick = (facility: Facility) => {
    const toQuarters = facility.facility_type_code === 'residential';
    onChange({
      ...block,
      facilityId: facility.id,
      typeCode: facility.facility_type_code,
      issues: block.issues.map((i) => (toQuarters && !i.where ? { ...i, where: tenant } : i)),
    });
  };

  return (
    <div className={cn('flex flex-col gap-2 sm:gap-0 sm:pt-3 sm:pb-2', !first && 'sm:border-t sm:border-divider')}>
      <div className={cn('flex items-center gap-2 sm:pb-1.5', ISSUE_GRID)}>
        <MapPin className="size-4 shrink-0 text-text-muted sm:justify-self-center" aria-hidden />
        <span ref={picker} className={cn('flex min-w-0 flex-1 rounded-md sm:col-span-2', noFacility && 'ring-2 ring-destructive')}>
          <FacilityPicker facilities={facilities} value={block.facilityId} onPick={pick} />
        </span>
        <span className="hidden sm:block" />
        <span className="hidden justify-end sm:flex">
          <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove ${chosen?.name ?? 'this facility'}`} onClick={onRemove}><X className="size-3.75" /></Button>
        </span>
      </div>

      {first && (
        <div className={cn('hidden pt-0.5 text-xs leading-natural font-medium text-text-muted', ISSUE_GRID)}>
          <span /><span>Issue</span><span>Where</span><span>Description</span><span />
        </div>
      )}

      {block.issues.map((issue, i) => (
        <IssueRow
          key={issue.key}
          n={start + i}
          issue={issue}
          items={items}
          type={block.typeCode}
          gap={gap?.field !== 'facility' && gap?.key === issue.key ? gap : null}
          onChange={(next) => setIssues(block.issues.map((x) => (x.key === issue.key ? next : x)))}
          onCopy={() => setIssues([...block.issues.slice(0, i + 1), fresh({ itemId: issue.itemId, description: issue.description }), ...block.issues.slice(i + 1)])}
          onRemove={() => (block.issues.length > 1 ? setIssues(block.issues.filter((x) => x.key !== issue.key)) : onRemove())}
        />
      ))}

      <div className={ISSUE_GRID}>
        <Button variant="ghost" className="h-7.5 justify-self-start px-0 pl-6 text-link hover:bg-transparent sm:col-start-2 sm:pl-0"
          onClick={() => setIssues([...block.issues, fresh()])}>
          <Plus className="size-3.5" />Add issue
        </Button>
      </div>
    </div>
  );
}
