// One job card, as the person who sent it follows it: how far it has got, a
// section per kind of work, a rating given in the row, and a job withdrawn
// while nobody has it yet.

import { useRef, useState } from 'react';
import { Camera, MoreHorizontal, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { Pill } from '@/components/shared/ticket/Pill';
import { Stars } from '@/components/shared/ticket/Stars';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { useCardJobs } from '@/hooks/tickets/useCardTotals';
import { useRating } from '@/hooks/tickets/useRating';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { cancelJob, uploadAttachments } from '@/lib/api/tickets';
import { shortDateTime } from '@/utils/date';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import type { Ticket } from '@/types';

const ROW = 'grid grid-cols-[70px_minmax(0,1.3fr)_minmax(0,1.3fr)_110px_140px_150px] items-center gap-3 px-3.5';

const done = (t: Ticket) => t.status === 'resolved' || t.status === 'closed';
/** The jobs still on the card: a cancelled one says nothing about where it stands. */
const kept = (jobs: Ticket[]) => jobs.filter((t) => t.status !== 'cancelled');
const toRate = (t: Ticket) => t.status === 'resolved' && t.rating == null;
/** Withdrawn by its requester only while nobody has it. */
const cancellable = (t: Ticket) => t.status === 'open' && !t.assigned_to;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The whole card in one word: Open until work starts, then In Progress until every job is done. */
function cardStatus(all: Ticket[]): Ticket['status'] {
  const jobs = kept(all);
  if (!jobs.length) return 'cancelled';
  if (jobs.every((t) => t.status === 'closed')) return 'closed';
  if (jobs.every(done)) return 'resolved';
  return jobs.some((t) => t.status !== 'open') ? 'in_progress' : 'open';
}

/** Where a collapsed section stands, in a word. */
function sectionState(all: Ticket[]): string {
  const jobs = kept(all);
  if (!jobs.length) return 'cancelled';
  if (jobs.every((t) => done(t) && t.rating != null)) return 'rated';
  if (jobs.every(done)) return 'done';
  if (jobs.some((t) => t.status === 'in_progress')) return 'in progress';
  if (jobs.some((t) => t.status === 'pending')) return 'on hold';
  if (jobs.some((t) => t.status === 'assigned')) return 'assigned';
  return 'waiting';
}

export default function JobCardView({ cardNo, onTicketSelect, onAddJobs }: {
  cardNo: string;
  onTicketSelect?: (id: number) => void;
  onAddJobs: () => void;
}) {
  const { jobs, loading } = useCardJobs(cardNo, true);
  const [opened, setOpened] = useState<Record<string, boolean>>({});

  if (loading) return <SkeletonRows label="Loading the job card…" className="px-5 py-4" />;
  if (jobs.length === 0) return <EmptyState kind="error" title="Job card not found" body="It may not exist, or it was raised by someone else." />;

  const sections = [...new Map(jobs.map((t) => [t.trade.name, t.trade])).values()].map((trade) => ({
    trade, jobs: jobs.filter((t) => t.trade.name === trade.name),
  }));
  // A section opens by itself when it holds something to do: a job to rate, or one that can still be withdrawn.
  const isOpen = (name: string, list: Ticket[]) => opened[name] ?? list.some((t) => toRate(t) || cancellable(t));
  const shown = sections.filter((s) => isOpen(s.trade.name, s.jobs));
  const folded = sections.filter((s) => !isOpen(s.trade.name, s.jobs));
  const raised = jobs.reduce((first, t) => (t.created_at < first ? t.created_at : first), jobs[0].created_at);
  const places = new Set(jobs.map((t) => t.facility)).size;
  const live = kept(jobs).length;
  const finished = jobs.filter(done).length;
  const share = (n: number) => `${live ? (n / live) * 100 : 0}%`;
  const working = jobs.filter((t) => t.status === 'in_progress').length;
  const rateable = jobs.filter(toRate);

  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <div className="flex items-center gap-6 rounded-lg border border-card-border bg-card px-4 py-3.5">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="text-xl font-semibold">{cardNo}</span>
            <Pill tone={cardStatus(jobs)} />
          </div>
          <p className="text-ui text-text-muted">
            Raised {shortDateTime(raised)} · {plural(jobs.length, 'job')} · {places} facilit{places === 1 ? 'y' : 'ies'} · {plural(sections.length, 'section')}
          </p>
        </div>
        <span className="flex-1" />
        <div className="flex w-65 flex-col gap-1.5" aria-label={`${finished} of ${live} done`}>
          <div className="flex justify-between text-ui">
            <span className="font-semibold">{finished} of {live} done</span>
            {rateable.length > 0 && <span className="text-text-muted">{rateable.length} to rate</span>}
          </div>
          <span className="flex h-1.5 overflow-hidden rounded-full bg-chip-border">
            <span className="bg-tone-green" style={{ width: share(finished) }} />
            <span className="bg-tone-amber" style={{ width: share(working) }} />
          </span>
        </div>
        <Button variant="outline" onClick={onAddJobs}><Plus />Add jobs</Button>
        {rateable.length > 0 && <RateMany jobs={rateable} primary label={`Rate all ${rateable.length} resolved`} />}
      </div>

      {shown.map(({ trade, jobs: list }) => {
        const resolved = list.filter(done).length;
        const waiting = list.filter(toRate);
        return (
          <section key={trade.name} aria-label={trade.name} className="overflow-hidden rounded-lg border border-card-border bg-card">
            <div className="flex h-11 items-center gap-2.5 bg-row-group px-3.5">
              <TradeBadge code={trade.code} />
              <button type="button" className="text-sm font-semibold" onClick={() => setOpened({ ...opened, [trade.name]: false })}>{trade.name}</button>
              <span className="text-xs text-text-muted">{resolved} of {kept(list).length} resolved</span>
              <span className="flex-1" />
              {waiting.length > 0 && <RateMany jobs={waiting} label={`Rate ${waiting.length} resolved`} />}
            </div>
            <div role="table" aria-label={`${trade.name} jobs`}>
              {list.map((t) => <JobRow key={t.id} job={t} others={jobs.length - 1} onOpen={() => onTicketSelect?.(t.id)} />)}
            </div>
          </section>
        );
      })}

      {folded.length > 0 && (
        <div className="grid grid-cols-3 gap-2.5">
          {folded.map(({ trade, jobs: list }) => (
            <button key={trade.name} type="button" onClick={() => setOpened({ ...opened, [trade.name]: true })}
              className="flex items-center gap-2.5 rounded-lg border border-card-border bg-card px-3.5 py-3 text-left hover:bg-row-group">
              <TradeBadge code={trade.code} />
              <span className="text-ui font-semibold">{trade.name}</span>
              <span className="text-xs text-text-muted">{kept(list).length ? `${list.filter(done).length} of ${kept(list).length} · ` : ''}{sectionState(list)}</span>
            </button>
          ))}
        </div>
      )}

      {jobs.some(cancellable) && (
        <p className="text-detail text-text-muted">You can cancel a job until it is assigned. After that, the section head decides.</p>
      )}
    </div>
  );
}

