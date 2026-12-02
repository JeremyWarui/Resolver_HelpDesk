import { useState } from 'react';
import { ChevronDown, FileText, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { downloadReport, type ReportFormat, type ReportKind } from '@/lib/api/analytics';
import { REPORT_ROLES, REPORT_TABS } from '@/constants/analytics';
import type { ReportParams, UserRole } from '@/types';

const FORMATS: ReportFormat[] = ['xlsx', 'pdf'];

/** Each download in the admin and manager's menu: Service quality's two files, then the quarterly report's. */
const MENU: { kind: ReportKind; heading: string; labels: Record<ReportFormat, string> }[] = [
  { kind: 'management', heading: 'Service quality', labels: { xlsx: 'Excel', pdf: 'PDF for management' } },
  { kind: 'report', heading: 'Quarterly report', labels: { xlsx: 'Excel', pdf: 'PDF' } },
];

/**
 * The report downloads for the period and campus the page is showing. The admin and manager pick from a menu
 * holding Service quality's files and the quarterly report's; every other role has its report's two buttons.
 */
export default function ReportDownloads({ role, params, trade }: {
  role: UserRole;
  params: ReportParams;
  /** Service quality's trade; the quarterly report covers every trade. */
  trade?: number;
}) {
  const [busy, setBusy] = useState<ReportFormat | null>(null);
  if (!REPORT_ROLES.includes(role)) return null;

  async function download(format: ReportFormat, kind: ReportKind = 'report') {
    setBusy(format);
    try {
      await downloadReport(format, kind === 'management' ? { ...params, trade } : params, kind);
    } catch {
      toast.error('The report could not be downloaded. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  if (REPORT_TABS[role]) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="h-8 gap-1.5 px-3 text-ui font-semibold" disabled={busy !== null}>
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <FileText className="size-3.5" />}
            Download <ChevronDown className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {MENU.map(({ kind, heading, labels }, i) => [
            i > 0 && <DropdownMenuSeparator key={`sep-${kind}`} />,
            <DropdownMenuLabel key={`label-${kind}`} className="text-xs text-muted-foreground">{heading}</DropdownMenuLabel>,
            ...FORMATS.map((format) => (
              <DropdownMenuItem key={`${kind}-${format}`} onClick={() => download(format, kind)} aria-label={`${heading}, ${labels[format]}`}>
                {labels[format]}
              </DropdownMenuItem>
            )),
          ])}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {FORMATS.map((format) => {
        const text = MENU[1].labels[format];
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
