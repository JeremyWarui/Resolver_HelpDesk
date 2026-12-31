// One job card, for the person who sent it: follow each job, rate it, or cancel one nobody has yet.

import { useRef, useState } from 'react';
import { plural } from '@/utils/format';
import { Camera, MoreHorizontal, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { Pill } from '@/components/shared/ticket/Pill';
import { Stars } from '@/components/shared/ticket/Stars';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { RateJobs } from '@/components/shared/ticket/RateJobs';
import { cardStatus, firstRaised, kept, placeOf, toRate, tradesOn } from '@/components/shared/data/groups';
import { openable } from '@/components/shared/data/openable';
import { CardProgress } from '@/components/shared/data/CardProgress';
import { isDone as done } from '@/constants/tickets';
import { useCardJobs } from '@/hooks/tickets/useCardTotals';
import { useTicketInvalidate } from '@/hooks/tickets/useTicketDetail';
import { cancelJob } from '@/lib/api/tickets';
import { useAddPhotos } from '@/hooks/tickets/useAddPhotos';
import { formatDateTime } from '@/utils/date';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import type { Ticket } from '@/types';

/** One line on a computer; on a phone, the issue and status, then the place, then the technician and what to do. */
const ROW = 'grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3.5 py-3 sm:h-11.25 sm:grid-cols-[70px_minmax(0,1.3fr)_minmax(0,1.3fr)_110px_140px_150px] sm:py-0';

/** Withdrawn by its requester only while nobody has it. */
const cancellable = (t: Ticket) => t.status === 'open' && !t.assigned_to;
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
  onTicketSelect: (id: number) => void;
  onAddJobs: () => void;
}) {
  const { jobs, loading } = useCardJobs(cardNo, true);
  const [opened, setOpened] = useState<Record<string, boolean>>({});

  if (loading) return <SkeletonRows label="Loading the job card…" className="px-5 py-4" />;
  if (jobs.length === 0) return <EmptyState kind="error" title="Job card not found" body="It may not exist, or it was raised by someone else." />;

  const sections = tradesOn(jobs).map((trade) => ({ trade, jobs: jobs.filter((t) => t.trade.code === trade.code) }));
  // A section opens by itself when it holds something to do: a job to rate, or one that can still be withdrawn.
  const isOpen = (name: string, list: Ticket[]) => opened[name] ?? list.some((t) => toRate(t) || cancellable(t));
  const shown = sections.filter((s) => isOpen(s.trade.name, s.jobs));
  const folded = sections.filter((s) => !isOpen(s.trade.name, s.jobs));
  const places = new Set(jobs.map((t) => t.facility)).size;
  const live = kept(jobs).length;
  const finished = jobs.filter(done).length;
  const working = jobs.filter((t) => t.status === 'in_progress').length;
  const rateable = jobs.filter(toRate);

  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-card-border bg-card px-4 py-3.5">
        <div>
          <Pill tone={cardStatus(jobs)} />
          <p className="mt-1.5 text-ui text-text-muted">
            Raised {formatDateTime(firstRaised(jobs))} · {plural(jobs.length, 'job')} · {plural(places, 'facility', 'facilities')} · {plural(sections.length, 'section')}
          </p>
        </div>
        <span className="flex-1 max-sm:hidden" />
        <div className="flex w-full flex-col gap-1.5 sm:w-65" aria-label={`${finished} of ${live} done`}>
          <div className="flex justify-between text-ui">
            <span className="font-semibold">{finished} of {live} done</span>
            {rateable.length > 0 && <span className="text-text-muted">{rateable.length} to rate</span>}
          </div>
          <CardProgress done={finished} of={live} working={working} className="h-1.5" />
        </div>
        <Button variant="outline" onClick={onAddJobs}><Plus />Add jobs</Button>
        {rateable.length > 0 && <RateJobs jobs={rateable} primary />}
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
              {/* One job has its stars in the row, and all of them the button above. */}
              {waiting.length > 1 && waiting.length < rateable.length && <RateJobs jobs={waiting} />}
            </div>
            <div role="table" aria-label={`${trade.name} jobs`}>
              {list.map((t) => <JobRow key={t.id} job={t} others={jobs.length - 1} onOpen={() => onTicketSelect(t.id)} />)}
            </div>
          </section>
        );
      })}

      {folded.length > 0 && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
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
  const n = job.job_card_no ? job.ticket_no.slice(job.job_card_no.length) : job.ticket_no;
  let right;
  if (toRate(job)) right = <RateJobs jobs={[job]} stars="md" />;
  else if (job.rating != null) right = <span className="inline-flex items-center gap-1.5"><Stars value={job.rating} size="sm" /><span className="text-micro text-text-muted">rated</span></span>;
  else if (cancellable(job)) right = <RowMenu job={job} n={n} others={others} />;
  else right = <span className="text-text-muted">—</span>;

  const open = openable(onOpen);

  return (
    <div role="row" {...open} className={cn(ROW, 'border-t border-divider text-ui', open.className)}>
      <span role="cell" className="font-mono text-xs text-text-body">{n}</span>
      <span role="cell" className="font-medium sm:truncate">{job.service_item}</span>
      <span role="cell" className="min-w-0 wrap-break-word text-text-body max-sm:col-span-2 max-sm:col-start-2 max-sm:row-start-2 sm:truncate">{placeOf(job)}</span>
      <span role="cell" className="max-sm:col-start-3 max-sm:row-start-1 max-sm:justify-self-end"><Pill tone={job.status} /></span>
      <span role="cell" className="truncate text-text-muted max-sm:col-start-2 max-sm:row-start-3">{job.assigned_to?.full_name ?? 'Not assigned yet'}</span>
      <span role="cell" className="justify-self-end max-sm:col-start-3 max-sm:row-start-3" onClick={(e) => e.stopPropagation()}>{right}</span>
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

  const addPhotos = useAddPhotos();
  async function attach(files: File[]) {
    if (await addPhotos(job.id, files, 'before')) setOpen(false);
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
            It is not assigned yet, so you can cancel it.{others > 0 && (others === 1 ? ' The other job carries on.' : ` The other ${others} jobs carry on.`)}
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