function JobRow({ job, others, onOpen }: { job: Ticket; others: number; onOpen: () => void }) {
  const { rate, busy } = useRating();
  const n = job.job_card_no ? job.ticket_no.slice(job.job_card_no.length) : job.ticket_no;
  const where = [job.facility, job.location_detail].filter(Boolean).join(' · ');
  let right;
  if (toRate(job)) right = <Stars label={job.ticket_no} disabled={busy} onRate={(stars) => rate([job], stars)} />;
  else if (job.rating != null) right = <span className="inline-flex items-center gap-1.5"><Stars value={job.rating} size="sm" /><span className="text-micro text-text-muted">rated</span></span>;
  else if (cancellable(job)) right = <RowMenu job={job} n={n} others={others} />;
  else right = <span className="text-text-muted">—</span>;

  return (
    <div role="row" tabIndex={0} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }}
      className={cn(ROW, 'box-content h-11 cursor-pointer border-t border-divider text-ui hover:bg-row-group focus-visible:bg-row-group focus-visible:outline-none')}>
      <span role="cell" className="font-mono text-xs text-text-body">{n}</span>
      <span role="cell" className="truncate font-medium">{job.service_item?.name ?? job.description}</span>
      <span role="cell" className="truncate text-text-body">{where}</span>
      <span role="cell"><Pill tone={job.status} /></span>
      <span role="cell" className="truncate text-text-muted">{job.assigned_to?.full_name ?? 'Not assigned yet'}</span>
      <span role="cell" className="justify-self-end" onClick={(e) => e.stopPropagation()}>{right}</span>
    </div>
  );
}

