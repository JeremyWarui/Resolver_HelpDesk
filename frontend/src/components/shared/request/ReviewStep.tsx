// The second step of a request: every job it will make, checked before it goes.

import { ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ContactField } from '@/components/shared/request/ContactField';
import { ReviewJobs } from '@/components/shared/request/ReviewJobs';
import { tally } from '@/components/shared/request/draft';
import type { RequestDraft } from '@/hooks/tickets/useRequestDraft';
import type { Facility } from '@/types';
import { plural } from '@/utils/format';

export function ReviewStep({ draft, facilities, campus, contact, onContact, adding, busy, onBack, onSend }: {
  draft: RequestDraft;
  facilities: Facility[];
  campus: string;
  contact: string;
  onContact: (contact: string) => void;
  /** The jobs go onto a card already sent. */
  adding: boolean;
  busy: boolean;
  onBack: () => void;
  onSend: () => void;
}) {
  const { jobs, facilities: places } = tally(draft.trades);
  const sendLabel = adding ? `Add ${plural(jobs, 'job')} to the card` : `Send ${plural(jobs, 'job')}`;
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto *:shrink-0 px-3.5 py-4 sm:px-6">
        <ReviewJobs trades={draft.trades} catalog={draft.catalog} facilities={facilities} campus={campus} onEdit={onBack} />
      </div>
      <footer className="flex flex-wrap items-center gap-3 border-t border-divider bg-card px-3.5 pt-3 pb-5 sm:flex-nowrap sm:px-6 sm:py-3.5">
        <div className="flex flex-1 flex-col gap-0.5">
          <span className="text-ui"><b className="font-bold">{plural(jobs, 'job')}</b> <span className="text-text-muted">· {plural(draft.trades.length, 'section')} · {plural(places, 'facility', 'facilities')}</span></span>
          <span className="text-xs text-text-muted">You get one update per job card when work moves.</span>
        </div>
        <ContactField value={contact} onChange={onContact} className="w-full" />
        <Button variant="outline" onClick={onBack} disabled={busy}><ChevronLeft />Back</Button>
        <Button onClick={onSend} disabled={busy}>{busy ? 'Sending…' : sendLabel}</Button>
      </footer>
    </>
  );
}
