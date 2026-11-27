import { useState } from 'react';
import { FileText, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { downloadReport, type ReportFormat } from '@/lib/api/analytics';
import { REPORT_ROLES } from '@/constants/analytics';
import type { ReportParams, UserRole } from '@/types';

const LABELS: Record<ReportFormat, string> = { xlsx: 'Excel', pdf: 'PDF' };

/** The report's download buttons, for the period and campus the page is showing. */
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
      {(['xlsx', 'pdf'] as const).map((format) => {
        const text = LABELS[format];
        return (
          <Button key={format} variant="outline" className="h-8 gap-1.5 px-3 text-ui font-semibold" disabled={busy !== null}
            onClick={() => download(format)} aria-label={`Download ${text} report`}>
            {busy === format ? <Loader2 className="size-3.5 animate-spin" /> : <FileText className="size-3.5" />}
            {text}
          </Button>
        );
      })}
    </div>
  );
}
