// What system feedback can be: the pop-up that sends it and the admin page that reads it both draw from here.

import type { SystemFeedbackCategory, SystemFeedbackEntry, SystemFeedbackStatus } from '@/types';

/** In the order they are offered. Matches `SystemFeedback.CATEGORIES` in `notifications/models.py`. */
export const FEEDBACK_KINDS: { id: SystemFeedbackCategory; name: string }[] = [
  { id: 'idea', name: 'Idea' },
  { id: 'problem', name: 'Problem' },
  { id: 'praise', name: 'Praise' },
  { id: 'question', name: 'Question' },
];

export const kindOf = (e: Pick<SystemFeedbackEntry, 'category'>) => FEEDBACK_KINDS.find((k) => k.id === e.category)?.name ?? e.category;

/** Mirrors `SystemFeedback.STATUSES`. */
export const FEEDBACK_STATUS: Record<SystemFeedbackStatus, string> = { new: 'New', answered: 'Answered', closed: 'Closed' };

/** Mirrors `SystemFeedback.MESSAGE_MAX` and the serializer's `MESSAGE_MIN`. */
export const FEEDBACK_MESSAGE_MAX = 2000;
export const FEEDBACK_MESSAGE_MIN = 5;
