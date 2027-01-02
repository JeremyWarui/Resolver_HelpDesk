import apiClient, { rows } from './client';
import type { CodeRef, ServiceItem, Trade } from '@/types';
import type { FacilityTypeValue } from '@/constants/catalogue';

export type CatalogItem = Pick<ServiceItem, 'id' | 'name' | 'item' | 'shown_in' | 'asks_description'>;

export type CatalogTrade = Pick<Trade, 'id' | 'name' | 'code'> & { items: CatalogItem[] };

/** Every facility type, for the facility form's type field. */
export async function getFacilityTypes(): Promise<CodeRef[]> {
  const { data } = await apiClient.get('/facility-types/');
  return rows<CodeRef>(data);
}

/** How many jobs were raised on each problem at one facility, by the problem's id. */
export async function getCatalogCounts(facilityId: number): Promise<Record<string, number>> {
  const { data } = await apiClient.get<Record<string, number>>('/catalog/counts/', { params: { facility: facilityId } });
  return data;
}

/** Every active trade with its active problems, for the New Ticket form. */
export async function getCatalog(): Promise<CatalogTrade[]> {
  const { data } = await apiClient.get('/catalog/');
  return rows<CatalogTrade>(data);
}

/** Every trade with its whole catalogue, retired problems included. */
export async function getTrades(): Promise<Trade[]> {
  const { data } = await apiClient.get('/trades/');
  return rows<Trade>(data);
}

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

/** A problem as the side form saves it; `shown_in` is its item's, written in the same save. */
interface ProblemInput {
  name: string;
  item_id: number;
  shown_in?: FacilityTypeValue[];
  is_active: boolean;
  default_priority: number | null;
}

export async function createServiceItem(payload: ProblemInput): Promise<void> {
  await apiClient.post('/service-items/', payload);
}

export async function updateServiceItem(id: number, payload: Partial<ProblemInput>): Promise<void> {
  await apiClient.patch(`/service-items/${id}/`, payload);
}

export async function deleteServiceItem(id: number): Promise<void> {
  await apiClient.delete(`/service-items/${id}/`);
}
