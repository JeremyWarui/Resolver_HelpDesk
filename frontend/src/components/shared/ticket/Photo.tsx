import { cn } from '@/lib/utils';
import type { PhotoStage, TicketAttachmentRow } from '@/lib/api/tickets';

const STAGE: Record<PhotoStage, string> = { before: 'Before', after: 'After' };

/** One photo on a job, opening full size, tagged Before or After where it was taken then. */
export function Photo({ photo, className }: { photo: Pick<TicketAttachmentRow, 'url' | 'original_name' | 'stage'>; className?: string }) {
  return (
    <a href={photo.url} target="_blank" rel="noopener noreferrer" title={photo.original_name}
      className={cn('relative inline-flex h-15 w-21 shrink-0 items-end overflow-hidden rounded-lg bg-subtle p-1.25', className)}>
      <img src={photo.url} alt={photo.original_name} loading="lazy" className="absolute inset-0 size-full object-cover" />
      {photo.stage && (
        <span className="relative rounded-sm bg-photo-tag px-1.5 py-px text-tag font-bold text-white">{STAGE[photo.stage]}</span>
      )}
    </a>
  );
}
