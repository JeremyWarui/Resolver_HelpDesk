import { useSearchParams } from 'react-router-dom';
import { periodFromKey, periodKey, periodParams, type ReportPeriod } from '@/constants/analytics';
import type { QualityParams } from '@/types';

/**
 * A report's period, campus and trade, held in the address (`?period=month&campus=2`),
 * so the page header's controls and the page read the same choice, and a link
 * keeps it.
 */
export function useReportFilters() {
  const [search, setSearch] = useSearchParams();
  const set = (key: string, value: string | null) => setSearch((p) => {
    if (value == null) p.delete(key);
    else p.set(key, value);
    return p;
  }, { replace: true });
  const period = periodFromKey(search.get('period'));
  const campus = Number(search.get('campus')) || null;
  const trade = Number(search.get('trade')) || null;
  const { days, fy, quarter } = periodParams(period);
  /** The period, campus and trade as Service quality and Facilities ask for them. */
  const params: QualityParams = { days, fy, quarter, campus: campus ?? undefined, trade: trade ?? undefined };
  return {
    period,
    params,
    setPeriod: (period: ReportPeriod) => set('period', periodKey(period)),
    campus,
    setCampus: (id: number | null) => set('campus', id == null ? null : String(id)),
    /** The Reports tab of a role with tabs (`REPORT_TABS`). */
    tab: search.get('tab') === 'hotspots' ? 'hotspots' as const : 'quality' as const,
    setTab: (tab: 'quality' | 'hotspots') => set('tab', tab === 'quality' ? null : tab),
    trade,
    setTrade: (id: number | null) => set('trade', id == null ? null : String(id)),
  };
}
