import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Columns, Stack } from '@/components/layout/Columns';
import { PageBody } from '@/components/layout/PageHeader';
import { Figures, type Figure } from '@/components/shared/data/Figures';
import { Panel, PanelEmpty, PanelRow } from '@/components/shared/data/Panel';
import { StandingTable } from '@/components/shared/data/StandingTable';
import { ThingsToNote } from '@/components/shared/data/ThingsToNote';
import { TrendChart } from '@/components/shared/data/TrendChart';
import { LoadFailed, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { Pill } from '@/components/shared/ticket/Pill';
import { FeedbackPanel } from '@/features/admin/FeedbackPanel';
import { AppointPanel } from '@/features/shared/people/AppointPanel';
import { LeftBehindPanel } from '@/features/shared/people/LeftBehindPanel';
import { UserPanel } from '@/features/shared/people/UserPanel';
import { sectionHref } from '@/constants/roleNav';
import { ESCALATION_SCHEDULE, EVERY_CAMPUS_ROLES } from '@/constants/roles';
import { kindOf } from '@/constants/systemFeedback';
import { useDashboard } from '@/hooks/useAnalytics';
import { useCampuses } from '@/hooks/useOrganizations';
import { useRecord } from '@/hooks/useRecord';
import { useSystemFeedbackList } from '@/hooks/useSystemFeedback';
import { useUsers } from '@/hooks/useUsers';
import { useRole } from '@/lib/auth/permissions';
import type { DashboardEnvelope, Fix, SystemFeedbackEntry, UserRole } from '@/types';
import { moment } from '@/utils/date';
import { belowTarget, formatRating, plural, roundPct } from '@/utils/format';

/** The first page of the admin, manager, HOD and HOS: the last seven days, the work open now, and what needs looking at. */
export default function Dashboard() {
  const role = useRole() ?? 'hos';
  const { data, error, refetch } = useDashboard();
  if (!data) {
    return error ? <LoadFailed title="Could not load the dashboard" retry={refetch} /> : <SkeletonRows label="Loading the dashboard…" />;
  }
  const many = EVERY_CAMPUS_ROLES.includes(role);
  const admin = data.upkeep != null;
  const chart = (height: 'tall' | 'fill') => (
    <Panel title="Raised and resolved, last 14 days" className="flex-1"><TrendChart rows={data.trend} bucket="day" height={height} /></Panel>
  );
  const table = (
    <Panel title={many ? 'Campuses' : 'Sections'} right={admin ? 'Last 30 days' : 'Last 30 days, open work right now'}>
      <StandingTable openWork label={many ? 'Campuses' : 'Sections'} noun={many ? 'Campus' : 'Section'} rows={data.table} target={data.target_pct} />
    </Panel>
  );
  return (
    <PageBody>
      <Figures figures={figures(data, role)} />
      {data.upkeep ? (
        <Columns shape="wide left" height="same">
          <Stack>{chart('fill')}{table}</Stack>
          <Upkeep upkeep={data.upkeep} />
        </Columns>
      ) : (
        <>
          <Columns shape="wide left" height="as left">{chart('tall')}<ThingsToNote notes={data.notes} /></Columns>
          {table}
        </>
      )}
    </PageBody>
  );
}

function figures({ live, this_week: now, last_week: before, target_pct }: DashboardEnvelope, role: UserRole): Figure[] {
  const late = belowTarget(now.resolution_sla_pct, target_pct, now.settled);
  return [
    { label: 'Unassigned', value: live.waiting, small: 'right now', to: sectionHref(role, 'tickets', { show: 'open' }) },
    { label: 'Overdue', value: live.overdue, small: 'right now', alert: live.overdue > 0, to: sectionHref(role, 'tickets', { show: 'overdue' }) },
    { label: 'Raised', value: now.total, small: `${before.total} the week before` },
    { label: 'Resolved', value: now.settled, small: `${before.settled} the week before` },
    { label: 'On time', value: roundPct(now.resolution_sla_pct), small: before.resolution_sla_pct == null ? 'none the week before' : `${roundPct(before.resolution_sla_pct)} the week before`, alert: late },
    { label: 'Rating', value: formatRating(now.rating_avg), small: plural(now.rating_count, 'rating') },
  ];
}

const FIX_BUTTON = { left_behind: 'Reassign', account: 'Fix', gap: 'Add', post: 'Appoint' } as const;

/** What the admin keeps going: what needs fixing, the system itself, and what people say about it. */
function Upkeep({ upkeep }: { upkeep: NonNullable<DashboardEnvelope['upkeep']> }) {
  const [fixing, setFixing] = useState<Fix | null>(null);
  const [reading, setReading] = useState<SystemFeedbackEntry | null>(null);
  const { record, close } = useRecord();
  const waiting = useSystemFeedbackList().entries.filter((e) => e.status === 'new');
  const { fixes, escalation: check } = upkeep;
  const schedule = ESCALATION_SCHEDULE[check.state];
  return (
    <Stack>
      <Panel title="Needs fixing" right={fixes.length > 0 && <Pill tone="overdue">{fixes.length}</Pill>}>
        {fixes.map((f, i) => (
          <PanelRow key={i} title={f.title} sub={f.line}
            right={<Button size="sm" variant="outline" aria-label={`${FIX_BUTTON[f.kind]}: ${f.title}, ${f.line}`} onClick={() => setFixing(f)}>{FIX_BUTTON[f.kind]}</Button>} />
        ))}
        {fixes.length === 0 && <PanelEmpty>Nothing to fix.</PanelEmpty>}
      </Panel>
      <Panel title="System">
        <PanelRow title="Escalation check" sub={check.last_run_at ? `Last run: ${moment(check.last_run_at)}, every ${check.every_minutes} minutes` : `Every ${check.every_minutes} minutes`}
          right={<Pill tone={schedule.alert ? 'overdue' : 'resolved'}>{schedule.label}</Pill>} />
        <PanelRow title="Emails" sub={upkeep.emails_on ? "Sent from the school's address" : 'Nobody gets one'} right={<Pill tone={upkeep.emails_on ? 'resolved' : 'overdue'}>{upkeep.emails_on ? 'On' : 'Off'}</Pill>} />
        <PanelRow title="Catalogue" sub={plural(upkeep.issues, 'issue')} />
      </Panel>
      <Panel title="New feedback" right={`${waiting.length} to answer`}>
        {waiting.slice(0, 3).map((e) => <PanelRow key={e.id} wrap title={<span className="line-clamp-3">{e.message}</span>} sub={e.author_name} right={<Pill tone="closed">{kindOf(e)}</Pill>} onClick={() => setReading(e)} />)}
        {waiting.length === 0 && <PanelEmpty>Nothing to answer.</PanelEmpty>}
      </Panel>
      {fixing && <FixPanel fix={fixing} onClose={() => setFixing(null)} />}
      {reading && <FeedbackPanel entry={reading} onClose={() => setReading(null)} />}
      {record === 'new' && <UserPanel user={null} onClose={close} />}
    </Stack>
  );
}

/** The panel that puts one problem right. */
function FixPanel({ fix, onClose }: { fix: Fix; onClose: () => void }) {
  const user = useUsers().data?.find((u) => 'user' in fix && u.id === fix.user);
  const campus = useCampuses().campuses.find((c) => 'campus' in fix && c.id === fix.campus);
  switch (fix.kind) {
    case 'left_behind': return <LeftBehindPanel userId={fix.user} name={fix.line} onClose={onClose} />;
    case 'account': return user ? <UserPanel user={user} onClose={onClose} /> : null;
    case 'gap': return <UserPanel user={null} start={{ role: 'technician', campusId: fix.campus, tradeIds: [fix.trade] }} onClose={onClose} />;
    case 'post': return campus ? <AppointPanel role={fix.role} campus={campus} onClose={onClose} /> : null;
  }
}
