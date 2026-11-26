// One issue at one facility: what is wrong, where in it, and a word on it. A
// row in a grid on a computer, a small card of its own on a phone.

import { useRef } from 'react';
import { Camera, Copy, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { jobsIn, type IssueDraft } from '@/components/shared/request/draft';
import type { CatalogItem } from '@/lib/api/catalogue';

/** The columns an issue row shares with the labels over it. */
export const ISSUE_GRID = 'sm:grid sm:grid-cols-[24px_minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1.5fr)_100px] sm:gap-x-2.5';

export const FIELD = 'h-9 rounded-lg border-control-border text-ui shadow-none md:text-ui';

export function IssueRow({ n, issue, items, hint, onChange, onCopy, onRemove }: {
  /** Its number in the section. */
  n: number;
  issue: IssueDraft;
  items: CatalogItem[];
  /** The placeholder for where in the facility, by its type. */
  hint: string;
  onChange: (issue: IssueDraft) => void;
  onCopy: () => void;
  onRemove: () => void;
}) {
  const photos = useRef<HTMLInputElement>(null);
  const jobs = jobsIn(issue);
  const set = (part: Partial<IssueDraft>) => onChange({ ...issue, ...part });
  const icon = 'size-8 max-sm:border max-sm:border-control-border max-sm:bg-card';

  return (
    <div className={cn('flex flex-col gap-2 rounded-xl border border-card-border bg-card px-3 py-2.5',
      'sm:items-center sm:rounded-none sm:border-0 sm:bg-transparent sm:px-0 sm:py-0.75', ISSUE_GRID)}>
      <div className="flex items-center gap-2 sm:contents">
        <span className="w-4 shrink-0 text-xs tabular-nums text-text-muted sm:w-auto sm:text-center">{n}</span>
        <Select value={issue.itemId == null ? '' : String(issue.itemId)} onValueChange={(v) => set({ itemId: Number(v) })}>
          <SelectTrigger aria-label={`Issue for row ${n}`} className={cn(FIELD, 'w-full min-w-0 flex-1 px-2.5')}>
            <SelectValue placeholder="Choose an issue" />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="flex gap-2 pl-6 sm:contents">
        <span className="relative min-w-0 flex-1">
          <Input aria-label={`Room for row ${n}`} placeholder={hint} value={issue.rooms}
            onChange={(e) => set({ rooms: e.target.value })} className={cn(FIELD, 'px-2.5', jobs > 1 && 'sm:pr-15')} />
          {jobs > 1 && (
            <span className="absolute top-2.25 right-2 hidden rounded-full bg-pill-open-bg px-1.75 py-px text-micro font-semibold text-pill-open sm:inline">
              {jobs} jobs
            </span>
          )}
        </span>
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

      <Input aria-label={`Description for row ${n}`} placeholder="Description (optional)" value={issue.description}
        onChange={(e) => set({ description: e.target.value })} className={cn(FIELD, 'ml-6 w-[calc(100%-24px)] px-2.5 sm:ml-0 sm:w-full')} />
    </div>
  );
}
