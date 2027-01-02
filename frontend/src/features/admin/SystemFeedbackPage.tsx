import { Register } from '@/components/shared/data/Register';
import { NONE, type RowColumn } from '@/components/shared/data/RowTable';
import { Pill } from '@/components/shared/ticket/Pill';
import { FeedbackPanel } from '@/features/admin/FeedbackPanel';
import { ROLE_SHORT } from '@/constants/roles';
import { FEEDBACK_KINDS, FEEDBACK_STATUS, kindOf } from '@/constants/systemFeedback';
import { useSystemFeedbackList } from '@/hooks/useSystemFeedback';
import type { SystemFeedbackEntry as Entry, UserRole } from '@/types';
import { lately } from '@/utils/date';

const TABS = [
  { key: 'all', label: 'All', keep: () => true },
  ...(['new', 'answered', 'closed'] as const).map((key) => ({ key, label: FEEDBACK_STATUS[key], keep: (e: Entry) => e.status === key })),
];
const TONE = { new: 'open', answered: 'resolved', closed: 'closed' } as const;

const COLUMNS: RowColumn<Entry>[] = [
  { header: 'From', width: 150, sort: (e) => e.author_name, phone: 'top left', cell: (e) => e.author_name },
  { header: 'Role', width: 104, cell: (e) => ROLE_SHORT[e.author_role as UserRole] ?? NONE },
  { header: 'Campus', width: 100, cell: (e) => e.author_campus || NONE },
  { header: 'Kind', width: 96, sort: kindOf, cell: kindOf },
  { header: 'Message', width: 300, phone: 'last line', cell: (e) => <span className="line-clamp-2">{e.message}</span> },
  { header: 'Sent', width: 110, sort: (e) => Date.parse(e.created_at), phone: 'low left', cell: (e) => lately(e.created_at) },
  { header: 'Status', width: 120, phone: 'top right', cell: (e) => <Pill tone={TONE[e.status]}>{FEEDBACK_STATUS[e.status]}</Pill> },
];

/** What people say about Resolver itself. The admin replies, which notifies the sender, or closes it. */
export default function SystemFeedbackPage() {
  const { entries, ...load } = useSystemFeedbackList();
  return (
    <Register noun="message" rows={entries} load={load} rowKey={(e) => e.id} tabs={TABS} columns={COLUMNS} text={(e) => `${e.author_name} ${e.message}`}
      filters={[{ key: 'kind', label: 'Kind', options: FEEDBACK_KINDS, keep: (e, id) => e.category === id }]}
      panel={(entry, close) => entry && <FeedbackPanel entry={entry} onClose={close} />} />
  );
}
