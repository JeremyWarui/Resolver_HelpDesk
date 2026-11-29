// What system feedback can be, said once: the dialog that sends it and the
// admin page that reads it both draw from here.

import type { SystemFeedbackCategory, SystemFeedbackStatus } from '@/types';

/** Mirrors `SystemFeedback.CATEGORIES` in `apps/system_feedback/models.py`, in the dialog's order. */
export const FEEDBACK_CATEGORIES: {
  key: SystemFeedbackCategory;
  label: string;
  /** The inbox's pill. */
  tint: string;
}[] = [
  { key: 'idea', label: 'Idea', tint: 'bg-pill-open-bg text-pill-open' },
  { key: 'problem', label: 'Problem', tint: 'bg-pill-overdue-bg text-pill-overdue' },
  { key: 'praise', label: 'Praise', tint: 'bg-pill-resolved-bg text-pill-resolved' },
  { key: 'question', label: 'Question', tint: 'bg-pill-progress-bg text-pill-progress' },
];

/** Mirrors `SystemFeedback.STATUSES`. */
export const FEEDBACK_STATUS: Record<SystemFeedbackStatus, string> = { new: 'New', answered: 'Answered', closed: 'Closed' };

/** Mirrors `SystemFeedback.MESSAGE_MAX` and the serializer's `MESSAGE_MIN`. */
export const FEEDBACK_MESSAGE_MAX = 2000;
export const FEEDBACK_MESSAGE_MIN = 5;
