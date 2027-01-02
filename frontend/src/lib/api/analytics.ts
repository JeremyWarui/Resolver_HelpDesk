import apiClient from './client';
import type { DashboardEnvelope, Gap, HotspotsEnvelope, OverviewEnvelope, ReportParams, StandingBy, StandingRow } from '@/types';

/** A report over a period: the Overview and Service quality tabs, and a technician's own. */
export async function getOverview(params: ReportParams): Promise<OverviewEnvelope> {
  const { data } = await apiClient.get<OverviewEnvelope>('/analytics/overview/', { params });
  return data;
}

/** The admin's and manager's Buildings and repeats tab. */
export async function getHotspots(params: ReportParams): Promise<HotspotsEnvelope> {
  const { data } = await apiClient.get<HotspotsEnvelope>('/analytics/hotspots/', { params });
  return data;
}

/** The dashboard of the admin, manager, HOD and HOS. */
export async function getDashboard(): Promise<DashboardEnvelope> {
  const { data } = await apiClient.get<DashboardEnvelope>('/analytics/dashboard/');
  return data;
}

/** How each campus, section, technician, building, issue or priority stands: open work now, and the last 30 days. */
export async function getStanding(by: StandingBy, facility?: number): Promise<StandingRow[]> {
  const { data } = await apiClient.get<StandingRow[]>('/analytics/standing/', { params: { by, facility } });
  return data;
}

/** The sections with no technician, by campus. */
export async function getGaps(): Promise<Gap[]> {
  const { data } = await apiClient.get<Gap[]>('/analytics/gaps/');
  return data;
}

export type ReportFormat = 'xlsx' | 'pdf';

/** Fetches a report file and has the browser save it under the name the server gives. */
export async function downloadReport(format: ReportFormat, params?: ReportParams): Promise<void> {
  const response = await apiClient.get<Blob>(`/analytics/export/${format}/`, { params, responseType: 'blob' });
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
