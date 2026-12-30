import { useState } from 'react';
import { FileText, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { downloadReport, type ReportFormat } from '@/lib/api/analytics';
import { REPORT_ROLES } from '@/constants/analytics';
import type { ReportParams, UserRole } from '@/types';

const FORMATS: { format: ReportFormat; label: string }[] = [
  { format: 'xlsx', label: 'Excel' },
  { format: 'pdf', label: 'PDF' },
];

/** Downloads the role's report for the period on screen, as Excel or PDF. */
export default function ReportDownloads({ role, params }: { role: UserRole; params: ReportParams }) {
  const [busy, setBusy] = useState<ReportFormat | null>(null);
  if (!REPORT_ROLES.includes(role)) return null;

  async function download(format: ReportFormat) {
    setBusy(format);
    try {
      await downloadReport(format, params);
    } catch {
      toast.error('The report could not be downloaded. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {FORMATS.map(({ format, label }) => (
        <Button key={format} variant="outline" className="h-8 gap-1.5 px-3 text-ui font-semibold" disabled={busy !== null}
          onClick={() => download(format)} aria-label={`Download ${label} report`}>
          {busy === format ? <Loader2 className="size-3.5 animate-spin" /> : <FileText className="size-3.5" />}
          {label}
        </Button>
      ))}
    </div>
  );
}
