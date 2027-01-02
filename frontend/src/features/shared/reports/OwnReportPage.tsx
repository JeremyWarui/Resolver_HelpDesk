import { Columns } from '@/components/layout/Columns';
import { PageBody } from '@/components/layout/PageHeader';
import { Figures } from '@/components/shared/data/Figures';
import { Panel } from '@/components/shared/data/Panel';
import { StandingTable } from '@/components/shared/data/StandingTable';
import { TrendChart } from '@/components/shared/data/TrendChart';
import { LoadFailed, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { TREND_TITLE } from '@/constants/analytics';
import { useOverview } from '@/hooks/useAnalytics';
import { useReportFilters } from '@/hooks/useReportFilters';
import { duration } from '@/utils/date';
import { belowTarget, formatRating, roundPct } from '@/utils/format';

/** A technician's report on their own work over a period. */
export default function OwnReportPage() {
  const { data, error, refetch } = useOverview(useReportFilters().params);
  if (!data) return error ? <LoadFailed title="Could not load your report" retry={refetch} /> : <SkeletonRows label="Loading your report…" />;
  const { totals: t, trend, tables, target_pct: target } = data;
  return (
    <PageBody>
      <Figures figures={[
        { label: 'Resolved', value: t.settled },
        { label: 'On time', value: roundPct(t.resolution_sla_pct), alert: belowTarget(t.resolution_sla_pct, target, t.settled) },
        { label: 'Time to fix', value: duration(t.resolution_seconds_avg) },
        { label: 'Rating', value: formatRating(t.rating_avg) },
      ]} />
      <Columns shape="even" height="same">
        <Panel title={`Given to you and resolved, ${TREND_TITLE[trend.bucket]}`}><TrendChart rows={trend.rows} bucket={trend.bucket} height="fill" raised="Given to you" /></Panel>
        <Panel title="By issue"><StandingTable label="By issue" noun="Issue" rows={tables.service_item ?? []} target={target} raised="Given to you" /></Panel>
      </Columns>
    </PageBody>
  );
}
