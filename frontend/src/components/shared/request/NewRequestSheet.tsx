// Raises a request in three steps: fill it in, check it, then see the job card it made.

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/shared/feedback/ConfirmDialog';
import { BuildStep } from '@/components/shared/request/BuildStep';
import { RequestSent, type SectionLine } from '@/components/shared/request/RequestSent';
import { ReviewStep } from '@/components/shared/request/ReviewStep';
import { isBlank, tally } from '@/components/shared/request/draft';
import { useRequestDraft } from '@/hooks/tickets/useRequestDraft';
import { useSendRequest } from '@/hooks/tickets/useSendRequest';
import { useFacilities } from '@/hooks/useOrganizations';
import { cardHref } from '@/constants/roleNav';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import { plural } from '@/utils/format';
import { formatPhoneLocal } from '@/utils/phone';

/** Where the sheet opens: on a kind of work, or adding to a card already sent. */
export interface RequestStart {
  tradeCode?: string;
  cardNo?: string;
}

interface Props {
  open: boolean;
  start?: RequestStart;
  onOpenChange: (open: boolean) => void;
}

/** What was sent, for the last step. */
interface Sent {
  cardNo: string;
  jobs: number;
  dueBy: string;
  lines: SectionLine[];
}

/** The sheet's size and colour at each step. */
const LOOK = {
  build: 'bg-sheet sm:w-250 sm:rounded-panel sm:h-[min(840px,calc(100dvh-2rem))]',
  review: 'bg-sheet sm:w-250 sm:rounded-panel sm:max-h-[min(840px,calc(100dvh-2rem))]',
  sent: 'bg-card sm:w-154 sm:rounded-panel',
};

/** The request sheet. Each opening gets a new key, so it always starts empty. */
export function NewRequestSheet(props: Props) {
  const [opening, setOpening] = useState({ open: false, count: 0 });
  if (props.open !== opening.open) {
    setOpening({ open: props.open, count: props.open ? opening.count + 1 : opening.count });
  }
  return <RequestSheet key={opening.count} {...props} />;
}

function RequestSheet({ open, start, onOpenChange }: Props) {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const { facilities } = useFacilities(user?.home_campus_id ?? null);
  const draft = useRequestDraft(start?.tradeCode);
  const { send, busy } = useSendRequest(start?.cardNo);

  const [step, setStep] = useState<'build' | 'review' | 'sent'>('build');
  const [contact, setContact] = useState(formatPhoneLocal(user?.phone));
  const [sent, setSent] = useState<Sent | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const { jobs } = tally(draft.trades);

  /** Every way out of the sheet: a request with anything in it asks first. */
  const close = () => {
    if (step !== 'sent' && !isBlank(draft.trades)) setDiscarding(true);
    else onOpenChange(false);
  };

  const submit = async () => {
    const lines = draft.trades.map((t): SectionLine => {
      const trade = draft.catalog.find((c) => c.id === t.tradeId);
      const names = t.facilities.flatMap((block) => facilities.find((f) => f.id === block.facilityId)?.name ?? []);
      return { code: trade?.code ?? '', name: trade?.name ?? '', jobs: tally([t]).jobs, facilities: [...new Set(names)] };
    });
    const card = await send(draft.trades, contact);
    if (!card) return;
    setSent({ ...card, lines });
    setStep('sent');
  };

  const startAnother = () => {
    draft.clear();
    setSent(null);
    setStep('build');
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className={cn('flex max-w-none flex-col gap-0 overflow-hidden border-0 p-0 shadow-dialog',
          'max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:translate-x-0 max-sm:translate-y-0', LOOK[step])}
      >
        {step !== 'sent' && <SheetHeader step={step} cardNo={start?.cardNo} onClose={close} />}
        {step === 'build' && (
          <BuildStep draft={draft} facilities={facilities} tenant={user?.full_name ?? ''} contact={contact} onContact={setContact}
            onCancel={close} onReview={() => { if (draft.check()) setStep('review'); }} />
        )}
        {step === 'review' && (
          <ReviewStep draft={draft} facilities={facilities} campus={user?.home_campus_name ?? ''} contact={contact} onContact={setContact}
            adding={!!start?.cardNo} busy={busy} onBack={() => setStep('build')} onSend={submit} />
        )}
        {step === 'sent' && sent && (
          <RequestSent cardNo={sent.cardNo} jobs={sent.jobs} dueBy={sent.dueBy} added={!!start?.cardNo} lines={sent.lines} onAnother={startAnother}
            onOpenCard={() => { onOpenChange(false); navigate(cardHref(user?.role ?? 'user', sent.cardNo)); }} />
        )}
      </DialogContent>
      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title="Discard this ticket?"
        description={jobs ? `Your ${plural(jobs, 'job')} will be lost.` : 'What you have filled in will be lost.'}
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        variant="destructive"
        onConfirm={() => { setDiscarding(false); onOpenChange(false); }}
      />
    </Dialog>
  );
}

/** The title, what to do at this step, and the way out. `cardNo` is the card the jobs join. */
function SheetHeader({ step, cardNo, onClose }: { step: 'build' | 'review'; cardNo?: string; onClose: () => void }) {
  const reviewing = step === 'review';
  const title = cardNo ? `Add jobs to ${cardNo}` : 'New Ticket';
  return (
    <header className="flex items-center gap-3 border-b border-divider bg-card px-3 sm:px-6 max-sm:h-14 sm:py-4.5">
      <Button variant="ghost" size="icon" className="size-8 sm:order-last" aria-label="Close" onClick={onClose}><X className="size-4.5" /></Button>
      <div className="flex flex-1 flex-col gap-1">
        <DialogTitle className="text-lg leading-natural font-extrabold tracking-[-0.02em] sm:text-xl">{reviewing ? 'Review and submit' : title}</DialogTitle>
        <DialogDescription className="hidden text-ui text-text-muted sm:block">
          {reviewing
            ? 'Check each job before it goes. Each section gets only its own jobs.'
            : 'Pick a kind of work, then its facilities and issues. Each kind of work goes to its own section.'}
        </DialogDescription>
      </div>
      <span className={cn('text-detail text-text-muted', !reviewing && 'sm:hidden')}>Step {reviewing ? 2 : 1} of 2</span>
    </header>
  );
}
