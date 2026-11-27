import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FilterPills } from '@/components/shared/data/FilterPills';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { useNotificationHistory, useNotifications } from '@/hooks/useNotifications';
import { useRole } from '@/lib/auth/permissions';
import { cn } from '@/lib/utils';
import { TONE } from '@/constants/colors';
import { ROLE_BASE } from '@/constants/roles';
import { NOTIFICATION_FILTERS, notificationLook } from '@/constants/notifications';
import { dayHeading, said } from '@/utils/date';
import type { AppNotification } from '@/types';

/** About one screenful of cards per page, so Load more sits near the fold:
 *  a card is roughly 80px under a 240px header. Measured once when the page opens. */
function screenfulPageSize(): number {
  return Math.min(20, Math.max(6, Math.floor((window.innerHeight - 240) / 80)));
}

/**
 * Every message the account has had, newest first and grouped by day, one card
 * each (S7). A message about several jobs on one card lists them, and one
 * waiting for a rating offers it. The chips filter on the server.
 */
export default function NotificationsPage({ onTicketSelect }: {
  /** Opens a job in the side panel. A role that opens no ticket leaves it out. */
  onTicketSelect?: (id: number) => void;
}) {
  const [filter, setFilter] = useState('all');
  const [pageSize] = useState(screenfulPageSize);
  const { unreadCount, markRead, markAllRead, markingAll } = useNotifications();
  const chosen = NOTIFICATION_FILTERS.find((f) => f.key === filter)!;
  const { notifications, loading, hasMore, loadingMore, loadMore } = useNotificationHistory({ unread: chosen.unread, eventTypes: chosen.eventTypes, limit: pageSize });

  const byDay = useMemo(() => {
    const days: { day: string; items: AppNotification[] }[] = [];
    for (const n of notifications) {
      const day = dayHeading(n.created_at);
      if (days[days.length - 1]?.day !== day) days.push({ day, items: [] });
      days[days.length - 1].items.push(n);
    }
    return days;
  }, [notifications]);

  return (
    <div className="flex max-w-205 flex-col gap-2.5 px-5 py-4">
      <div className="flex items-center gap-2">
        <FilterPills
          pills={NOTIFICATION_FILTERS.map((f) => ({ key: f.key, label: f.label, count: f.unread && unreadCount ? unreadCount : undefined }))}
          active={filter}
          onChange={setFilter}
        />
        <span className="flex-1" />
        <Button variant="ghost" className="text-link" disabled={unreadCount === 0 || markingAll} onClick={markAllRead}>Mark all read</Button>
      </div>

      {loading ? (
        <SkeletonRows label="Loading notifications…" />
      ) : notifications.length === 0 ? (
        <EmptyState
          kind="empty"
          icon={Bell}
          title={filter === 'unread' ? 'Nothing unread' : 'No notifications here'}
          body={filter === 'all' ? 'Updates on your jobs show up here.' : 'Try another filter.'}
        />
      ) : (
        byDay.map(({ day, items }) => (
          <section key={day} aria-label={day} className="flex flex-col gap-2.5 pt-1">
            <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-text-quiet">{day}</h2>
            <ul className="flex flex-col gap-2.5">
              {items.map((n) => <Message key={n.id} n={n} onRead={markRead} onTicketSelect={onTicketSelect} />)}
            </ul>
          </section>
        ))
      )}

      {hasMore && (
        <Button variant="ghost" className="self-center" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load more'}
        </Button>
      )}
    </div>
  );
}

/** One message: what happened, the jobs it covers, what the sender wrote, and the rating it waits for. Opening it reads it. */
function Message({ n, onRead, onTicketSelect }: {
  n: AppNotification;
  onRead: (id: number) => void;
  onTicketSelect?: (id: number) => void;
}) {
  const role = useRole() ?? 'user';
  const navigate = useNavigate();
  const { icon: Icon, tone } = notificationLook(n);
  const unread = !n.read;
  const opens = !!onTicketSelect && n.ticket_id != null;
  const read = () => { if (unread) onRead(n.id); };
  const openJob = () => { read(); if (opens) onTicketSelect!(n.ticket_id!); };
  const openCard = () => { read(); navigate(`${ROLE_BASE[role]}/cards/${n.card_no}`); };

  return (
    <li
      onClick={openJob}
      className={cn('flex gap-4 rounded-lg border border-card-border bg-card px-5 py-4.5', (opens || unread) && 'cursor-pointer hover:bg-row-group')}
    >
      <span className={cn('inline-flex size-10 shrink-0 items-center justify-center rounded-xl', TONE[tone].tile)} aria-hidden>
        <Icon className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-baseline gap-2.5">
          <button type="button" onClick={(e) => { e.stopPropagation(); openJob(); }}
            className={cn('flex-1 text-left text-sm leading-natural', unread ? 'font-semibold' : 'font-medium')}>
            {n.title}
          </button>
          <span className="text-xs text-text-muted">{said(n.created_at)}</span>
          {unread && <span className="size-2 rounded-full bg-tone-blue" role="img" aria-label="Unread" />}
        </div>
        <p className="text-ui leading-normal text-text-label">{n.body}</p>
        {n.note && <p className="text-ui leading-normal whitespace-pre-wrap text-text-body line-clamp-4">“{n.note}”</p>}
        {!!n.jobs?.length && (
          <ul className="mt-2 flex flex-col gap-2 rounded-[10px] bg-row-group px-3.5 py-2.5 text-xs text-text-body" aria-label="Jobs">
            {n.jobs.map((j) => (
              <li key={j.no}>
                <span className="font-mono">{j.no}</span> {j.item}, {j.where}{j.note && ` · “${j.note}”`}
              </li>
            ))}
          </ul>
        )}
        {!!n.to_rate && (
          <div className="mt-2 flex gap-2" onClick={(e) => e.stopPropagation()}>
            {n.card_no ? (
              <>
                <Button size="sm" className="h-7.5" onClick={openCard}>Rate {n.to_rate} job{n.to_rate === 1 ? '' : 's'}</Button>
                <Button size="sm" variant="outline" className="h-7.5" onClick={openCard}>Open job card</Button>
              </>
            ) : opens && (
              <Button size="sm" variant="outline" className="h-7.5" onClick={openJob}>Rate</Button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
