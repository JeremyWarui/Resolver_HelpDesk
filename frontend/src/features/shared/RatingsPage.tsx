import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Clock, Info, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatCard } from '@/components/shared/data/StatCard';
import { Panel } from '@/components/shared/data/Panel';
import { FigureTable, type FigureColumn } from '@/components/shared/data/FigureTable';
import { FilterPills } from '@/components/shared/data/FilterPills';
import { Initials } from '@/components/shared/data/Initials';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { Stars } from '@/components/shared/ticket/Stars';
import { useFeedbackSummary, useLatestRatings } from '@/hooks/tickets/useTickets';
import { useRole } from '@/lib/auth/permissions';
import { cn } from '@/lib/utils';
import { sectionHref } from '@/constants/roleNav';
import { RATINGS_PAGE } from '@/constants/analytics';
import { personColour } from '@/constants/colors';
import { said, shortAgo } from '@/utils/date';
import type { FeedbackWindow, TechnicianRating } from '@/lib/api/tickets';

const DAY = 86_400_000;

/** The last `days` days up to now, fixed when the page opens so its queries agree. */
const lastDays = (days: number): FeedbackWindow => {
  const to = Date.now();
  return { date_from: new Date(to - days * DAY).toISOString(), date_to: new Date(to).toISOString() };
};

/** How many comments the side card shows. */
const LATEST = 5;

/** Requesters' ratings of finished work, as the role reads them (`RATINGS_PAGE`). Scope is the server's; no figure is worked out from the rows on screen. */
export default function RatingsPage() {
  const role = useRole() ?? 'hos';
  return RATINGS_PAGE[role] === 'own' ? <OwnRatings /> : <TeamRatings />;
}

/**
 * A section head's ratings over the last 90 days (R1): the figures, the jobs
 * still waiting for a rating, a row per technician, and the latest comments.
 */
