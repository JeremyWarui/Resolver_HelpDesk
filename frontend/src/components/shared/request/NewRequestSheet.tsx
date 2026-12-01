// Raising a request: kinds of work, each with its facilities and issues, then
// a check, then the job card it became. Every job is its own ticket and goes
// to its own section; the requester grades nothing and routes nothing.

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronLeft, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { FilterPills } from '@/components/shared/data/FilterPills';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { TradeSection } from '@/components/shared/request/TradeSection';
import { FIELD } from '@/components/shared/forms/field';
import { RequestSent, type SectionLine } from '@/components/shared/request/RequestSent';
import { ReviewJobs } from '@/components/shared/request/ReviewJobs';
import { formatPhoneLocal } from '@/utils/phone';
import { isBlank, missing, newTrade, tally, toJobs, type Gap, type TradeDraft, moveIssue, type IssueDraft } from '@/components/shared/request/draft';
import type { Problem } from '@/components/shared/request/IssuePicker';
import { ConfirmDialog } from '@/components/shared/feedback/ConfirmDialog';
import { useCatalog, useCampusFacilities } from '@/hooks/useCatalogue';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { addJobsToCard, createJobCard, uploadAttachments } from '@/lib/api/tickets';
import { useAuthStore } from '@/stores/authStore';
import { ROLE_BASE } from '@/constants/roles';
import { drfMessages } from '@/utils/handleDRFError';
import type { CreatedJobCard } from '@/types';

/** Where the sheet opens: on a kind of work, or adding to a card already sent. */
export interface RequestStart {
  tradeCode?: string;
  cardNo?: string;
}

type Step = 'build' | 'review' | 'sent';

