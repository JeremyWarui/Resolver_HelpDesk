import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Clock, Info, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatCard } from '@/components/shared/data/StatCard';
import { FilterPills } from '@/components/shared/data/FilterPills';
import { Initials } from '@/components/shared/data/Initials';
import { EmptyState, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { Stars } from '@/components/shared/ticket/Stars';
import { useFeedbackSummary, useLatestRatings } from '@/hooks/tickets/useTickets';
import { useRole } from '@/lib/auth/permissions';
import { cn } from '@/lib/utils';
import { sectionHref } from '@/constants/roleNav';
import { RATINGS_PAGE } from '@/constants/analytics';
import { PERSON } from '@/constants/colors';
import { said } from '@/utils/date';
import type { FeedbackWindow, TechnicianRating } from '@/lib/api/tickets';

const DAY = 86_400_000;

/** The last `days` days up to now, fixed when the page opens so its queries agree. */
const lastDays = (days: number): FeedbackWindow => {
  const to = Date.now();
  return { date_from: new Date(to - days * DAY).toISOString(), date_to: new Date(to).toISOString() };
};

/** How many comments the side card shows. */
const LATEST = 5;

/**
 * Requesters' ratings of finished work over the last 90 days (R1): the
 * figures, the jobs still waiting for a rating, a row per technician, and the
 * latest comments. Scope is the server's; what else the page shows is
 * `RATINGS_PAGE`. No figure is worked out from the rows on screen.
 */
export default function RatingsPage() {
  const role = useRole() ?? 'hos';
  const config = RATINGS_PAGE[role] ?? { technicians: false, waiting: false };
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

      {config.waiting && !!waiting?.count && (
        <div className="flex items-center gap-3 rounded-lg border border-card-border bg-card px-4 py-3.5 text-ui">
          <Clock className="size-4.5 shrink-0 text-tone-amber" aria-hidden />
          <p className="flex-1">
            <b className="font-bold">{waiting.count} resolved job{waiting.count === 1 ? ' is' : 's are'} waiting for a rating.</b>{' '}
            <span className="text-text-muted">They stay open until the requester rates them.</span>
          </p>
          <Button variant="outline" onClick={() => navigate(`${sectionHref(role, 'tickets')}?show=resolved`)}>See the list</Button>
        </div>
      )}

      <div className={cn('grid items-start gap-3.5', config.technicians && 'lg:grid-cols-[minmax(0,1fr)_340px]')}>
        {config.technicians && <TechnicianTable rows={summary?.technicians} loading={loading} />}

        <section aria-label="Latest comments" className="overflow-hidden rounded-lg border border-card-border bg-card">
          <div className="flex items-center gap-2 px-4 py-3.5">
            <h2 className="flex-1 text-sm font-bold">Latest comments</h2>
            <FilterPills pills={[{ key: 'all', label: 'All' }, { key: 'low', label: 'Low only' }]} active={low ? 'low' : 'all'} onChange={(k) => setLow(k === 'low')} />
          </div>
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
                    {role === 'technician' ? r.service_item : r.assigned_to?.full_name ?? 'Unassigned'} · <span className="font-mono text-text-body">{r.ticket_no}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

const GRID = 'grid grid-cols-[minmax(0,1.6fr)_90px_minmax(0,1.2fr)_150px_80px] items-center gap-3 px-4';

/** A row per technician: how many of their jobs were rated, the average, the spread of stars and the low ones. */
function TechnicianTable({ rows, loading }: { rows?: TechnicianRating[]; loading: boolean }) {
  return (
    <div role="table" aria-label="Technician ratings" className="overflow-hidden rounded-lg border border-card-border bg-card">
      <div role="row" className={cn(GRID, 'h-9.5 text-xs font-medium text-text-muted')}>
        {['Technician', 'Rated jobs', 'Average', 'Stars, 1 to 5', 'Low'].map((h) => <span key={h} role="columnheader">{h}</span>)}
      </div>
      {loading ? (
        <SkeletonRows label="Loading ratings…" className="border-t border-divider" />
      ) : !rows?.length ? (
        <div className="border-t border-divider">
          <EmptyState kind="empty" title="No ratings by technician yet" body="Each technician's ratings show here once their jobs are rated." />
        </div>
      ) : rows.map((t, i) => {
        const most = Math.max(...t.stars, 1);
        return (
          <div key={t.id} role="row" className={cn(GRID, 'min-h-13 border-t border-divider text-ui')}>
            <span role="cell" className="flex min-w-0 items-center gap-2.5">
              <Initials name={t.full_name} className={cn('size-7.5 text-xs font-bold text-white', PERSON[i % PERSON.length])} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-semibold">{t.full_name}</span>
                <span className="truncate text-xs text-text-muted">{t.trade}</span>
              </span>
            </span>
            <span role="cell" className="tabular-nums">{t.count}</span>
            <span role="cell" className="flex items-center gap-1.5">
              <span className="text-sm font-bold tabular-nums">{t.average.toFixed(1)}</span>
              <Stars value={Math.round(t.average)} size="sm" />
            </span>
            <span role="cell" className="flex h-5.5 items-end gap-0.75" aria-label={t.stars.map((n, s) => `${s + 1} stars: ${n}`).join(', ')}>
              {t.stars.map((n, s) => (
                <span key={s} className={cn('w-2.5 rounded-xs', s >= 3 ? 'bg-tone-gold' : 'bg-chip-border')} style={{ height: `${Math.max(2, Math.round((n / most) * 22))}px` }} />
              ))}
            </span>
            <span role="cell" className={cn('font-semibold tabular-nums', t.low ? 'text-tone-red' : 'text-text-quiet')}>{t.low}</span>
          </div>
        );
      })}
    </div>
  );
}
