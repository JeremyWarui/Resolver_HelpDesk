import { useSearchParams } from 'react-router-dom';
import { periodFromKey, periodKey, type ReportPeriod } from '@/constants/analytics';

/**
 * A report's period, campus and trade, held in the address (`?period=month&campus=2`),
 * so the page header's controls and the page read the same choice, and a link
 * keeps it.
 */
export function useReportFilters() {
  const [params, setParams] = useSearchParams();
  const set = (key: string, value: string | null) => setParams((p) => {
    if (value == null) p.delete(key);
    else p.set(key, value);
    return p;
  }, { replace: true });
  return {
    period: periodFromKey(params.get('period')),
    setPeriod: (period: ReportPeriod) => set('period', periodKey(period)),
    campus: Number(params.get('campus')) || null,
    setCampus: (id: number | null) => set('campus', id == null ? null : String(id)),
    /** The Reports tab of a role with tabs (`REPORT_TABS`). */
    tab: params.get('tab') === 'hotspots' ? 'hotspots' as const : 'quality' as const,
    setTab: (tab: 'quality' | 'hotspots') => set('tab', tab === 'quality' ? null : tab),
    trade: Number(params.get('trade')) || null,
    setTrade: (id: number | null) => set('trade', id == null ? null : String(id)),
  };
}
