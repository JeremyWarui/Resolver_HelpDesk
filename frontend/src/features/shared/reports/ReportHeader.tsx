import type { ReactNode } from 'react';
import { OptionFilter } from '@/components/shared/data/OptionFilter';
import RangeSelector from '@/components/shared/data/RangeSelector';
import ReportDownloads from '@/components/shared/data/ReportDownloads';
import { EVERY_CAMPUS_ROLES } from '@/constants/roles';
import { useOverview } from '@/hooks/useAnalytics';
import { useCampuses } from '@/hooks/useOrganizations';
import { useReportFilters } from '@/hooks/useReportFilters';
import { useRole } from '@/lib/auth/permissions';

/** "Every campus, 1 to 30 November": what a report covers. */
export function ReportLine({ where }: { where: ReactNode }) {
  const { campus, params } = useReportFilters();
  const { campuses } = useCampuses();
  const { data } = useOverview(params);
  const picked = campuses.find((c) => c.id === campus);
  return <>{picked ? `${picked.name} campus` : where}{data && `, ${data.period_label}`}</>;
}

/** A report's campus, for who reads every one, its period, and its two files. */
export function ReportControls() {
  const role = useRole() ?? 'hos';
  const { period, setPeriod, campus, setCampus, params } = useReportFilters();
  const { campuses } = useCampuses();
  return (
    <div className="flex flex-wrap items-center gap-2.5 max-sm:w-full max-sm:*:flex-1">
      {EVERY_CAMPUS_ROLES.includes(role) && (
        <OptionFilter noun="Campus" options={campuses} value={campus ? String(campus) : undefined} onChange={(id) => setCampus(id ? Number(id) : null)} />
      )}
      <RangeSelector value={period} onChange={setPeriod} />
      <ReportDownloads role={role} params={params} />
    </div>
  );
}
