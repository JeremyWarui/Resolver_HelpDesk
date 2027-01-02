import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { Stars } from '@/components/shared/ticket/Stars';
import { useRating } from '@/hooks/tickets/useRating';
import type { Ticket } from '@/types';

/** The stars of a resolved job. Pressing one asks for a comment, and sending it closes the job. */
export function RateJob({ job }: { job: Pick<Ticket, 'id' | 'ticket_no' | 'service_item' | 'facility' | 'location_detail'> }) {
  const [chosen, setChosen] = useState(0);
  const [comment, setComment] = useState('');
  const { rate, busy } = useRating();
  const id = useId();
  const stars = useRef<HTMLSpanElement>(null);
  const what = [job.service_item, job.location_detail || job.facility].filter(Boolean).join(', ');

  const close = () => { setChosen(0); setComment(''); };
  const send = async () => { if (await rate(job, chosen, comment.trim())) close(); };

  return (
    <Popover open={chosen > 0} onOpenChange={(open) => !open && close()}>
      <PopoverAnchor asChild><span ref={stars} onClick={(e) => e.stopPropagation()}><Stars label={what} disabled={busy} value={chosen} onRate={setChosen} /></span></PopoverAnchor>
      <PopoverContent align="end" className="flex w-75 flex-col gap-2.5 p-3.5" onCloseAutoFocus={(e) => { e.preventDefault(); stars.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus(); }} onClick={(e) => e.stopPropagation()} aria-label={`Rate ${what}`}>
        <div className="text-sm"><p className="font-semibold">How was the work on {what}?</p><p className="text-text-muted">Rating it closes it.</p></div>
        <Stars value={chosen} disabled={busy} onRate={setChosen} />
        <div>
          <Label htmlFor={id}>Comment (optional)</Label>
          <Textarea id={id} rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="What went well, or what could be better" />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={close}>Cancel</Button>
          <Button size="sm" disabled={busy} onClick={send}>Rate and close</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
