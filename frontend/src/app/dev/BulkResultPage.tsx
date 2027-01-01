import { DataTable } from '@/components/shared/data/DataTable';
import type { BulkResult } from '@/types';

const assignee = { id: 7, full_name: 'Esther Wairimu' };
/** Three of four jobs assigned; someone else took one first. */
const RESULT: BulkResult = {
  jobs: [
    { id: 4201, ticket_no: 'JC-NRB-00042/1', ok: true, assignee },
    { id: 4202, ticket_no: 'JC-NRB-00042/2', ok: true, assignee },
    { id: 4203, ticket_no: 'JC-NRB-00042/3', ok: false, assignee, holder: { id: 9, full_name: 'Kevin Barasa' }, reason: 'Kevin Barasa took it a minute ago.' },
    { id: 4204, ticket_no: 'JC-NRB-00042/4', ok: true, assignee },
  ],
  undo_token: 'design-preview',
  undo_seconds: 8,
};

/** A bulk action's result, for its visual test. Left out of the build. */
export default function BulkResultPage() {
  return (
    <div className="pt-3.5">
      <p className="px-4 text-ui text-text-muted">Right after a bulk action. The rows that changed are tinted for a few seconds.</p>
      <DataTable view="bulkResult" initialResult={RESULT} empty={{ title: 'No jobs', body: 'The jobs a bulk action touched show here.' }} />
    </div>
  );
}
