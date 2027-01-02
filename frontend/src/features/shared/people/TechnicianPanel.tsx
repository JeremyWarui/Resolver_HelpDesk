import { useState } from 'react';
import { Phone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BoxedRows, Popup, PopupSection, SmallFigures } from '@/components/layout/Popup';
import { PanelEmpty, PanelRow } from '@/components/shared/data/Panel';
import { placeOf } from '@/components/shared/data/groups';
import { JobRows } from '@/components/shared/ticket/JobRows';
import { UserPanel } from '@/features/shared/people/UserPanel';
import { useTickets } from '@/hooks/tickets/useTickets';
import { useCanAssign, useRole } from '@/lib/auth/permissions';
import type { StandingRow, Technician } from '@/types';
import { lately } from '@/utils/date';
import { formatRating, roundPct } from '@/utils/format';
import { formatPhoneLocal } from '@/utils/phone';

/** One technician: how they stand, the jobs they have, and what they finished lately. */
export function TechnicianPanel({ technician: t, standing, onClose }: { technician: Technician; standing: StandingRow | undefined; onClose: () => void }) {
  const isAdmin = useRole() === 'admin';
  const canAssign = useCanAssign();
  const [editing, setEditing] = useState(false);
  const now = useTickets({ assigned_to: t.id, status: 'active', ordering: 'resolution_due_at', page_size: 50 });
  const done = useTickets({ assigned_to: t.id, resolved_days: 30, ordering: '-resolved_at', page_size: 4 });
  if (editing) return <UserPanel user={t} onClose={onClose} />;
  const overdue = standing?.overdue ?? 0;
  return (
    <Popup title={t.full_name} sub={`${t.trade_names.join(', ') || 'No section'}, ${t.primary_campus_name ?? 'no campus'}`} onClose={onClose}
      footer={<>
        {t.phone && <Button asChild variant="outline" className="mr-auto"><a href={`tel:${t.phone}`}><Phone />{formatPhoneLocal(t.phone)}</a></Button>}
        {isAdmin ? <Button onClick={() => setEditing(true)}>Edit</Button> : <Button variant="outline" onClick={onClose}>Close</Button>}
      </>}>
      <SmallFigures figures={[
        { label: 'Active', value: t.active },
        { label: 'Overdue', value: overdue, bad: overdue > 0 },
        { label: 'On time', value: roundPct(standing?.resolution_sla_pct) },
        { label: 'Rating', value: formatRating(standing?.rating_avg) },
      ]} />
      <PopupSection title="Jobs now"><JobRows jobs={now.tickets} give={canAssign} empty={now.loading ? 'Loading…' : 'Free to take a job.'} /></PopupSection>
      <PopupSection title="Finished lately">
        <BoxedRows>
          {done.tickets.map((j) => <PanelRow key={j.id} title={j.service_item} sub={placeOf(j)} right={j.resolved_at ? lately(j.resolved_at) : undefined} />)}
          {done.tickets.length === 0 && <PanelEmpty>{done.loading ? 'Loading…' : 'Nothing in 30 days.'}</PanelEmpty>}
        </BoxedRows>
      </PopupSection>
    </Popup>
  );
}