/** A photo, or withdrawing the job, for one nobody has yet. */
function RowMenu({ job, n, others }: { job: Ticket; n: string; others: number }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const photos = useRef<HTMLInputElement>(null);
  const invalidate = useTicketInvalidate();

  async function withdraw() {
    setBusy(true);
    try {
      await cancelJob(job.id, reason.trim());
      toast.success(`${job.ticket_no} is cancelled.`);
      setOpen(false);
    } catch {
      toast.error(`Could not cancel ${job.ticket_no}. It may have been assigned.`);
    } finally {
      invalidate(job.id);
      setBusy(false);
    }
  }

  async function attach(files: File[]) {
    if (!files.length) return;
    try {
      await uploadAttachments(job.id, files, 'before');
      toast.success(files.length === 1 ? 'Photo added.' : `${files.length} photos added.`);
      setOpen(false);
    } catch {
      toast.error('Could not add the photo.');
    } finally {
      invalidate(job.id);
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8 data-[state=open]:bg-subtle" aria-label={`Actions for ${n}`}><MoreHorizontal /></Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-75">
        <button type="button" onClick={() => photos.current?.click()} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.25 text-ui hover:bg-subtle">
          <Camera className="size-3.75" aria-hidden />Add a photo
        </button>
        <input ref={photos} type="file" accept="image/*" multiple hidden aria-label="Photo file"
          onChange={(e) => { attach(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        <div className="mx-1.5 my-1 h-px bg-divider" />
        <div className="flex flex-col gap-2 rounded-lg bg-row-failed px-2.5 pt-2.5 pb-2">
          <span className="inline-flex items-center gap-2 text-ui font-bold text-pill-critical"><Trash2 className="size-3.75" aria-hidden />Cancel this job</span>
          <span className="text-detail leading-[1.45] text-text-label">
            It is not assigned yet, so you can cancel it.{others > 0 && ` The other ${plural(others, 'job')} carry on.`}
          </span>
          <Input aria-label="Reason" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)}
            className="h-9 rounded-lg border-control-border bg-card text-ui shadow-none md:text-ui" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" className="h-7.5" onClick={() => setOpen(false)}>Keep it</Button>
            <Button variant="destructive" className="h-7.5" disabled={busy} onClick={withdraw}>Cancel job</Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Rates several resolved jobs alike, in one choice of stars. */
function RateMany({ jobs, label, primary = false }: { jobs: Ticket[]; label: string; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  const { rate, busy } = useRating();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant={primary ? 'default' : 'outline'} className={primary ? undefined : 'h-7.5'}>{label}</Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-auto flex-col items-start gap-2 p-3">
        <span className="text-ui font-semibold">How was the work on {plural(jobs.length, 'job')}?</span>
        <span className="text-detail text-text-muted">Rating them closes them.</span>
        <Stars label={`${jobs.length} jobs`} disabled={busy} onRate={async (stars) => { await rate(jobs, stars); setOpen(false); }} />
      </PopoverContent>
    </Popover>
  );
}
