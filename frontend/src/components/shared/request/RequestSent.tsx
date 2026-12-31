// What a request comes to, a line per kind of work and the section it goes to;
// and, once it is sent, the card it became.

import { Bell, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { formatDate } from '@/utils/date';
import { plural } from '@/utils/format';

export interface SectionLine {
  code: string;
  name: string;
  jobs: number;
  facilities: string[];
}

/** Each kind of work on a request, as the section that takes it. */
function SectionLines({ lines }: { lines: SectionLine[] }) {
  return (
    <ul aria-label="Sections">
      {lines.map((l) => (
        <li key={l.code} className="flex items-center gap-3 border-t border-divider py-3">
          <TradeBadge code={l.code} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm leading-natural font-semibold">{l.name} · {plural(l.jobs, 'job')}</span>
            <span className="truncate text-detail text-text-muted">{l.facilities.join(', ')}</span>
          </span>
          <span className="text-detail text-text-muted">{l.name} section</span>
        </li>
      ))}
    </ul>
  );
}

export function RequestSent({ cardNo, jobs, dueBy, added = false, lines, onAnother, onOpenCard }: {
  cardNo: string;
  /** The jobs just sent. */
  jobs: number;
  /** When the last of them is due. */
  dueBy: string;
  /** They were added to a card already sent. */
  added?: boolean;
  lines: SectionLine[];
  onAnother: () => void;
  onOpenCard: () => void;
}) {
  return (
    <div className="flex flex-col gap-4 px-7 pt-7 pb-5.5">
      <span className="inline-flex size-12 items-center justify-center rounded-full bg-pill-resolved-bg">
        <Check className="size-6 text-tone-green" strokeWidth={2.5} aria-hidden />
      </span>
      <div className="flex flex-col gap-1.5">
        <DialogTitle className="text-brand leading-natural font-extrabold tracking-[-0.02em]">Request sent</DialogTitle>
        <DialogDescription className="text-sm leading-normal text-text-label">
          Job card <b className="font-mono text-ui">{cardNo}</b> has {plural(jobs, added ? 'new job' : 'job')}, due by <b>{formatDate(dueBy)}</b>. Each section has its own jobs and will assign a technician.
        </DialogDescription>
      </div>
      <SectionLines lines={lines} />
      <p className="inline-flex items-center gap-2 text-detail text-text-muted">
        <Bell className="size-3.5" aria-hidden />You will get one update per job card when work moves, not one per job.
      </p>
      <div className="flex justify-end gap-2.5 pt-1">
        <Button variant="outline" onClick={onAnother}>Raise another</Button>
        <Button onClick={onOpenCard}>Open job card</Button>
      </div>
    </div>
  );
}
