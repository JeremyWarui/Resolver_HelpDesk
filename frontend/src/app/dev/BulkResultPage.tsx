import { DataTable } from '@/components/shared/data/DataTable';
import type { BulkResult } from '@/types';

/** The R6 result: three of four jobs assigned, one taken by someone else first. */
const RESULT: BulkResult = {
  assignee: { id: 7, full_name: 'Esther Wairimu' },
  jobs: [
    { id: 4201, ticket_no: 'JC-NRB-00042/1', ok: true },
    { id: 4202, ticket_no: 'JC-NRB-00042/2', ok: true },
    { id: 4203, ticket_no: 'JC-NRB-00042/3', ok: false, holder: { id: 9, full_name: 'Kevin Barasa' }, reason: 'Kevin Barasa took it a minute ago.' },
    { id: 4204, ticket_no: 'JC-NRB-00042/4', ok: true },
  ],
  undo_token: 'design-preview',
  undo_seconds: 8,
};

/** A bulk action's result over the jobs it touched: the page the R6 visual spec compares. Registered in development only. */
export default function BulkResultPage() {
  return (
    <div className="flex flex-col gap-3.5 px-5 py-4">
      <p className="text-ui text-text-muted">Right after a bulk action. The rows that changed are tinted for a few seconds.</p>
      <DataTable view="bulkResult" initialResult={RESULT} empty={{ title: 'No jobs', body: 'The jobs a bulk action touched show here.' }} />
    </div>
  );
}
