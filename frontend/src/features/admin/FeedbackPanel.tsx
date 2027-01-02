import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Popup, PopupActions, PopupSection } from '@/components/layout/Popup';
import { TextBox } from '@/components/shared/forms/Field';
import { Photo } from '@/components/shared/ticket/Photo';
import { ROLE_NAV, sectionFromPath, sectionTitle } from '@/constants/roleNav';
import { ROLE_SHORT } from '@/constants/roles';
import { FEEDBACK_MESSAGE_MAX, kindOf } from '@/constants/systemFeedback';
import { useSave } from '@/hooks/useSave';
import { useAnswerSystemFeedback } from '@/hooks/useSystemFeedback';
import type { SystemFeedbackEntry, UserRole } from '@/types';
import { moment } from '@/utils/date';
import { firstName } from '@/utils/identity';

/** "My Tickets, on a phone": the page it was sent from, named as the sender's sidebar names it. */
function sentFrom(e: SystemFeedbackEntry): string {
  const nav = ROLE_NAV[e.author_role as UserRole];
  const page = nav && e.page ? sectionTitle(nav, sectionFromPath(nav, e.page)) : e.page;
  return [page, e.device === 'phone' && 'on a phone'].filter(Boolean).join(', ');
}

/** One message about Resolver: what was said, and the reply to it, or closing it without one. */
export function FeedbackPanel({ entry, onClose }: { entry: SystemFeedbackEntry; onClose: () => void }) {
  const answer = useAnswerSystemFeedback();
  const { save, busy } = useSave();
  const [reply, setReply] = useState('');
  const from = sentFrom(entry);
  const send = async (words: string) => {
    const sent = await save(() => answer.mutateAsync({ id: entry.id, answer: words ? { reply: words } : { status: 'closed' } }), { done: words ? 'Reply sent.' : 'Closed.', failed: 'It was not saved.' });
    if (sent) onClose();
  };
  const open = entry.status === 'new';
  return (
    <Popup title={entry.author_name} sub={[ROLE_SHORT[entry.author_role as UserRole], entry.author_campus].filter(Boolean).join(', ')} onClose={onClose}
      onSubmit={open ? () => { if (reply.trim()) void send(reply.trim()); } : undefined}
      footer={open ? (
        <PopupActions onCancel={onClose} submit="Send reply" busy={busy} disabled={!reply.trim()} left={<Button type="button" variant="outline" disabled={busy} onClick={() => send('')}>Close without a reply</Button>} />
      ) : <Button variant="outline" onClick={onClose}>Close</Button>}>
      <div className="rounded-md bg-quote px-3.5 py-3">
        <p className="wrap-anywhere whitespace-pre-wrap">{entry.message}</p>
        <p className="mt-1.5 text-ui text-text-muted">{kindOf(entry)}, {moment(entry.created_at)}{from && `. From ${from}`}</p>
      </div>
      {entry.screenshot_url && <Photo photo={{ url: entry.screenshot_url, original_name: 'Screenshot', stage: null }} tag="Screenshot" />}
      {open ? <TextBox label="Reply" rows={4} maxLength={FEEDBACK_MESSAGE_MAX} value={reply} placeholder={`${firstName(entry.author_name)} gets this as a notification`} onChange={setReply} />
        : entry.reply ? <PopupSection title="Your reply"><p className="wrap-anywhere whitespace-pre-wrap">{entry.reply}</p></PopupSection>
          : <p className="text-text-muted">Closed without a reply.</p>}
    </Popup>
  );
}
