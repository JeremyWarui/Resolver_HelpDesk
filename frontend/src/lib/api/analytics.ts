import apiClient from './client';
import type { AnalyticsEnvelope, AnalyticsParams, CoverEnvelope, DashboardEnvelope, DashboardParams, ReportParams, HotspotsEnvelope, OverviewEnvelope, OverviewParams, QualityEnvelope, QualityParams } from '@/types';

/** The totals, trend and breakdown for a period. The server decides what the caller covers. */
export async function getAnalytics(params?: AnalyticsParams): Promise<AnalyticsEnvelope> {
  const { data } = await apiClient.get<AnalyticsEnvelope>('/analytics/', { params });
  return data;
}

/** The overview report: the HOD's and HOS's Reports page, and the admin's and manager's Overview tab. */
export async function getOverview(params: OverviewParams): Promise<OverviewEnvelope> {
  const { data } = await apiClient.get<OverviewEnvelope>('/analytics/overview/', { params });
  return data;
}

/** The admin's and manager's Service quality report. */
export async function getQuality(params: QualityParams): Promise<QualityEnvelope> {
  const { data } = await apiClient.get<QualityEnvelope>('/analytics/quality/', { params });
  return data;
}

/** The admin's and manager's Facilities and recurring issues report. */
export async function getHotspots(params: QualityParams): Promise<HotspotsEnvelope> {
  const { data } = await apiClient.get<HotspotsEnvelope>('/analytics/hotspots/', { params });
  return data;
}

/** The dashboard: work right now, this week's figures, and the chart over its own period. */
export async function getDashboard(params: DashboardParams): Promise<DashboardEnvelope> {
  const { data } = await apiClient.get<DashboardEnvelope>('/analytics/dashboard/', { params });
  return data;
}

/** Technicians per (campus, trade) over the caller's campuses, and the gaps. */
export async function getCover(): Promise<CoverEnvelope> {
  const { data } = await apiClient.get<CoverEnvelope>('/analytics/cover/');
  return data;
}

export type ReportFormat = 'xlsx' | 'pdf';

/** Which report a download is: the role's own, or Service quality for management. */
export type ReportKind = 'report' | 'management';

/** Fetches a report file and has the browser save it under the name the server gives. */
export async function downloadReport(format: ReportFormat, params?: ReportParams, kind: ReportKind = 'report'): Promise<void> {
  const path = kind === 'management' ? `/analytics/export/management/${format}/` : `/analytics/export/${format}/`;
  const response = await apiClient.get<Blob>(path, { params, responseType: 'blob' });
  const disposition = String(response.headers['content-disposition'] ?? '');
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? `helpdesk-report.${format}`;

  const url = URL.createObjectURL(response.data);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // After the browser has started the download; revoking at once can cancel it.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
