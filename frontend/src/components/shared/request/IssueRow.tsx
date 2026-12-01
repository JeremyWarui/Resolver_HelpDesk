// One issue at one facility: what is wrong, where in it, and a word on it. A
// row in a grid on a computer, a small card of its own on a phone.

import { useEffect, useRef } from 'react';
import { Camera, Copy, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { jobsIn, type Gap, type IssueDraft } from '@/components/shared/request/draft';
import { FACILITY_TILES, type FacilityTypeValue } from '@/constants/catalogue';
import { IssuePicker, type Problem } from '@/components/shared/request/IssuePicker';
import { FIELD } from '@/components/shared/forms/field';

/** The columns an issue row shares with the labels over it. */
export const ISSUE_GRID = 'sm:grid sm:grid-cols-[24px_minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1.5fr)_100px] sm:gap-x-2.5';


export function IssueRow({ n, issue, problems, tradeId, facilityName, counts, focus, type, gap, onChange, onPick, onCopy, onRemove }: {
  /** Its number in the section. */
  n: number;
  issue: IssueDraft;
  /** Every active problem, of every kind of work, and the kind of work this row is in. */
  problems: Problem[];
  tradeId: number;
  facilityName: string | null;
  /** Jobs raised at the facility on each problem. */
  counts: Record<string, number> | undefined;
  /** Opened by Enter on the row before: its issue field takes the focus. */
  focus: boolean;
  /** The facility's type, which names the location field. */
  type: FacilityTypeValue | null;
  /** What this row still needs before the request can go; outlined and focused. */
  gap: Gap | null;
  onChange: (issue: IssueDraft) => void;
  onPick: (problem: Problem, next: boolean) => void;
  onCopy: () => void;
  onRemove: () => void;
}) {
  const photos = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLButtonElement>(null);
  const place = useRef<HTMLInputElement>(null);
  const said = useRef<HTMLInputElement>(null);
  useEffect(() => { if (gap) ({ issue: picker, where: place, description: said, facility: picker }[gap.field]).current?.focus(); }, [gap]);
  useEffect(() => { if (focus) picker.current?.click(); }, [focus]);
  const describe = problems.find((p) => p.id === issue.itemId)?.asks_description ?? false;
  const jobs = jobsIn(issue, type);
  const tile = type ? FACILITY_TILES[type] : null;
  const where = tile?.where ?? 'Where';
  const set = (part: Partial<IssueDraft>) => onChange({ ...issue, ...part });
  const icon = 'size-8 max-sm:border max-sm:border-control-border max-sm:bg-card';

  return (
    <div className={cn('flex flex-col gap-2 rounded-xl border border-card-border bg-card px-3 py-2.5',
      'sm:items-center sm:rounded-none sm:border-0 sm:bg-transparent sm:px-0 sm:py-0.75', ISSUE_GRID,
      gap && 'ring-2 ring-destructive sm:rounded-md')}>
      <div className="flex items-center gap-2 sm:contents">
        <span className="w-4 shrink-0 text-xs tabular-nums text-text-muted sm:w-auto sm:text-center">{n}</span>
        <IssuePicker ref={picker} problems={problems} tradeId={tradeId} facilityName={facilityName} facilityType={type} counts={counts}
          value={issue.itemId} label={`Issue for row ${n}`} invalid={gap?.field === 'issue'} onPick={onPick} />
      </div>

      <div className="flex gap-2 pl-6 sm:contents">
        {/* The label sits in the field, and follows the facility's type. */}
        <label className={cn(FIELD, 'flex min-w-0 flex-1 items-center gap-2 border bg-card px-2.75 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50')}>
          <span className="shrink-0 text-xs font-semibold text-text-quiet">{where}</span>
          <input ref={place} aria-label={`${where} for row ${n}`} aria-invalid={gap?.field === 'where' || undefined} placeholder={tile?.hint ?? 'Pick the facility first'} value={issue.where}
            onChange={(e) => set({ where: e.target.value })} className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-text-muted" />
          {jobs > 1 && (
            <span className="hidden shrink-0 rounded-full bg-pill-open-bg px-1.75 py-px text-micro font-semibold text-pill-open sm:inline">
              {jobs} jobs
            </span>
          )}
        </label>
        <span className="flex shrink-0 justify-end gap-2 sm:order-last sm:gap-0">
          <Button variant="ghost" size="icon" className={cn(icon, issue.files.length > 0 && 'text-action')}
            aria-label={issue.files.length ? `Photos for row ${n}: ${issue.files.length}` : `Photo for row ${n}`}
            onClick={() => photos.current?.click()}><Camera className="size-3.75" /></Button>
          <input ref={photos} type="file" accept="image/*" multiple hidden aria-label={`Photo file for row ${n}`}
            onChange={(e) => { set({ files: [...issue.files, ...Array.from(e.target.files ?? [])] }); e.target.value = ''; }} />
          <Button variant="ghost" size="icon" className={cn(icon, 'max-sm:hidden')} aria-label={`Copy row ${n}`} onClick={onCopy}><Copy className="size-3.75" /></Button>
          <Button variant="ghost" size="icon" className={icon} aria-label={`Remove row ${n}`} onClick={onRemove}><Trash2 className="size-3.75" /></Button>
        </span>
      </div>

      <Input ref={said} aria-label={`Description for row ${n}`} aria-required={describe || undefined} aria-invalid={gap?.field === 'description' || undefined}
        placeholder={describe ? 'Describe the problem (needed)' : type === 'residential' ? "House no. if known, and what's wrong" : 'Description (optional)'} value={issue.description}
        onChange={(e) => set({ description: e.target.value })} className={cn(FIELD, 'ml-6 w-[calc(100%-24px)] px-2.5 sm:ml-0 sm:w-full')} />
    </div>
  );
}
