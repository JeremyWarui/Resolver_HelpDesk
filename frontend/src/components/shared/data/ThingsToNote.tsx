import { Panel, PanelEmpty, PanelRow } from '@/components/shared/data/Panel';
import { NOTE_PAGE } from '@/constants/analytics';
import { sectionHref } from '@/constants/roleNav';
import { useRole } from '@/lib/auth/permissions';
import type { DashboardNote } from '@/types';

/** What most needs looking at, each leading to the page that shows it. */
export function ThingsToNote({ notes }: { notes: DashboardNote[] }) {
  const role = useRole() ?? 'hos';
  return (
    <Panel title="Things to Note">
      {notes.map((n) => <PanelRow key={n.kind} title={n.title} sub={n.line} to={sectionHref(role, NOTE_PAGE[n.kind].section, NOTE_PAGE[n.kind].query(n))} />)}
      {notes.length === 0 && <PanelEmpty>Nothing needs your attention.</PanelEmpty>}
    </Panel>
  );
}
