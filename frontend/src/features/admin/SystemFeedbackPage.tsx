import { MessagesSquare } from 'lucide-react';
import { SetupPage, type SetupChip } from '@/components/shared/data/SetupPage';
import type { FigureColumn } from '@/components/shared/data/FigureTable';
import { SideForm } from '@/components/shared/forms/SideForm';
import { useMarkSystemFeedbackReviewed, useSystemFeedbackList } from '@/hooks/useSystemFeedback';
import { cn } from '@/lib/utils';
import { FEEDBACK_CATEGORIES } from '@/constants/systemFeedback';
import { ROLE_SHORT } from '@/constants/roles';
import { timeAgo } from '@/utils/date';
import type { SystemFeedbackEntry, UserRole } from '@/types';

const CHIPS: SetupChip<SystemFeedbackEntry>[] = [
  { key: 'new', label: 'New', match: (e) => !e.reviewed },
  { key: 'reviewed', label: 'Reviewed', match: (e) => e.reviewed },
  { key: 'all', label: 'All' },
];

const who = (e: SystemFeedbackEntry) => [e.author_name, ROLE_SHORT[e.author_role as UserRole] ?? e.author_role, e.author_campus].filter(Boolean).join(' · ');

function Category({ entry }: { entry: SystemFeedbackEntry }) {
  const category = FEEDBACK_CATEGORIES.find((c) => c.key === entry.category);
  const Icon = category?.icon ?? MessagesSquare;
  return (
    <span className={cn('inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium', category?.tint)}>
      <Icon className="size-3" aria-hidden />{category?.label ?? entry.category}
    </span>
  );
}

const COLUMNS: FigureColumn<SystemFeedbackEntry>[] = [
  { header: 'About', track: '140px', cell: (e) => <Category entry={e} /> },
  { header: 'Message', track: 'minmax(0,2fr)', cell: (e) => <span className={cn('block truncate', e.reviewed && 'text-text-muted')}>{e.message}</span> },
  { header: 'From', track: 'minmax(0,1.2fr)', cell: (e) => <span className="block truncate text-text-body">{who(e)}</span> },
  { header: 'When', track: '90px', cell: (e) => <span className="text-text-muted">{timeAgo(e.created_at)}</span> },
  { header: 'Status', track: '90px', cell: (e) => (e.reviewed ? <span className="text-text-muted">Reviewed</span> : <span className="font-semibold text-action">New</span>) },
];

/**
 * What people say about Resolver itself, sent from the sidebar (A3's
 * pattern): new first, each read whole in the side panel and marked reviewed
 * there. A rating of a fix is on its ticket instead.
 */
export default function SystemFeedbackPage() {
  const { entries, loading } = useSystemFeedbackList(undefined);
  return (
    <SetupPage
      label="System feedback"
      rows={loading ? null : entries}
      rowKey={(e) => e.id}
      chips={CHIPS}
      search={{ label: 'Search feedback', placeholder: 'Search what was said, or who', text: (e) => `${e.message} ${who(e)}` }}
      columns={COLUMNS}
      empty={{ title: 'Nothing here', body: 'Anything people send from the sidebar lands here.' }}
      form={(entry, close) => entry && <FeedbackRead entry={entry} onClose={close} />}
    />
  );
}

/** One message, whole: who sent it, from which page, and the switch between new and reviewed. */
function FeedbackRead({ entry, onClose }: { entry: SystemFeedbackEntry; onClose: () => void }) {
  const mark = useMarkSystemFeedbackReviewed();
  return (
    <SideForm
      title={entry.author_name}
      subtitle={`${who(entry)} · ${timeAgo(entry.created_at)}`}
      saving={mark.isPending}
      submitLabel={entry.reviewed ? 'Mark as new' : 'Mark reviewed'}
      onSubmit={() => mark.mutate({ id: entry.id, reviewed: !entry.reviewed }, { onSuccess: onClose })}
      onClose={onClose}
    >
      <Category entry={entry} />
      <p className="text-ui leading-normal whitespace-pre-wrap break-words">{entry.message}</p>
      {entry.page && <p className="text-xs text-text-muted">Sent from <span className="font-mono break-all">{entry.page}</span></p>}
    </SideForm>
  );
}