function TeamRatings() {
  const role = useRole() ?? 'hos';
  const navigate = useNavigate();
  const [quarter] = useState(() => lastDays(90));
  const [month] = useState(() => lastDays(30));
  const [low, setLow] = useState(false);

  const { summary, loading } = useFeedbackSummary(quarter);
  const recent = useFeedbackSummary(month).summary;
  const latest = useLatestRatings(quarter, low ? [1, 2] : null);

  const lowCount = recent ? recent.stars.filter((s) => s.stars <= 2).reduce((sum, s) => sum + s.count, 0) : null;
  const waiting = summary?.waiting;
  const comments = latest.ratings.filter((r) => r.comment.trim()).slice(0, LATEST);

  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <StatCard icon={Star} tone="gold" label="Average rating" loading={loading}
          value={summary?.average != null ? `${summary.average.toFixed(1)} ★` : '—'}
          detail={`last 90 days · ${summary?.count ?? 0} rated jobs`} />
        <StatCard icon={Check} tone="green" label="Rated" loading={loading}
          value={summary?.rated_pct != null ? `${Math.round(summary.rated_pct)}%` : '—'} detail="of resolved jobs" />
        <StatCard icon={Clock} tone="amber" label="Waiting for a rating" loading={loading} warn
          value={waiting?.count ?? '—'} detail={waiting?.oldest_days != null ? `oldest ${waiting.oldest_days} days` : undefined} />
        <StatCard icon={Info} tone="red" label="Low ratings" loading={!recent} alert={!!lowCount}
          value={lowCount ?? '—'} detail="1 or 2 stars · last 30 days" />
      </div>

      {!!waiting?.count && (
        <div className="flex items-center gap-3 rounded-lg border border-card-border bg-card px-4 py-3.5 text-ui">
          <Clock className="size-4.5 shrink-0 text-tone-amber" aria-hidden />
          <p className="flex-1">
            <b className="font-bold">{waiting.count} resolved job{waiting.count === 1 ? ' is' : 's are'} waiting for a rating.</b>{' '}
            <span className="text-text-muted">They stay open until the requester rates them.</span>
          </p>
          <Button variant="outline" onClick={() => navigate(`${sectionHref(role, 'tickets')}?show=resolved`)}>See the list</Button>
        </div>
      )}

      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <TechnicianTable rows={summary?.technicians} loading={loading} />

        <Panel title="Latest comments"
          right={<FilterPills pills={[{ key: 'all', label: 'All' }, { key: 'low', label: 'Low only' }]} active={low ? 'low' : 'all'} onChange={(k) => setLow(k === 'low')} />}>
          {latest.loading ? (
            <SkeletonRows label="Loading comments…" className="border-t border-divider" />
          ) : comments.length === 0 ? (
            <div className="border-t border-divider">
              <EmptyState kind="empty" title="No comments" body={low ? 'No low rating came with a comment in the last 90 days.' : 'No rating came with a comment in the last 90 days.'} />
            </div>
          ) : (
            <ul>
              {comments.map((r) => (
                <li key={r.id} className="flex flex-col gap-1.5 border-t border-divider px-4 py-3.5">
                  <span className="flex items-center gap-2">
                    <Stars value={r.rating} size="sm" />
                    <span className="flex-1" />
                    <span className="text-xs text-text-muted">{said(r.created_at)}</span>
                  </span>
                  <p className="text-ui leading-normal">“{r.comment.trim()}”</p>
                  <span className="text-xs text-text-muted">
                    {r.assigned_to?.full_name ?? 'Unassigned'} · <span className="font-mono text-text-body">{r.ticket_no}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

/** The chips over a technician's ratings, each a server-side filter. */
const OWN_CHIPS = { all: {}, commented: { commented: true }, low: { stars: [1, 2, 3] } } as const;
type OwnChip = keyof typeof OWN_CHIPS;

/**
 * A technician's ratings this month (N6): their average against their
 * trade's, the spread of stars, and every rating with what was said, newest
 * first, narrowed to those with a comment or to three stars or less.
 */
function OwnRatings() {
  const [month] = useState(() => lastDays(30));
  const [chip, setChip] = useState<OwnChip>('all');
  const { summary, loading } = useFeedbackSummary(month);
  const filter: { commented?: boolean; stars?: readonly number[] } = OWN_CHIPS[chip];
  const list = useLatestRatings(month, filter.stars ? [...filter.stars] : null, !!filter.commented);
  const count = (stars: number) => summary?.stars.find((s) => s.stars === stars)?.count ?? 0;
  const most = Math.max(1, ...(summary?.stars.map((s) => s.count) ?? []));
  const low = count(1) + count(2) + count(3);
  const against = summary?.trades?.map((t) => `${t.trade} average ${t.average.toFixed(1)}`).join(' · ');

  return (
    <div className="grid items-start gap-3.5 px-5 py-4 lg:grid-cols-[340px_minmax(0,1fr)]">
      <Panel title="Your rating">
        {loading ? <SkeletonRows label="Loading your rating…" className="px-4 pb-4" /> : (
          <div className="flex flex-col gap-3.5 px-4 pb-4.5">
            <div className="flex items-baseline gap-2.5">
              <span className="text-score font-extrabold tabular-nums">{summary?.average != null ? summary.average.toFixed(1) : '—'}</span>
              {summary?.average != null && <Stars value={Math.round(summary.average)} />}
            </div>
            <span className="text-detail text-text-muted">
              From {summary?.count ?? 0} rating{summary?.count === 1 ? '' : 's'} this month{against ? ` · ${against}` : ''}
            </span>
            <div className="flex flex-col gap-2" aria-label="Ratings by stars">
              {[5, 4, 3, 2, 1].map((stars) => (
                <div key={stars} className="grid grid-cols-[54px_1fr_28px] items-center gap-2.5 text-ui">
                  <span className="inline-flex items-center gap-1">{stars} <Star className="size-3.25 text-tone-gold" aria-hidden /></span>
                  <span className="h-2 overflow-hidden rounded-full bg-subtle">
                    <span className="block h-full bg-tone-gold" style={{ width: `${(count(stars) / most) * 100}%` }} />
                  </span>
                  <span className="text-right tabular-nums text-text-muted">{count(stars)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Panel>

      <Panel title="Ratings and comments" right={(
          <FilterPills active={chip} onChange={(k) => setChip(k as OwnChip)} pills={[
            { key: 'all', label: 'All', count: summary?.count },
            { key: 'commented', label: 'With comments', count: summary?.commented },
            { key: 'low', label: '3 stars or less', count: summary ? low : undefined },
          ]} />
        )}>
        {list.loading ? (
          <SkeletonRows label="Loading ratings…" className="border-t border-divider" />
        ) : list.ratings.length === 0 ? (
          <div className="border-t border-divider">
            <EmptyState kind="empty" title="Nothing here this month" body="Ratings of the jobs you resolve show here once requesters give them." />
          </div>
        ) : (
          <ul>
            {list.ratings.map((r) => (
              <li key={r.id} className="flex flex-col gap-1.5 border-t border-divider px-4 py-3.5">
                <span className="flex items-center gap-2">
                  <Stars value={r.rating} size="sm" />
                  <span className="text-ui font-semibold">{r.service_item}</span>
                  <span className="font-mono text-xs text-text-body">{r.ticket_no}</span>
                  <span className="flex-1" />
                  <span className="text-xs text-text-muted">{shortAgo(r.created_at)}</span>
                </span>
                {r.comment.trim()
                  ? <p className="text-ui leading-normal">“{r.comment.trim()}”</p>
                  : <p className="text-detail text-text-muted">No comment</p>}
                <span className="text-xs text-text-muted">{[r.requester, r.facility].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

/** A row per technician: how many of their jobs were rated, the average, the spread of stars and the low ones. */
function TechnicianTable({ rows, loading }: { rows?: TechnicianRating[]; loading: boolean }) {
  const columns: FigureColumn<TechnicianRating>[] = [
    {
      header: 'Technician', track: 'minmax(0,1.6fr)', cell: (t) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <Initials name={t.full_name} className={cn('size-7.5 text-xs font-bold text-white', personColour(t.id))} />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-semibold">{t.full_name}</span>
            <span className="truncate text-xs text-text-muted">{t.trade}</span>
          </span>
        </span>
      ),
    },
    { header: 'Rated jobs', track: '90px', cell: (t) => <span className="tabular-nums">{t.count}</span> },
    {
      header: 'Average', track: 'minmax(0,1.2fr)', cell: (t) => (
        <span className="flex items-center gap-1.5">
          <span className="text-sm font-bold tabular-nums">{t.average.toFixed(1)}</span>
          <Stars value={Math.round(t.average)} size="sm" />
        </span>
      ),
    },
    {
      header: 'Stars, 1 to 5', track: '150px', cell: (t) => {
        const most = Math.max(...t.stars, 1);
        return (
          <span className="flex h-5.5 items-end gap-0.75" aria-label={t.stars.map((n, s) => `${s + 1} stars: ${n}`).join(', ')}>
            {t.stars.map((n, s) => (
              <span key={s} className={cn('w-2.5 rounded-xs', s >= 3 ? 'bg-tone-gold' : 'bg-chip-border')} style={{ height: `${Math.max(2, Math.round((n / most) * 22))}px` }} />
            ))}
          </span>
        );
      },
    },
    { header: 'Low', track: '80px', cell: (t) => <span className={cn('font-semibold tabular-nums', t.low ? 'text-tone-red' : 'text-text-quiet')}>{t.low}</span> },
  ];
  return (
    <div className="overflow-hidden rounded-lg border border-card-border bg-card">
      <FigureTable label="Technician ratings" columns={columns} rows={loading ? null : rows ?? []} rowKey={(t) => t.id} tall
        empty={{ title: 'No ratings by technician yet', body: "Each technician's ratings show here once their jobs are rated." }} />
    </div>
  );
}
