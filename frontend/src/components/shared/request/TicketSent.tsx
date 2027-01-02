import { Button } from '@/components/ui/button';
import { Popup } from '@/components/layout/Popup';
import { plural } from '@/utils/format';

/** What was just sent, and the job card it is on. */
export function TicketSent({ cardNo, jobs, onDone }: { cardNo: string; jobs: number; onDone: () => void }) {
  return (
    <Popup shape="small" title={jobs === 1 ? 'Ticket sent' : `${plural(jobs, 'ticket')} sent`} onClose={onDone} footer={<Button onClick={onDone}>Done</Button>}>
      <p>Your job card is <b>{cardNo}</b>.</p>
    </Popup>
  );
}
