import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { plural } from '@/utils/format';

/** What was just sent, and the job card it is on. */
export function TicketSent({ cardNo, jobs, onDone }: { cardNo: string; jobs: number; onDone: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onDone()}>
      <DialogContent showCloseButton={false} className="sm:max-w-100">
        <DialogHeader>
          <DialogTitle>{jobs === 1 ? 'Ticket sent' : `${plural(jobs, 'ticket')} sent`}</DialogTitle>
          <DialogDescription>Your job card is <b className="text-text">{cardNo}</b>.</DialogDescription>
        </DialogHeader>
        <DialogFooter><Button onClick={onDone}>Done</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
