import { useSearchParams } from 'react-router-dom';
import { MANAGEMENT_TABS, periodFromKey, periodKey, periodParams, type ReportPeriod, type ReportTab } from '@/constants/analytics';
import type { QualityParams } from '@/types';
import { withParam } from '@/utils/address';

/** A report's period, campus, trade and tab. They are held in the address, so the page and its header read the same choice. */
export function useReportFilters() {
  const [search, setSearch] = useSearchParams();
  const set = (key: string, value: string | null) => setSearch(withParam(key, value), { replace: true });

  const period = periodFromKey(search.get('period'));
  const campus = Number(search.get('campus')) || null;
  const trade = Number(search.get('trade')) || null;
  const tab: ReportTab = MANAGEMENT_TABS.find((t) => t.key === search.get('tab'))?.key ?? 'quality';

  const { days, fy, quarter } = periodParams(period);
  /** The filters as the Service quality and Facilities requests send them. */
  const params: QualityParams = { days, fy, quarter, campus: campus ?? undefined, trade: trade ?? undefined };

  return {
    period, campus, trade, tab, params,
    setPeriod: (next: ReportPeriod) => set('period', periodKey(next)),
    setCampus: (id: number | null) => set('campus', id == null ? null : String(id)),
    setTrade: (id: number | null) => set('trade', id == null ? null : String(id)),
    setTab: (next: ReportTab) => set('tab', next === 'quality' ? null : next),
  };
}
