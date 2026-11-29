import { useState } from 'react';
import { SetupPage, type SetupChip } from '@/components/shared/data/SetupPage';
import type { FigureColumn } from '@/components/shared/data/FigureTable';
import { Initials } from '@/components/shared/data/Initials';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { SideForm } from '@/components/shared/forms/SideForm';
import { Photo } from '@/components/shared/ticket/Photo';
import { useAnswerSystemFeedback, useSystemFeedbackList } from '@/hooks/useSystemFeedback';
import { cn } from '@/lib/utils';
import { FEEDBACK_CATEGORIES, FEEDBACK_MESSAGE_MAX, FEEDBACK_STATUS } from '@/constants/systemFeedback';
import { personColour } from '@/constants/colors';
import { ROLE_SHORT } from '@/constants/roles';
import { ROLE_NAV, sectionFromPath, sectionTitle } from '@/constants/roleNav';
import { shortAgo, shortDateTime } from '@/utils/date';
import type { SystemFeedbackEntry, UserRole } from '@/types';

const CHIPS: SetupChip<SystemFeedbackEntry>[] = [
  { key: 'new', label: 'New', match: (e) => e.status === 'new' },
  { key: 'answered', label: 'Answered', match: (e) => e.status === 'answered' },
  { key: 'closed', label: 'Closed', match: (e) => e.status === 'closed' },
  { key: 'all', label: 'All' },
];

const where = (e: SystemFeedbackEntry) => [ROLE_SHORT[e.author_role as UserRole] ?? e.author_role, e.author_campus].filter(Boolean).join(' · ');
const kindOf = (e: SystemFeedbackEntry) => FEEDBACK_CATEGORIES.find((c) => c.key === e.category);

/** "from My Tickets, on a phone": the page it was sent from, named as the sender's sidebar names it. */
function sentFrom(e: SystemFeedbackEntry): string {
  const nav = ROLE_NAV[e.author_role as UserRole];
  const page = nav && e.page ? sectionTitle(nav, sectionFromPath(nav, e.page)) : e.page;
  const device = e.device === 'phone' ? 'on a phone' : e.device === 'computer' ? 'on a computer' : '';
  return [page && `from ${page}`, device].filter(Boolean).join(', ');
}

function Kind({ entry }: { entry: SystemFeedbackEntry }) {
  const kind = kindOf(entry);
  return <span className={cn('inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold', kind?.tint)}>{kind?.label ?? entry.category}</span>;
}

function Avatar({ entry }: { entry: SystemFeedbackEntry }) {
  return <Initials name={entry.author_name} className={cn('size-7.5 text-xs font-bold text-white', personColour(entry.author_name))} />;
}

const COLUMNS: FigureColumn<SystemFeedbackEntry>[] = [
  {
    header: 'From', track: 'minmax(0,1.3fr)', cell: (e) => (
      <span className="flex min-w-0 items-center gap-2.5">
        <Avatar entry={e} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold">{e.author_name}</span>
          <span className="truncate text-xs text-text-muted">{where(e)}</span>
        </span>
      </span>
    ),
  },
  { header: 'Kind', track: '110px', cell: (e) => <Kind entry={e} /> },
  { header: 'Message', track: 'minmax(0,2fr)', cell: (e) => <span className={cn('block truncate', e.status === 'new' && 'font-semibold')}>{e.message}</span> },
  { header: 'Status', track: '110px', cell: (e) => <span className="text-text-muted">{FEEDBACK_STATUS[e.status]}</span> },
  { header: 'When', track: '90px', cell: (e) => <span className="block text-right text-text-muted">{shortAgo(e.created_at)}</span> },
];

/**
 * What people say about Resolver itself (N8), sent from the sidebar: new
 * first, each read whole in the side panel and answered there, which
 * notifies the sender, or closed without a reply. A rating of a fix is on its
 * ticket instead.
 */
export default function SystemFeedbackPage() {
  const { entries, loading } = useSystemFeedbackList();
  return (
    <SetupPage
      label="System feedback"
      rows={loading ? null : entries}
      rowKey={(e) => e.id}
      chips={CHIPS}
      search={{ label: 'Search feedback', placeholder: 'Search what was said, or who', text: (e) => `${e.message} ${e.author_name} ${kindOf(e)?.label ?? ''}` }}
      columns={COLUMNS}
      empty={{ title: 'Nothing here', body: 'Anything people send from the sidebar lands here.' }}
      form={(entry, close) => entry && <FeedbackRead key={entry.id} entry={entry} onClose={close} />}
    />
  );
}

/** One message, whole: who sent it, from where, its screenshot, and the reply or closing it. */
function FeedbackRead({ entry, onClose }: { entry: SystemFeedbackEntry; onClose: () => void }) {
  const answer = useAnswerSystemFeedback();
  const [reply, setReply] = useState('');
  const open = entry.status === 'new';
  const done = { onSuccess: onClose };
  return (
    <SideForm
      title={entry.author_name}
      subtitle={where(entry)}
      lead={<Avatar entry={entry} />}
      saving={answer.isPending}
      submitLabel={open ? 'Send reply' : undefined}
      cancel={open ? { label: 'Close without reply', onClick: () => answer.mutate({ id: entry.id, answer: { status: 'closed' } }, done) } : undefined}
      onSubmit={() => { if (reply.trim()) answer.mutate({ id: entry.id, answer: { reply: reply.trim() } }, done); }}
      onClose={onClose}
    >
      <div className="flex items-center gap-2">
        <Kind entry={entry} />
        <span className="text-detail text-text-muted">Sent {shortAgo(entry.created_at)} ago {sentFrom(entry)}</span>
      </div>
      <p className="rounded-lg border border-divider bg-row-group px-3.5 py-3 text-ui leading-normal whitespace-pre-wrap break-words">{entry.message}</p>
      {entry.screenshot_url && <Photo photo={{ url: entry.screenshot_url, original_name: 'Screenshot', stage: null }} tag="Screenshot" />}
      {open ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="feedback-reply" className="text-detail font-semibold">Reply</Label>
          <Textarea id="feedback-reply" value={reply} onChange={(e) => setReply(e.target.value)} maxLength={FEEDBACK_MESSAGE_MAX} rows={4}
            placeholder={`${entry.author_name.split(' ')[0]} gets this by notification`}
            className="min-h-25 resize-none rounded-lg border-control-border px-3 py-2.5 text-ui leading-normal shadow-none md:text-ui" />
        </div>
      ) : entry.reply ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-detail font-semibold">Your reply{entry.replied_at && `, ${shortDateTime(entry.replied_at)}`}</span>
          <p className="text-ui leading-normal whitespace-pre-wrap break-words">{entry.reply}</p>
        </div>
      ) : (
        <p className="text-detail text-text-muted">Closed without a reply.</p>
      )}
    </SideForm>
  );
}
