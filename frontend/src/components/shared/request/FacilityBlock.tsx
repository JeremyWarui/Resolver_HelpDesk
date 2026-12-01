// One facility in a kind of work, and the issues in it: the facility picked
// from one searchable field, then a row per issue.

import { useEffect, useRef, useState } from 'react';
import { MapPin, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { FacilityPicker } from '@/components/shared/request/FacilityPicker';
import { ISSUE_GRID, IssueRow } from '@/components/shared/request/IssueRow';
import { newIssue, type FacilityDraft, type Gap, type IssueDraft } from '@/components/shared/request/draft';
import type { Problem } from '@/components/shared/request/IssuePicker';
import { useCatalogCounts } from '@/hooks/useCatalogue';
import type { Facility } from '@/types';

export function FacilityBlock({ block, facilities, problems, tradeId, first, start, tenant, gap, onChange, onMove, onRemove }: {
  block: FacilityDraft;
  /** Every facility at the requester's campus. */
  facilities: Facility[];
  /** Every active problem, of every kind of work, and the kind of work this block is in. */
  problems: Problem[];
  tradeId: number;
  /** The first block in its section carries the column labels. */
  first: boolean;
  /** The number of its first issue in the section. */
  start: number;
  /** Who a job at Staff Quarters is for until said otherwise: the requester. */
  tenant: string;
  /** What stops the request going: outlined and focused here when it is this block's facility or one of its issues. */
  gap: Gap | null;
  onChange: (block: FacilityDraft) => void;
  /** A problem from another kind of work was picked: the issue moves there. */
  onMove: (issue: IssueDraft, tradeId: number) => void;
  onRemove: () => void;
}) {
  const counts = useCatalogCounts(block.facilityId);
  // The row Enter opened, whose issue field takes the focus.
  const [focusKey, setFocusKey] = useState<number | null>(null);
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
    // An issue the facility's type is not offered at is cleared, to be picked again.
    const offered = (itemId: number | null) => {
      const shown = problems.find((p) => p.id === itemId)?.shown_in;
      return itemId == null || !shown || shown.includes(facility.facility_type_code);
    };
    onChange({
      ...block,
      facilityId: facility.id,
      typeCode: facility.facility_type_code,
      issues: block.issues.map((i) => ({
        ...i,
        ...(toQuarters && !i.where ? { where: tenant } : {}),
        ...(offered(i.itemId) ? {} : { itemId: null }),
      })),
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
          problems={problems}
          tradeId={tradeId}
          facilityName={chosen?.name ?? null}
          counts={counts}
          focus={focusKey === issue.key}
          type={block.typeCode}
          gap={gap?.field !== 'facility' && gap?.key === issue.key ? gap : null}
          onChange={(next) => setIssues(block.issues.map((x) => (x.key === issue.key ? next : x)))}
          onPick={(problem, next) => {
            if (problem.tradeId !== tradeId) return onMove({ ...issue, itemId: problem.id }, problem.tradeId);
            const picked = block.issues.map((x) => (x.key === issue.key ? { ...x, itemId: problem.id } : x));
            if (!next) return setIssues(picked);
            // Enter opens the next row with the place carried over.
            const after = fresh({ where: issue.where });
            setIssues([...picked.slice(0, i + 1), after, ...picked.slice(i + 1)]);
            setFocusKey(after.key);
          }}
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
