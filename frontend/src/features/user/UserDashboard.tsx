import { useState } from 'react';
import { ChevronRight, Plus, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/shared/data/Panel';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { Pill } from '@/components/shared/ticket/Pill';
import { RateJobs } from '@/components/shared/ticket/RateJobs';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import type { RequestStart } from '@/components/shared/request/NewRequestSheet';
import { cardStatus, firstRaised, kept, placeOf, toRate, tradesOn } from '@/components/shared/data/groups';
import { CardProgress } from '@/components/shared/data/CardProgress';
import { isDone } from '@/constants/tickets';
import { useCatalog } from '@/hooks/useCatalogue';
import { useCards } from '@/hooks/tickets/useCardTotals';
import { useNotifications } from '@/hooks/useNotifications';
import { useTickets } from '@/hooks/tickets/useTickets';
import { TONE } from '@/constants/colors';
import { notificationLook } from '@/constants/notifications';
import { clockTime, formatDate } from '@/utils/date';
import type { Ticket } from '@/types';

/** Requests shown at first, and how many each Show more adds. */
const STEP = 5;
/** Updates shown; the rest are on the Notifications page. */
const UPDATES = 3;

/** One line of Your requests: a job card, or a ticket raised alone, with every job it holds. */
interface Request { no: string; jobs: Ticket[] }

/** The requester's first page: report a fault, follow each request, and rate what was fixed. */
export default function UserDashboard({ onNavigate, onTicketSelect, onCardOpen }: {
  onNavigate: (section: string, start?: RequestStart) => void;
  onTicketSelect: (id: number) => void;
  onCardOpen: (cardNo: string) => void;
}) {
  const live = useTickets({ mine: 1, status: 'active', page_size: 100 });
  const resolved = useTickets({ mine: 1, status: 'resolved', page_size: 50 });
  const rows = [...live.tickets, ...resolved.tickets];
  const cardNos = [...new Set(rows.map((t) => t.job_card_no).filter((n): n is string => !!n))];
  const cards = useCards(cardNos, true);
  const requests: Request[] = [
    ...cardNos.map((no) => ({ no, jobs: cards.get(no) ?? rows.filter((t) => t.job_card_no === no) })),
    ...rows.filter((t) => !t.job_card_no).map((t) => ({ no: t.ticket_no, jobs: [t] })),
  ];
  const [shown, setShown] = useState(STEP);
  const loading = live.loading || resolved.loading;
  const failed = live.failed || resolved.failed;

  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <TradeTiles onPick={(tradeCode) => onNavigate('submitTicket', { tradeCode })} />

      <div className="grid grid-cols-1 items-start gap-3.5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Panel title="Your requests" right={(
          <button type="button" onClick={() => onNavigate('userTickets')}
            className="hidden items-center gap-1 text-ui font-semibold text-link sm:inline-flex">
            My Tickets<ChevronRight className="size-3.5" aria-hidden />
          </button>
        )}>
          {loading ? <SkeletonRows label="Loading your requests…" className="px-4.5 pb-4" />
            : failed ? <EmptyState kind="error" title="Could not load your requests" body="Check your connection." action={<Button onClick={() => { live.retry(); resolved.retry(); }}>Try again</Button>} />
            : requests.length === 0 ? <EmptyState kind="empty" title="No requests in flight" body="Anything you report is followed here until it is fixed." />
            : requests.slice(0, shown).map((r) => (
              <RequestRow key={r.no} request={r} onOpen={() => (r.jobs[0]?.job_card_no ? onCardOpen(r.no) : onTicketSelect(r.jobs[0].id))} />
            ))}
          {requests.length > shown && (
            <div className="border-t border-divider px-4.5 py-2.5">
              <Button variant="outline" className="w-full" onClick={() => setShown((n) => n + STEP)}>
                Show {Math.min(STEP, requests.length - shown)} more · {requests.length - shown} left
              </Button>
            </div>
          )}
        </Panel>

        <div className="flex flex-col gap-3.5">
          {!resolved.failed && <RateYourFixes jobs={resolved.tickets.filter(toRate)} total={resolved.totalTickets} loading={resolved.loading} />}
          <LatestUpdates onSeeAll={() => onNavigate('notifications')} />
        </div>
      </div>
    </div>
  );
}

