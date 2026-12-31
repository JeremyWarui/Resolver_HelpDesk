import { useId, useState } from 'react';
import { plural } from '@/utils/format';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { AREA } from '@/components/shared/forms/field';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ReopenDialog } from '@/components/shared/ticket/ReopenDialog';
import { Stars } from '@/components/shared/ticket/Stars';
import { rateLabel } from '@/constants/tickets';
import { useRating } from '@/hooks/tickets/useRating';
import { cn } from '@/lib/utils';
import type { Ticket } from '@/types';

/**
 * Rates one or more resolved jobs with stars and an optional comment, which closes them.
 * One job that is not fixed can be reopened instead. It opens from the stars (`stars`), or from a button.
 */
export function RateJobs({ jobs, stars, primary = false }: {
  jobs: Pick<Ticket, 'id' | 'ticket_no' | 'service_item' | 'facility' | 'location_detail'>[];
  /** The trigger is the stars, at this size. */
  stars?: 'md' | 'lg';
  primary?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [chosen, setChosen] = useState(0);
  const [comment, setComment] = useState('');
  const { rate, busy } = useRating();
  const commentId = useId();
  const what = jobs.length === 1 ? [jobs[0].service_item, jobs[0].location_detail || jobs[0].facility].filter(Boolean).join(', ') : plural(jobs.length, 'job');

  const show = (next: boolean, from = 0) => {
    setOpen(next);
    if (next) { setChosen(from); setComment(''); }
  };
  async function send() {
    const done = await rate(jobs, chosen, comment.trim());
    if (done === jobs.length) setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={(next) => show(next)}>
      {stars ? (
        <PopoverAnchor asChild>
          <span><Stars size={stars} label={what} disabled={busy} onRate={(n) => show(true, n)} /></span>
        </PopoverAnchor>
      ) : (
        <PopoverTrigger asChild>
          <Button variant={primary ? 'default' : 'outline'} className={cn(!primary && 'h-7.5')}>{rateLabel(jobs.length)}</Button>
        </PopoverTrigger>
      )}
      <PopoverContent align="end" className="flex w-75 flex-col gap-2.5 p-3.5" onClick={(e) => e.stopPropagation()}
        aria-label={`Rate ${what}`}>
        <div className="flex flex-col gap-0.5">
          <span className="text-ui font-semibold">How was the work on {what}?</span>
          <span className="text-detail text-text-muted">Rating {jobs.length === 1 ? 'it closes it' : 'them closes them'}.</span>
        </div>
        <Stars size="lg" value={chosen} disabled={busy} onRate={setChosen} />
        <div className="flex flex-col gap-1">
          <Label htmlFor={commentId} className="text-xs text-text-muted">Comment (optional)</Label>
          <Textarea id={commentId} rows={3} value={comment} onChange={(e) => setComment(e.target.value)}
            placeholder="What went well, or what could be better" className={AREA} />
        </div>
        {jobs.length === 1 && (
          <button type="button" className="self-start text-detail font-semibold text-link hover:underline"
            onClick={() => { setOpen(false); setReopening(true); }}>
            Not fixed? Reopen it
          </button>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" className="h-8" onClick={() => setOpen(false)}>Cancel</Button>
          <Button className="h-8" disabled={busy || chosen === 0} onClick={send}>{busy ? 'Sending…' : 'Rate and close'}</Button>
        </div>
      </PopoverContent>
      {reopening && <ReopenDialog job={jobs[0]} said={comment} onClose={() => setReopening(false)} />}
    </Popover>
  );
}
