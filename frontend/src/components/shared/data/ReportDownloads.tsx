import { useState } from 'react';
import { FileText, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { downloadReport, type ReportFormat, type ReportKind } from '@/lib/api/analytics';
import { REPORT_ROLES } from '@/constants/analytics';
import type { ReportParams, UserRole } from '@/types';

const LABELS: Record<ReportKind, Record<ReportFormat, string>> = {
  report: { xlsx: 'Excel', pdf: 'PDF' },
  management: { xlsx: 'Excel', pdf: 'PDF for management' },
};

/** The report's download buttons, for the period and campus the page is showing; `kind` picks Service quality's. */
export default function ReportDownloads({ role, params, kind = 'report' }: { role: UserRole; params: ReportParams; kind?: ReportKind }) {
  const [busy, setBusy] = useState<ReportFormat | null>(null);
  if (!REPORT_ROLES.includes(role)) return null;

  async function download(format: ReportFormat) {
    setBusy(format);
    try {
      await downloadReport(format, params, kind);
    } catch {
      toast.error('The report could not be downloaded. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {(['xlsx', 'pdf'] as const).map((format) => {
        const text = LABELS[kind][format];
        return (
          <Button key={format} variant="outline" className="h-8 gap-1.5 px-3 text-ui font-semibold" disabled={busy !== null}
            onClick={() => download(format)} aria-label={kind === 'report' ? `Download ${text} report` : `Download the ${text}`}>
            {busy === format ? <Loader2 className="size-3.5 animate-spin" /> : <FileText className="size-3.5" />}
            {text}
          </Button>
        );
      })}
    </div>
  );
}