export function NewRequestSheet({ open, start, onOpenChange }: {
  open: boolean;
  start?: RequestStart;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const invalidate = useTicketInvalidate();
  const catalog = (useCatalog().data ?? []).filter((t) => t.is_active);
  const { data: facilities = [] } = useCampusFacilities(user?.home_campus_id ?? null);

  const [trades, setTrades] = useState<TradeDraft[]>([]);
  const [onPhone, setOnPhone] = useState<number | null>(null);
  const [step, setStep] = useState<Step>('build');
  const [contact, setContact] = useState('');
  const [problem, setProblem] = useState<Gap | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ card: CreatedJobCard; jobs: number; lines: SectionLine[] } | null>(null);
  const [discarding, setDiscarding] = useState(false);

  // Opening starts afresh. The kind of work it was opened for is added once the catalogue has it.
  const [wasOpen, setWasOpen] = useState(false);
  const [waitingFor, setWaitingFor] = useState<string | null>(null);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setTrades([]);
      setOnPhone(null);
      setWaitingFor(start?.tradeCode ?? null);
      setStep('build');
      setContact(formatPhoneLocal(user?.phone));
      setProblem(null);
      setSent(null);
      setDiscarding(false);
    }
  }
  const startTrade = waitingFor ? catalog.find((t) => t.code === waitingFor) : undefined;
  if (startTrade) {
    setWaitingFor(null);
    setTrades([newTrade(startTrade.id)]);
    setOnPhone(startTrade.id);
  }

  const tradeOf = (id: number) => catalog.find((t) => t.id === id);
  /** Every active problem, of every kind of work: the issue search reaches across them. */
  const problems: Problem[] = catalog.flatMap((t) => t.items.filter((i) => i.is_active)
    .map((i) => ({ ...i, tradeId: t.id, tradeName: t.name, tradeCode: t.code })));
  const describe = (itemId: number) => problems.find((p) => p.id === itemId)?.asks_description ?? false;
  const { jobs, facilities: places } = tally(trades);
  const shown = onPhone ?? trades[0]?.tradeId ?? null;

  const add = (tradeId: number) => {
    if (!trades.some((t) => t.tradeId === tradeId)) setTrades([...trades, newTrade(tradeId)]);
    setOnPhone(tradeId);
    setProblem(null);
  };
  // Any change clears the gap Review found; the next Review looks again.
  const update = (draft: TradeDraft) => { setTrades(trades.map((t) => (t.tradeId === draft.tradeId ? draft : t))); setProblem(null); };
  /** An issue picks a problem from another kind of work: it moves to that kind of work's section. */
  const move = (from: number, blockKey: number, issue: IssueDraft, to: number) => {
    setTrades(moveIssue(trades, from, blockKey, issue, to));
    setOnPhone(to);
    setProblem(null);
  };
  const remove = (tradeId: number) => {
    setTrades(trades.filter((t) => t.tradeId !== tradeId));
    setProblem(null);
    if (onPhone === tradeId) setOnPhone(null);
  };

  const lines: SectionLine[] = trades.map((t) => {
    const trade = tradeOf(t.tradeId);
    const names = t.facilities.map((f) => facilities.find((x) => x.id === f.facilityId)?.name).filter((n): n is string => !!n);
    return { code: trade?.code ?? '', name: trade?.name ?? '', jobs: tally([t]).jobs, facilities: [...new Set(names)] };
  });

  /** Every way out of the sheet: a request with anything in it asks first. */
  const close = () => (step !== 'sent' && !isBlank(trades) ? setDiscarding(true) : onOpenChange(false));

  /** To the check, or to the first thing still missing: its section shown and open, the field outlined and focused. */
  function review() {
    const gap = missing(trades, describe);
    setProblem(gap);
    if (!gap) return setStep('review');
    setOnPhone(gap.tradeId);
    setTrades(trades.map((t) => (t.tradeId === gap.tradeId ? { ...t, open: true } : t)));
  }

  async function submit() {
    setBusy(true);
    try {
      const planned = toJobs(trades);
      const payload = { jobs: planned.map((p) => p.job), ...(contact.trim() ? { contact_phone: contact.trim() } : {}) };
      const card = start?.cardNo ? await addJobsToCard(start.cardNo, payload) : await createJobCard(payload);
      // Photos go up once the jobs exist, to every job their issue made.
      const failed: string[] = [];
      for (const [i, p] of planned.entries()) {
        const job = card.jobs[i];
        if (!job || p.files.length === 0) continue;
        try { await uploadAttachments(job.id, p.files, 'before'); } catch { failed.push(job.ticket_no); }
      }
      if (failed.length) toast.warning(`${card.card_no} is sent, but the photos on ${failed.join(', ')} did not upload. Add them from each job.`);
      setSent({ card, jobs: planned.length, lines });
      setStep('sent');
    } catch (error) {
      toast.error(drfMessages(error).join(' ') || 'The request did not send. Please try again.');
    } finally {
      invalidate();
      setBusy(false);
    }
  }

  const goesTo = lines.map((l) => l.name).join(', ');
  const title = start?.cardNo ? `Add jobs to ${start.cardNo}` : 'New Ticket';

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className={cn('flex max-w-none flex-col gap-0 overflow-hidden border-0 p-0 shadow-dialog',
          'max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:translate-x-0 max-sm:translate-y-0',
          step === 'sent' ? 'bg-card sm:w-154 sm:rounded-panel' : cn('bg-sheet sm:w-250 sm:rounded-panel', step === 'build' ? 'sm:h-[min(840px,calc(100dvh-2rem))]' : 'sm:max-h-[min(840px,calc(100dvh-2rem))]'))}
      >
        {step === 'sent' && sent ? (
          <RequestSent
            cardNo={sent.card.card_no}
            jobs={sent.jobs}
            added={!!start?.cardNo}
            lines={sent.lines}
            onAnother={() => { setTrades([]); setOnPhone(null); setStep('build'); setSent(null); }}
            onOpenCard={() => { onOpenChange(false); navigate(`${ROLE_BASE[user?.role ?? 'user']}/cards/${sent.card.card_no}`); }}
          />
        ) : (
          <>
            <header className="flex items-center gap-3 border-b border-divider bg-card px-3 sm:px-6 max-sm:h-14 sm:py-4.5">
              <Button variant="ghost" size="icon" className="size-8 sm:order-last" aria-label="Close" onClick={close}><X className="size-4.5" /></Button>
              <div className="flex flex-1 flex-col gap-1">
                <DialogTitle className="text-lg leading-natural font-extrabold tracking-[-0.02em] sm:text-xl">{step === 'review' ? 'Review and submit' : title}</DialogTitle>
                <DialogDescription className="hidden text-ui text-text-muted sm:block">
                  {step === 'review'
                    ? 'Check each job before it goes. Each section gets only its own jobs.'
                    : 'Pick a kind of work, then its facilities and issues. Each kind of work goes to its own section.'}
                </DialogDescription>
              </div>
              <span className={cn('text-detail text-text-muted', step === 'build' && 'sm:hidden')}>Step {step === 'review' ? 2 : 1} of 2</span>
            </header>

            {step === 'build' ? (
              <>
                <div className="flex flex-col gap-2 px-3.5 pt-3 pb-1 sm:hidden">
                  <span className="text-xs font-semibold text-text-muted">KIND OF WORK</span>
                  <FilterPills
                    className="flex-nowrap overflow-x-auto [scrollbar-width:none] [&>button]:h-8.5"
                    active={String(shown ?? '')}
                    onChange={(key) => add(Number(key))}
                    pills={catalog.map((t) => {
                      const draft = trades.find((d) => d.tradeId === t.id);
                      return {
                        key: String(t.id),
                        label: t.id === shown ? `${t.name}${draft ? ` · ${tally([draft]).jobs}` : ''}` : <TradeBadge code={t.code} name={t.name} className="text-ui font-semibold text-text-body" />,
                      };
                    })}
                  />
                  {trades.length === 0 && <p className="text-detail text-text-muted">{FIRST_STEP}</p>}
                </div>

                {/* Each section clips its corners, so without shrink-0 it would squeeze to fit and hide its rows instead of the body scrolling. */}
                <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto *:shrink-0 px-3.5 py-2 sm:px-6 sm:py-4">
                  {trades.map((t) => {
                    const trade = tradeOf(t.tradeId);
                    return trade && (
                      <TradeSection key={t.tradeId} draft={t} trade={trade} facilities={facilities} problems={problems} tenant={user?.full_name ?? ''} shownOnPhone={t.tradeId === shown}
                        gap={problem?.tradeId === t.tradeId ? problem : null}
                        onChange={update} onMove={(blockKey, issue, to) => move(t.tradeId, blockKey, issue, to)} onRemove={() => remove(t.tradeId)} />
                    );
                  })}
                  <AddKind trades={catalog.filter((t) => !trades.some((d) => d.tradeId === t.id))} none={trades.length === 0} onAdd={add} />
                </div>

                <footer className="flex items-center gap-3 border-t border-divider bg-card px-3.5 pt-3 pb-5 sm:px-6 sm:py-3.5">
                  <span role={problem ? 'alert' : undefined} className={cn('flex-1 text-ui', problem && 'text-pill-overdue')}>
                    {problem?.text ?? <><b className="font-bold">{jobs} job{jobs === 1 ? '' : 's'}</b> <span className="text-text-muted">· {places} facilit{places === 1 ? 'y' : 'ies'}{goesTo && <span className="hidden sm:inline"> · goes to {goesTo}</span>}</span></>}
                  </span>
                  <Input aria-label="Contact number" placeholder="Contact number (optional)" value={contact} onChange={(e) => setContact(e.target.value)}
                    className={cn(FIELD, 'hidden w-55 px-2.5 sm:block')} />
                  <Button variant="ghost" className="hidden sm:inline-flex" onClick={close}>Cancel</Button>
                  <Button className="h-11 px-5.5 sm:h-9 sm:px-3" disabled={jobs === 0} onClick={review}>
                    <span className="sm:hidden">Review</span><span className="hidden sm:inline">Review and submit</span>
                  </Button>
                </footer>
              </>
            ) : (
              <>
                <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto *:shrink-0 px-3.5 py-4 sm:px-6">
                  <ReviewJobs trades={trades} catalog={catalog} facilities={facilities} campus={user?.home_campus_name ?? ''} onEdit={() => setStep('build')} />
                </div>
                <footer className="flex flex-wrap items-center gap-3 border-t border-divider bg-card px-3.5 pt-3 pb-5 sm:flex-nowrap sm:px-6 sm:py-3.5">
                  <div className="flex flex-1 flex-col gap-0.5">
                    <span className="text-ui"><b className="font-bold">{jobs} job{jobs === 1 ? '' : 's'}</b> <span className="text-text-muted">· {trades.length} section{trades.length === 1 ? '' : 's'} · {places} facilit{places === 1 ? 'y' : 'ies'}</span></span>
                    <span className="text-xs text-text-muted">You get one update per job card when work moves.</span>
                  </div>
                  <label className="relative w-full sm:w-55">
                    <span className="pointer-events-none absolute top-2.25 left-2.75 text-xs font-semibold text-text-quiet">Contact</span>
                    <Input aria-label="Contact number" value={contact} onChange={(e) => setContact(e.target.value)} className={cn(FIELD, 'pl-17.5')} />
                  </label>
                  <Button variant="outline" onClick={() => setStep('build')} disabled={busy}><ChevronLeft />Back</Button>
                  <Button onClick={submit} disabled={busy}>
                    {busy ? 'Sending…' : start?.cardNo ? `Add ${jobs} job${jobs === 1 ? '' : 's'} to the card` : `Send ${jobs} job${jobs === 1 ? '' : 's'}`}
                  </Button>
                </footer>
              </>
            )}
          </>
        )}
      </DialogContent>
      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title="Discard this ticket?"
        description={jobs ? `Your ${jobs} job${jobs === 1 ? '' : 's'} will be lost.` : 'What you have filled in will be lost.'}
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        variant="destructive"
        onConfirm={() => { setDiscarding(false); onOpenChange(false); }}
      />
    </Dialog>
  );
}

const FIRST_STEP = 'Pick the kind of work first. You can add more kinds before you send.';

/** The kinds of work not on the request yet, to add one. A computer only; a phone picks from the chips. */
function AddKind({ trades, none, onAdd }: { trades: { id: number; code: string; name: string }[]; none: boolean; onAdd: (id: number) => void }) {
  if (trades.length === 0) return null;
  return (
    <div className="hidden flex-wrap items-center gap-2 rounded-lg border border-dashed border-control-border bg-card px-4 py-2.5 sm:flex">
      <span className="inline-flex items-center gap-1.5 text-ui font-semibold text-link"><Plus className="size-3.5" aria-hidden />{none ? 'Pick a kind of work' : 'Add another kind of work'}</span>
      <span className="flex-1" />
      {trades.map((t) => (
        <Button key={t.id} variant="outline" className="h-8" onClick={() => onAdd(t.id)} aria-label={`Add ${t.name}`}>
          <TradeBadge code={t.code} name={t.name} />
        </Button>
      ))}
      {none && <p className="basis-full text-detail text-text-muted">{FIRST_STEP}</p>}
    </div>
  );
}
