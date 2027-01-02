import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Columns, Stack } from '@/components/layout/Columns';
import { PageBody } from '@/components/layout/PageHeader';
import { Figures } from '@/components/shared/data/Figures';
import { Panel, PanelEmpty, PanelRow } from '@/components/shared/data/Panel';
import { LoadFailed, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { JobCard } from '@/components/shared/ticket/JobCard';
import { sectionHref } from '@/constants/roleNav';
import { useCards } from '@/hooks/tickets/useCards';
import { useTickets } from '@/hooks/tickets/useTickets';
import { joined } from '@/hooks/load';
import { useNotifications, useOpenNotification } from '@/hooks/useNotifications';
import type { Ticket } from '@/types';
import { lately } from '@/utils/date';
import { plural } from '@/utils/format';

/** Job cards shown at first, and how many each Show more adds. */
const STEP = 10;
const UPDATES = 4;

/** Everything the account raised that is not fixed yet. */
const useUnfixed = () => useTickets({ mine: 1, status: 'active', page_size: 100 });

/** The requester's first page: how their reports stand, each job card, and the latest news. */
export default function UserDashboard({ onOpen, onCardOpen }: {
  onOpen: (id: number, list?: number[]) => void;
  onCardOpen: (cardNo: string) => void;
}) {
  const unfixed = useUnfixed();
  const resolved = useTickets({ mine: 1, status: 'resolved', page_size: 50 });
  const fixed = useTickets({ mine: 1, resolved_days: 30, page_size: 1 });
  const { notifications, loading: newsLoading, failed: newsFailed } = useNotifications();
  const openNews = useOpenNotification(onOpen, onCardOpen);
  const [shown, setShown] = useState(STEP);

  // A card shows while one of its tickets is unfixed or waits for stars.
  const byCard = new Map<string, Ticket[]>();
  for (const t of [...unfixed.tickets, ...resolved.tickets]) byCard.set(t.job_card_no ?? t.ticket_no, [...(byCard.get(t.job_card_no ?? t.ticket_no) ?? []), t]);
  const newest = (jobs: Ticket[]) => jobs.reduce((last, t) => (t.created_at > last ? t.created_at : last), '');
  const { loading, failed, retry } = joined(unfixed, resolved);
  const cards = loading || failed ? [] : [...byCard].sort(([, a], [, b]) => newest(b).localeCompare(newest(a)));
  const page = cards.slice(0, shown);
  // The finished tickets on those cards too, so "2 of 3 fixed" counts them all.
  const whole = useCards(page.flatMap(([no, jobs]) => (jobs[0].job_card_no ? [no] : [])), true);

  const count = (...statuses: Ticket['status'][]) => (loading || failed ? '-' : unfixed.tickets.filter((t) => statuses.includes(t.status)).length);

  return (
    <PageBody>
      <Figures figures={[
        { label: 'Waiting for a technician', value: count('open') },
        { label: 'With a technician', value: count('assigned', 'in_progress') },
        { label: 'On hold', value: count('pending') },
        { label: 'Fixed in 30 days', value: fixed.loading || fixed.failed ? '-' : fixed.totalTickets },
      ]} />
      <Columns shape="wide left">
        <Stack>
          {loading && <SkeletonRows label="Loading your job cards…" />}
          {failed && <LoadFailed title="Could not load your job cards" retry={retry} />}
          {page.map(([no, jobs], i) => <JobCard key={no} no={no} jobs={whole.get(no) ?? jobs} startsOpen={i === 0} onOpen={(t, list) => onOpen(t.id, list)} />)}
          {!loading && !failed && cards.length === 0 && (
            <section className="rounded-lg border border-card-border bg-card"><PanelEmpty>No open job cards. What you report shows here.</PanelEmpty></section>
          )}
          {cards.length > shown && <Button variant="outline" className="min-w-45 self-center" onClick={() => setShown(shown + STEP)}>Show more</Button>}
        </Stack>
        <Panel title="Latest updates" right={<Link to={sectionHref('user', 'notifications')} className="text-sm font-semibold text-link hover:underline">See all</Link>}>
          {notifications.slice(0, UPDATES).map((n) => (
            <PanelRow key={n.id} wrap title={n.title} sub={n.body} right={lately(n.created_at)}
              onClick={() => openNews(n)} />
          ))}
          {notifications.length === 0 && <PanelEmpty>{newsLoading ? 'Loading…' : newsFailed ? 'Could not load them. Check your connection.' : 'News about your tickets shows here.'}</PanelEmpty>}
        </Panel>
      </Columns>
    </PageBody>
  );
}

/** "3 problems not fixed yet". */
export function UnfixedLine() {
  const { totalTickets, loading, failed } = useUnfixed();
  return <>{loading || failed ? '\u00a0' : `${plural(totalTickets, 'problem')} not fixed yet`}</>;
}
