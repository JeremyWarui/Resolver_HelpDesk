import apiClient, { type Page } from './client';
import type { SystemFeedbackCategory, SystemFeedbackEntry, SystemFeedbackStatus } from '@/types';

/** Anyone signed in. `page` is where they were when they wrote it, `device` what they wrote it on. */
export async function sendSystemFeedback(payload: {
  category: SystemFeedbackCategory;
  message: string;
  page: string;
  device: 'phone' | 'computer';
  screenshot?: File | null;
}): Promise<void> {
  const { screenshot, ...fields } = payload;
  if (!screenshot) {
    await apiClient.post('/system-feedback/', fields);
    return;
  }
  const form = new FormData();
  Object.entries(fields).forEach(([key, value]) => form.append(key, value));
  form.append('screenshot', screenshot);
  await apiClient.post('/system-feedback/', form);
}

/** Admin only. `status` narrows the list; omitted, everything. */
export async function getSystemFeedback(params: {
  status?: SystemFeedbackStatus;
  page?: number;
  page_size?: number;
}): Promise<Page<SystemFeedbackEntry>> {
  const { data } = await apiClient.get<Page<SystemFeedbackEntry>>('/system-feedback/', { params });
  return data;
}

/** The admin's answer: a reply, which the sender is notified of, or closing it without one. */
export async function answerSystemFeedback(id: number, answer: { reply: string } | { status: 'closed' }): Promise<void> {
  await apiClient.patch(`/system-feedback/${id}/`, answer);
}
