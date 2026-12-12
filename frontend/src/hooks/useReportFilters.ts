import { useSearchParams } from 'react-router-dom';
import { periodFromKey, periodKey, periodParams, type ReportPeriod, type ReportTab } from '@/constants/analytics';
import type { QualityParams } from '@/types';

/**
 * A report's period, campus and trade, held in the address (`?period=month&campus=2`),
 * so the page header's controls and the page read the same choice, and a link
 * keeps it.
 */
const TABS: ReportTab[] = ['quality', 'hotspots', 'overview'];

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
    /** The Reports tab of a role with tabs (`REPORT_TABS`); Service quality when the address names none it knows. */
    tab: (TABS.find((t) => t === search.get('tab')) ?? 'quality') as ReportTab,
    setTab: (tab: ReportTab) => set('tab', tab === 'quality' ? null : tab),
    trade,
    setTrade: (id: number | null) => set('trade', id == null ? null : String(id)),
  };
}
