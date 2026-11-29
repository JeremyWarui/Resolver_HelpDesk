import { useId, useState } from 'react';
import { plural } from '@/utils/format';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Stars } from '@/components/shared/ticket/Stars';
import { useRating } from '@/hooks/tickets/useRating';
import { cn } from '@/lib/utils';
import type { Ticket } from '@/types';

/**
 * Rates resolved jobs: stars and an optional comment, sent together, which
 * closes them. Opens from a press on the stars (`stars`, that many chosen) or
 * from a button (`label`). Several jobs get the same stars and comment.
 */
export function RateJobs({ jobs, stars, label, primary = false, className }: {
  jobs: Pick<Ticket, 'id' | 'ticket_no'>[];
  /** The trigger is the stars, at this size. */
  stars?: 'md' | 'lg';
  /** The trigger is a button with this label. */
  label?: string;
  primary?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState(0);
  const [comment, setComment] = useState('');
  const { rate, busy } = useRating();
  const commentId = useId();
  const what = jobs.length === 1 ? jobs[0].ticket_no : `${jobs.length} jobs`;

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
          <span className={className}><Stars size={stars} label={what} disabled={busy} onRate={(n) => show(true, n)} /></span>
        </PopoverAnchor>
      ) : (
        <PopoverTrigger asChild>
          <Button variant={primary ? 'default' : 'outline'} className={cn(!primary && 'h-7.5', className)}>{label}</Button>
        </PopoverTrigger>
      )}
      <PopoverContent align="end" className="flex w-75 flex-col gap-2.5 p-3.5" onClick={(e) => e.stopPropagation()}
        aria-label={`Rate ${what}`}>
        <div className="flex flex-col gap-0.5">
          <span className="text-ui font-semibold">How was the work on {jobs.length === 1 ? jobs[0].ticket_no : plural(jobs.length, 'job')}?</span>
          <span className="text-detail text-text-muted">Rating {jobs.length === 1 ? 'it closes it' : 'them closes them'}.</span>
        </div>
        <Stars size="lg" value={chosen} disabled={busy} onRate={setChosen} />
        <div className="flex flex-col gap-1">
          <Label htmlFor={commentId} className="text-xs text-text-muted">Comment (optional)</Label>
          <Textarea id={commentId} rows={3} value={comment} onChange={(e) => setComment(e.target.value)}
            placeholder="What went well, or what could be better" className="resize-none text-ui leading-normal" />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" className="h-8" onClick={() => setOpen(false)}>Cancel</Button>
          <Button className="h-8" disabled={busy || chosen === 0} onClick={send}>{busy ? 'Sending…' : 'Rate and close'}</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
