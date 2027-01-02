import {
  Building2, CalendarCheck, Check, Clock, Info, Inbox, Pause, Repeat2, Star, Timer, UserPlus, Wrench, type LucideIcon,
} from 'lucide-react';
import type { Tone } from '@/constants/colors';

/** Each figure's icon and colour, by its label, so it looks the same wherever it shows. */
export const FIGURE_LOOK = {
  'Unassigned': [UserPlus, 'blue'],
  'Waiting for a technician': [UserPlus, 'blue'],
  'With a technician': [Wrench, 'teal'],
  'Overdue': [Clock, 'red'],
  'Open and overdue': [Clock, 'red'],
  'Resolved late': [Clock, 'red'],
  'Raised': [Inbox, 'blue'],
  'Resolved': [Check, 'green'],
  'Fixed in 30 days': [Check, 'green'],
  'On time': [CalendarCheck, 'green'],
  'Resolved on time': [CalendarCheck, 'green'],
  'On hold': [Pause, 'violet'],
  'On hold now': [Pause, 'violet'],
  'Time to fix': [Timer, 'violet'],
  'Rating': [Star, 'gold'],
  'Jobs rated': [Check, 'green'],
  'Waiting for a rating': [Clock, 'amber'],
  'Low ratings': [Info, 'red'],
  'Buildings with repeats': [Repeat2, 'amber'],
  'Busiest building': [Building2, 'blue'],
  'Most reported': [Wrench, 'violet'],
} satisfies Record<string, [LucideIcon, Tone]>;

export type FigureLabel = keyof typeof FIGURE_LOOK;
