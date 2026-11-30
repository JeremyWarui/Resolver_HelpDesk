import apiClient from './client';
import type { AnalyticsEnvelope, AnalyticsParams, CoverEnvelope, DashboardEnvelope, DashboardParams, ReportParams, HotspotsEnvelope, OverviewEnvelope, OverviewParams, QualityEnvelope, QualityParams } from '@/types';

/** Every figure the system reports, in one call. Scope comes from the JWT. */
export async function getAnalytics(params?: AnalyticsParams): Promise<AnalyticsEnvelope> {
  const { data } = await apiClient.get<AnalyticsEnvelope>('/analytics/', { params });
  return data;
}

/** The Reports page of the manager, HOD or HOS, every section of it. */
export async function getOverview(params: OverviewParams): Promise<OverviewEnvelope> {
  const { data } = await apiClient.get<OverviewEnvelope>('/analytics/overview/', { params });
  return data;
}

/** Service quality for the admin and manager (M1), narrowed to a campus and a trade when given. */
export async function getQuality(params: QualityParams): Promise<QualityEnvelope> {
  const { data } = await apiClient.get<QualityEnvelope>('/analytics/quality/', { params });
  return data;
}

/** Facilities and recurring issues for the admin and manager (M2), narrowed as Service quality is. */
export async function getHotspots(params: QualityParams): Promise<HotspotsEnvelope> {
  const { data } = await apiClient.get<HotspotsEnvelope>('/analytics/hotspots/', { params });
  return data;
}

/** The dashboard of the admin, manager, HOD or HOS: right now and this week, the chart over its own period. */
export async function getDashboard(params: DashboardParams): Promise<DashboardEnvelope> {
  const { data } = await apiClient.get<DashboardEnvelope>('/analytics/dashboard/', {
    params: { trend_days: params.trend_days },
  });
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

/** Fetch a report file and hand it to the browser to save. Same scope and
 *  window as `getAnalytics`, narrowed to `campus` (and, for management, `trade`)
 *  when given; the server names the file. */
export async function downloadReport(format: ReportFormat, params?: ReportParams, kind: ReportKind = 'report'): Promise<void> {
  const path = kind === 'management' ? `/analytics/export/management/${format}/` : `/analytics/export/${format}/`;
  const response = await apiClient.get<Blob>(path, {
    params,
    responseType: 'blob',
  });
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
