import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Columns } from '@/components/layout/Columns';
import { PageBody } from '@/components/layout/PageHeader';
import { Figures } from '@/components/shared/data/Figures';
import { FigureTable, Flagged } from '@/components/shared/data/FigureTable';
import { HeatGrid, type HeatCell } from '@/components/shared/data/HeatGrid';
import { Panel, PanelEmpty, PanelRow } from '@/components/shared/data/Panel';
import { ShareBars } from '@/components/shared/data/ShareBars';
import { Legend } from '@/components/shared/data/TrendChart';
import { LoadFailed, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { Segmented } from '@/components/shared/forms/Segmented';
import { Stars } from '@/components/shared/ticket/Stars';
import { sectionHref } from '@/constants/roleNav';
import { useFeedbackSummary, useRatings } from '@/hooks/tickets/useTickets';
import { useRole } from '@/lib/auth/permissions';
import type { RatingCell, TechnicianRating } from '@/lib/api/tickets';
import { lately } from '@/utils/date';
import { formatRating, plural, roundPct } from '@/utils/format';

const PERIOD = { days: 30 };
/** Ratings needed before an average says anything about a section or a person. */
const ENOUGH = 3;

type Open = (id: number, list?: number[]) => void;

/** What requesters thought of the work over 30 days: a technician's own, a campus by technician, or the whole school by section. */
export default function RatingsPage({ onOpen }: { /** Opens the job a rating is on; a role that opens no ticket passes none. */ onOpen?: Open }) {
  const role = useRole() ?? 'hos';
  const { data, error, refetch } = useFeedbackSummary(PERIOD);
  if (!data) return error ? <LoadFailed title="Could not load the ratings" retry={refetch} /> : <SkeletonRows label="Loading the ratings…" />;
  const stars = <div className="px-4 pb-4"><ShareBars narrow whole={data.count} colour="bg-tone-gold" bars={data.stars.map((s) => ({ label: plural(s.stars, 'star'), value: s.count }))} /></div>;
  const said = <Said own={role === 'technician'} onOpen={onOpen} />;
  return (
    <PageBody>
      <Figures figures={[
        { label: 'Rating', value: formatRating(data.average), small: plural(data.count, 'rating') },
        { label: 'Jobs rated', value: roundPct(data.rated_pct), small: 'of those resolved' },
        { label: 'Waiting for a rating', value: data.waiting, small: 'right now' },
        { label: 'Low ratings', value: data.low, small: '1 or 2 stars', alert: data.low > 0 },
      ]} />
      {data.grid ? (
        <>
          <Panel title="By section and campus">
            <HeatGrid label="Ratings by section and campus" rows={data.grid.rows.map((r) => r.trade)} columns={data.grid.campuses}
              cell={(i, j) => ratingCell(data.grid!.rows[i].cells[j])} all={(i) => formatRating(data.grid!.rows[i].all.average)} />
            <Legend keys={BANDS.map((b) => [b.words, b.look] as const)} className="px-4 pb-4" />
          </Panel>
          <Columns shape="even" height="same">
            <Panel title="Lowest rated technicians" right={`${ENOUGH} ratings or more`}>
              <TechnicianTable withCampus rows={(data.technicians ?? []).filter((t) => t.count >= ENOUGH).sort((a, b) => a.average - b.average).slice(0, 6)} />
            </Panel>
            {said}
          </Columns>
        </>
      ) : data.technicians ? (
        <>
          <Columns shape="wide left">
            <Panel title="By technician"><TechnicianTable rows={[...data.technicians].sort((a, b) => b.average - a.average)} /></Panel>
            <Panel title="Stars">{stars}</Panel>
          </Columns>
          {said}
        </>
      ) : <Columns shape="wide right"><Panel title="Your stars">{stars}</Panel>{said}</Columns>}
    </PageBody>
  );
}

/** The colours of the grid, the best first, each from its lowest average up. */
const BANDS = [
  { from: 4.4, look: 'bg-heat-best', words: '4.4 and up' },
  { from: 4, look: 'bg-heat-good', words: '4.0 to 4.3' },
  { from: 3.7, look: 'bg-heat-fair', words: '3.7 to 3.9' },
  { from: 0, look: 'bg-heat-low', words: 'Below 3.7' },
];

function ratingCell({ average, count }: RatingCell): HeatCell {
  const small = count ? plural(count, 'rating') : undefined;
  if (average == null || count < ENOUGH) return { text: '-', small, says: 'too few ratings', look: 'border border-dashed border-control-border bg-card text-text-muted' };
  // Judged as it is written, so 4.35 shows as 4.4 in the colour of 4.4.
  const shown = Number(average.toFixed(1));
  return { text: formatRating(average), small, says: `${formatRating(average)} stars from ${small}`, look: BANDS.find((b) => shown >= b.from)!.look };
}

function TechnicianTable({ rows, withCampus }: { rows: TechnicianRating[]; withCampus?: boolean }) {
  const role = useRole() ?? 'hos';
  return (
    <FigureTable label="Ratings by technician" rows={rows} rowKey={(t) => t.id} columns={[
      { header: 'Technician', cell: (t) => <Link to={sectionHref(role, 'technicians', { open: t.id })} className="hover:underline">{t.full_name}</Link> },
      withCampus ? { header: 'Campus', cell: (t) => t.campus } : { header: 'Section', cell: (t) => t.trade },
      { header: 'Rated', cell: (t) => t.count },
      { header: 'Average', cell: (t) => formatRating(t.average) },
      { header: 'Low', cell: (t) => <Flagged bad={t.low > 0}>{t.low}</Flagged> },
    ]} />
  );
}

const SHOW = [{ key: 'all', label: 'All' }, { key: 'words', label: 'Comments' }, { key: 'low', label: 'Low' }] as const;
const STEP = 8;

/** The ratings themselves, newest first, with what was written. */
function Said({ own, onOpen }: { own: boolean; onOpen?: Open }) {
  const [show, setShow] = useState<(typeof SHOW)[number]['key']>('all');
  const [count, setCount] = useState(STEP);
  const { ratings, loading, failed, hasMore, more, loadingMore } = useRatings({ ...PERIOD, ...(show === 'words' && { commented: 1 }), ...(show === 'low' && { rating: '1,2' }) });
  const shown = ratings.slice(0, count);
  const showMore = () => { setCount(count + STEP); if (hasMore && count + STEP > ratings.length) more(); };
  return (
    <Panel title="What people said" right={<Segmented label="Show" options={SHOW} value={show} onChange={(key) => { setShow(key); setCount(STEP); }} />}>
      {shown.map((r) => (
        <PanelRow key={r.id} wrap title={r.comment.trim() || <span className="font-normal text-text-muted">No comment</span>}
          sub={[r.service_item, own ? r.requester : r.assigned_to?.full_name].filter(Boolean).join(', ')}
          right={<span className="flex shrink-0 flex-col items-end gap-0.5"><Stars value={r.rating} /><time dateTime={r.created_at} className="text-ui text-text-muted">{lately(r.created_at)}</time></span>}
          onClick={onOpen && (() => onOpen(r.id, shown.map((x) => x.id)))} />
      ))}
      {shown.length === 0 && <PanelEmpty>{loading ? 'Loading…' : failed ? 'Could not load them. Check your connection.' : 'Nothing to show.'}</PanelEmpty>}
      {(hasMore || ratings.length > count) && (
        <div className="border-t border-divider p-3 text-center"><Button size="sm" variant="outline" disabled={loadingMore} onClick={showMore}>Show more</Button></div>
      )}
    </Panel>
  );
}
