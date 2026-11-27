// What system feedback can be, said once: the dialog that sends it and the
// admin page that reads it both draw from here.

import { Bug, Heart, Lightbulb, MessageCircle } from 'lucide-react';
import type { SystemFeedbackCategory } from '@/types';

/** Mirrors `SystemFeedback.CATEGORIES` in `apps/system_feedback/models.py`. */
export const FEEDBACK_CATEGORIES: {
  key: SystemFeedbackCategory;
  label: string;
  icon: React.ElementType;
  /** The admin page's chip. */
  tint: string;
}[] = [
  { key: 'problem', label: 'Problem', icon: Bug, tint: 'border-transparent bg-pill-overdue-bg text-pill-overdue' },
  { key: 'idea', label: 'Idea', icon: Lightbulb, tint: 'border-transparent bg-pill-progress-bg text-pill-progress' },
  { key: 'praise', label: 'Praise', icon: Heart, tint: 'border-transparent bg-pill-resolved-bg text-pill-resolved' },
  { key: 'other', label: 'Other', icon: MessageCircle, tint: 'border-transparent bg-pill-closed-bg text-pill-closed' },
];

/** Mirrors `SystemFeedback.MESSAGE_MAX` and the serializer's `MESSAGE_MIN`. */
export const FEEDBACK_MESSAGE_MAX = 2000;
export const FEEDBACK_MESSAGE_MIN = 5;
