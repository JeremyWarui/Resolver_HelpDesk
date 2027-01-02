import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { PageBody, PageTabs } from '@/components/layout/PageHeader';
import { Panel } from '@/components/shared/data/Panel';
import { TabBar } from '@/components/shared/data/TabBar';
import { Idle, LoadFailed, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { TONE } from '@/constants/colors';
import { NOTIFICATION_FILTERS, notificationLook } from '@/constants/notifications';
import { useNotificationHistory, useNotifications, useOpenNotification } from '@/hooks/useNotifications';
import { useTickets } from '@/hooks/tickets/useTickets';
import { cn } from '@/lib/utils';
import type { AppNotification } from '@/types';
import { dayOf, lately } from '@/utils/date';

const STEP = 10;
const PANEL_ID = 'notifications-panel';

/** Every message the account has had, newest first, ten at a time. */
export default function NotificationsPage({ onOpen, onCardOpen }: { onOpen: (id: number) => void; onCardOpen: (cardNo: string) => void }) {
  const [key, setKey] = useState('all');
  const { unreadCount, markAllRead, markingAll } = useNotifications();
  const toRate = useTickets({ mine: 1, status: 'resolved', page_size: 1 }).totalTickets;
  const chosen = NOTIFICATION_FILTERS.find((f) => f.key === key)!;
  const { notifications, loading, failed, retry, hasMore, loadingMore, loadMore } = useNotificationHistory({ unread: chosen.unread, eventTypes: chosen.eventTypes, limit: STEP });

  const days = new Map<string, AppNotification[]>();
  for (const n of notifications) {
    const day = dayOf(n.created_at);
    const heading = day === 'Today' || day === 'Yesterday' ? day : 'Earlier';
    days.set(heading, [...(days.get(heading) ?? []), n]);
  }
  const open = useOpenNotification(onOpen, onCardOpen);

  return (
    <>
      <PageTabs beside={unreadCount > 0 && <Button variant="ghost" className="px-1 text-link" disabled={markingAll} onClick={markAllRead}>Mark all read</Button>}>
        <TabBar label="Show" panelId={PANEL_ID} active={key} onSelect={setKey}
          tabs={NOTIFICATION_FILTERS.filter((f) => f.key !== 'rate' || toRate > 0 || key === 'rate').map((f) => ({ key: f.key, label: f.label, count: f.unread ? unreadCount : f.key === 'rate' ? toRate : undefined }))} />
      </PageTabs>
      <div id={PANEL_ID} role="tabpanel" aria-labelledby={`${PANEL_ID}-tab-${key}`}>
        <PageBody className="max-w-225">
          {loading ? <SkeletonRows label="Loading notifications…" />
            : failed ? <LoadFailed title="Could not load notifications" retry={retry} />
              : notifications.length === 0 ? <Idle title="Nothing here" body="New messages show here." />
                : [...days].map(([day, items]) => (
                  <Panel key={day} title={day}>{items.map((n) => <Message key={n.id} n={n} onOpen={() => open(n)} />)}</Panel>
                ))}
          {hasMore && <Button variant="outline" className="min-w-45 self-center" onClick={loadMore} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Show more'}</Button>}
        </PageBody>
      </div>
    </>
  );
}

/** "7 unread", or that there are none. */
export function NotificationsLine() {
  const { unreadCount, loading } = useNotifications();
  return <>{loading ? '\u00a0' : unreadCount ? `${unreadCount} unread` : 'You have read everything'}</>;
}

/** One message: what happened, the jobs it covers, and what the sender wrote. Opening it reads it. */
function Message({ n, onOpen }: { n: AppNotification; onOpen: () => void }) {
  const { icon: Icon, tone } = notificationLook(n);
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 border-t border-divider px-4 py-3.25 text-left hover:bg-row-group focus-visible:outline-2 focus-visible:-outline-offset-3 focus-visible:outline-ring">
      <span className={cn('inline-flex size-9 shrink-0 items-center justify-center rounded-lg', TONE[tone].tile)} aria-hidden><Icon className="size-4.5" /></span>
      <span className="min-w-0 flex-1">
        <b className={cn('block text-lead leading-snug wrap-anywhere', n.read ? 'font-semibold' : 'font-bold')}>{n.title}</b>
        <span className="block text-sm text-text-muted">{n.body}</span>
        {n.note && <Quote>{n.note}</Quote>}
        {n.jobs?.map((j) => <span key={j.no} className="mt-1 block text-sm text-text-body">{j.item}, {j.where}{j.note && <Quote>{j.note}</Quote>}</span>)}
      </span>
      <time dateTime={n.created_at} className="shrink-0 text-ui text-text-muted">{lately(n.created_at)}</time>
      {!n.read && <span className="mt-1.25 size-2.25 shrink-0 rounded-full bg-tone-blue" role="img" aria-label="Unread" />}
    </button>
  );
}

const Quote = ({ children }: { children: string }) => <span className="mt-1.5 block rounded-md bg-quote px-2.5 py-1.75 text-sm wrap-anywhere whitespace-pre-wrap text-text">{children}</span>;
