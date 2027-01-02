import type { ReactNode } from 'react';
import { Camera } from 'lucide-react';
import { Photo } from '@/components/shared/ticket/Photo';
import { useAddPhotos } from '@/hooks/tickets/useAddPhotos';
import { useTicketAttachments } from '@/hooks/tickets/useTicketDetail';
import { isPhoto, type PhotoStage } from '@/lib/api/tickets';
import { cn } from '@/lib/utils';
import { isLive } from '@/constants/tickets';
import type { Ticket } from '@/types';
import { dueLabel, moment } from '@/utils/date';

/** What a ticket says: where, when, who and what. `people` adds the section and who has it; `stage` lets the reader add photos, taken then. */
export function TicketDetails({ ticket, people, stage }: { ticket: Ticket; people?: boolean; stage?: PhotoStage }) {
  const { attachments } = useTicketAttachments(ticket.id);
  const addPhotos = useAddPhotos();
  const due = dueLabel(ticket);
  return (
    <dl className="grid grid-cols-2 overflow-hidden rounded-md border border-divider">
      <Cell label="Building">{ticket.facility || 'None given'}</Cell>
      <Cell label="Room">{ticket.location_detail || 'None given'}</Cell>
      <Cell label="Due" bad={due.late}>{ticket.status === 'pending' ? 'Paused' : due.text.replace(/^Due /, '')}</Cell>
      <Cell label="Raised">{moment(ticket.created_at)}</Cell>
      <Cell label="Reported by">{ticket.raised_by.full_name}</Cell>
      <Cell label="Priority">{ticket.priority?.name ?? 'None'}</Cell>
      {people && <Cell label="Section">{ticket.trade.name}</Cell>}
      {people && <Cell label="Assigned to">{ticket.assigned_to?.full_name ?? 'Nobody yet'}</Cell>}
      <Cell wide label="Description">{ticket.description || 'None given'}</Cell>
      {ticket.status === 'pending' && <Cell wide label="On hold">{ticket.pending_reason_display}</Cell>}
      {ticket.handover_note && isLive(ticket) && <Cell wide label="Note from the HOS">{ticket.handover_note}</Cell>}
      {(attachments.length > 0 || stage) && (
        <Cell wide label="Photos">
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm font-normal">
            {attachments.map((a) => (isPhoto(a) ? <Photo key={a.id} photo={a} />
              : <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer" className="truncate text-link">{a.original_name}</a>))}
            {stage && (
              <label className="inline-flex h-15 w-21 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border-[1.5px] border-dashed border-control-border text-xs font-semibold text-text-muted hover:text-text focus-within:ring-2 focus-within:ring-ring">
                <Camera className="size-4" aria-hidden />Add photo
                <input type="file" accept="image/*" multiple className="sr-only" aria-label="Add photo"
                  onChange={(e) => { void addPhotos(ticket.id, [...(e.target.files ?? [])], stage); e.target.value = ''; }} />
              </label>
            )}
          </div>
        </Cell>
      )}
    </dl>
  );
}

function Cell({ label, wide, bad, children }: { label: string; wide?: boolean; bad?: boolean; children: ReactNode }) {
  return (
    <div className={cn('-mt-px -ml-px min-w-0 border-t border-l border-divider px-4.5 py-3.5 max-sm:px-3 max-sm:py-2.5', wide && 'col-span-2')}>
      <dt className="text-sm text-text-muted">{label}</dt>
      <dd className={cn('mt-0.5 text-value font-semibold wrap-anywhere whitespace-pre-wrap max-sm:text-base', bad && 'text-pill-critical')}>{children}</dd>
    </div>
  );
}
