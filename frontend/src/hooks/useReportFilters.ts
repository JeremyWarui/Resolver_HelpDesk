import { useSearchParams } from 'react-router-dom';
import { REPORT_TABS, periodFromKey, periodKey, periodParams, type ReportPeriod, type ReportTab } from '@/constants/analytics';
import type { ReportParams } from '@/types';
import { withParam } from '@/utils/address';

/** A report's period, campus and tab. They are held in the address, so the page and its header read the same choice. */
export function useReportFilters() {
  const [search, setSearch] = useSearchParams();
  const set = (key: string, value: string | null) => setSearch(withParam(key, value), { replace: true });

  const period = periodFromKey(search.get('period'));
  const campus = Number(search.get('campus')) || undefined;
  const tab: ReportTab = REPORT_TABS.find((t) => t.key === search.get('tab'))?.key ?? 'overview';
  const params: ReportParams = { ...periodParams(period), campus };

  return {
    period, campus, tab, params,
    setPeriod: (next: ReportPeriod) => set('period', periodKey(next)),
    setCampus: (id: number | null) => set('campus', id == null ? null : String(id)),
    setTab: (next: ReportTab) => set('tab', next === 'overview' ? null : next),
  };
}
