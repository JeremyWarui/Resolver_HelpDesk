import apiClient, { rows } from './client';
import type { CodeRef, ServiceItem, Trade } from '@/types';
import type { FacilityTypeValue } from '@/constants/catalogue';

// ── Catalogue tree ───────────────────────────────────────────────────────────
//
// `GET /catalog/` returns the active trades with their active service items nested.
// It takes no campus: all five trades run at every campus, so there is nothing
// for a campus to narrow.

export type CatalogItem = Pick<ServiceItem, 'id' | 'name' | 'item' | 'shown_in' | 'urgent' | 'asks_description'>;

export type CatalogTrade = Pick<Trade, 'id' | 'name' | 'code'> & { items: CatalogItem[] };

/** Every facility type, for the facility form's type field. */
export async function getFacilityTypes(): Promise<CodeRef[]> {
  const { data } = await apiClient.get('/facility-types/');
  return rows<CodeRef>(data);
}

/** How many jobs were raised on each problem at one facility, by the problem's id: the sheet offers the most reported first. */
export async function getCatalogCounts(facilityId: number): Promise<Record<string, number>> {
  const { data } = await apiClient.get<Record<string, number>>('/catalog/counts/', { params: { facility: facilityId } });
  return data;
}

export async function getCatalog(): Promise<CatalogTrade[]> {
  const { data } = await apiClient.get('/catalog/');
  return rows<CatalogTrade>(data);
}

// ── Read ──────────────────────────────────────────────────────────────────────

export const getTrades = () => apiClient.get<Trade[]>(`/trades/`);

// ── The catalogue's import ─────────────────────────────────────────────────

/** What an import did. */
interface CatalogueImport { items_added: number; problems_added: number; problems_updated: number; problems_matched: number; dropped: number; retired: number }

/** The maintenance team's CSV, imported all or nothing. */
export async function importCatalogue(file: File): Promise<CatalogueImport> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await apiClient.post<CatalogueImport>('/catalogue/import/', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

// ── Problems ──────────────────────────────────────────────────────────────────

/** A problem as the side form saves it; `shown_in` is its item's, written in the same save. */
interface ProblemInput {
  name: string;
  item_id: number;
  shown_in?: FacilityTypeValue[];
  is_active: boolean;
  urgent: boolean;
  default_priority: number | null;
}

export const createServiceItem = (data: ProblemInput) => apiClient.post<ServiceItem>(`/service-items/`, data);

export const updateServiceItem = (id: number, data: ProblemInput) =>
  apiClient.patch<ServiceItem>(`/service-items/${id}/`, data);

export const deleteServiceItem = (id: number) =>
  apiClient.delete(`/service-items/${id}/`);