/** A tile per kind of work, each opening the request sheet with it picked. */
function TradeTiles({ onPick }: { onPick: (tradeCode: string) => void }) {
  const { data: trades = [], isLoading } = useCatalog();
  return (
    <section aria-labelledby="report-heading" className="flex flex-col gap-2.5">
      <h2 id="report-heading" className="text-ui font-bold text-text-label">Report a fault: pick the kind of work</h2>
      {isLoading ? <SkeletonRows label="Loading the kinds of work…" /> : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
          {trades.map((t) => (
            <button key={t.id} type="button" onClick={() => onPick(t.code)}
              className="flex items-center gap-3 rounded-lg border border-card-border bg-card px-4 py-3.5 text-left hover:bg-row-group">
              <TradeBadge code={t.code} size="lg" />
              <span className="flex-1 truncate text-sm font-semibold">{t.name}</span>
              <Plus className="size-3.75 text-text-quiet max-sm:hidden" aria-hidden />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/** A request: what is broken and where, its state, number and age, how far it has got, and each kind of work on it. */
function RequestRow({ request, onOpen }: { request: Request; onOpen: () => void }) {
  const { no, jobs } = request;
  const counted = kept(jobs);
  const done = counted.filter(isDone).length;
  const issues = [...new Set(jobs.map((t) => t.service_item))].join(', ');
  const places = jobs.length === 1 ? placeOf(jobs[0]) : [...new Set(jobs.map((t) => t.facility).filter(Boolean))].join(', ');
  const rateable = jobs.filter(toRate);

  return (
    <div role="group" aria-label={`${issues}, ${no}`} onClick={onOpen}
      className="flex cursor-pointer flex-col gap-2.5 border-t border-divider px-4.5 py-4 hover:bg-row-group">
      <div className="flex items-center gap-2.5">
        {/* What the keyboard and a screen reader open; its click is the row's. */}
        <button type="button" className="min-w-0 flex-1 truncate rounded-sm text-left text-sm font-semibold outline-ring focus-visible:outline-2" title={issues}>{issues}</button>
        <Pill tone={jobs.length === 1 ? jobs[0].status : cardStatus(jobs)} />
        <ChevronRight className="size-4 text-text-quiet" aria-hidden />
      </div>
      <span className="truncate text-ui text-text-body">{places}</span>
      <div className="flex min-h-7.5 flex-wrap items-center gap-x-2.5 gap-y-1.5 whitespace-nowrap">
        <span className="font-mono text-xs text-text-body">{no}</span>
        <span className="text-detail text-text-muted">Raised {formatDate(firstRaised(jobs))}</span>
        {rateable.length > 0 && <span className="ml-auto" onClick={(e) => e.stopPropagation()}><RateJobs jobs={rateable} /></span>}
      </div>
      <div className="flex items-center gap-3">
        <CardProgress done={done} of={counted.length} className="h-1.5 flex-1" />
        <span className="text-detail font-semibold tabular-nums">{done} of {counted.length} done</span>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        {tradesOn(jobs).map((trade) => {
          const mine = kept(jobs.filter((t) => t.trade.code === trade.code));
          return (
            <span key={trade.code} className="inline-flex items-center gap-1.5 text-xs">
              <TradeBadge code={trade.code} name={trade.name} />
              <span className="tabular-nums text-text-muted">{mine.filter(isDone).length}/{mine.length}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** Resolved jobs waiting for stars; a press opens the rating, with room for a comment. */
function RateYourFixes({ jobs, total, loading }: { jobs: Ticket[]; total: number; loading: boolean }) {
  return (
    <Panel title="Rate your fixes" lead={<Star className="size-4.25 text-tone-gold" aria-hidden />}
      right={total > 0 && <Pill tone="in_progress" shape="count" className="tabular-nums">{total}</Pill>}>
      {loading ? <SkeletonRows label="Loading fixes to rate…" className="px-4 pb-4" />
        : jobs.length === 0 ? <p className="border-t border-divider px-4 py-3.5 text-detail text-text-muted">Nothing to rate. Resolved jobs wait here for your stars.</p>
        : jobs.map((t) => (
          <div key={t.id} className="flex flex-col gap-1.5 border-t border-divider px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="flex-1 truncate text-ui font-semibold">{t.service_item}</span>
              <span className="font-mono text-xs text-text-body">{t.ticket_no}</span>
            </div>
            <span className="truncate text-detail text-text-muted">{[placeOf(t), t.assigned_to?.full_name].filter(Boolean).join(' · ')}</span>
            <div className="flex items-center gap-2.5">
              <RateJobs jobs={[t]} stars="lg" />
              <span className="text-xs text-text-muted">Tap to rate</span>
            </div>
          </div>
        ))}
    </Panel>
  );
}

/** The newest few notifications, from the same feed as the sidebar's badge. */
function LatestUpdates({ onSeeAll }: { onSeeAll: () => void }) {
  const { notifications, loading } = useNotifications();
  return (
    <Panel title="Latest updates" right={<button type="button" onClick={onSeeAll} className="text-ui font-semibold text-link">See all</button>}>
      {loading ? <SkeletonRows label="Loading updates…" className="px-4 pb-4" />
        : notifications.length === 0 ? <p className="border-t border-divider px-4 py-3.5 text-detail text-text-muted">No updates yet.</p>
        : notifications.slice(0, UPDATES).map((n) => {
          const { icon: Icon, tone } = notificationLook(n);
          return (
            <div key={n.id} className="flex items-start gap-3 border-t border-divider px-4 py-3">
              <span className={`inline-flex size-7.5 shrink-0 items-center justify-center rounded-[9px] ${TONE[tone].tile}`}>
                <Icon className="size-3.75" aria-hidden />
              </span>
              <span className="flex-1 text-ui leading-[1.45] font-semibold">{n.title}</span>
              <span className="whitespace-nowrap text-xs text-text-muted">{clockTime(n.created_at)}</span>
            </div>
          );
        })}
    </Panel>
  );
}
