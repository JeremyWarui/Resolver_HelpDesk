import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

const SHAPE = {
  'wide left': 'grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] @max-[980px]/page:grid-cols-[minmax(0,1fr)]',
  'wide right': 'grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)] @max-[980px]/page:grid-cols-[minmax(0,1fr)]',
  even: 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @max-[980px]/page:grid-cols-[minmax(0,1fr)]',
  jobs: 'grid-cols-[minmax(0,1fr)_346px] @max-[1030px]/page:grid-cols-[minmax(0,1fr)]',
} as const;

/** How tall the two sides stand: each its own height, both the taller one's, or the right as tall as the left and scrolling inside. */
const HEIGHT = {
  own: 'items-start',
  same: 'items-start @min-[981px]/page:items-stretch',
  'as left': 'items-start @min-[981px]/page:items-stretch @min-[981px]/page:[&>:last-child]:h-0 @min-[981px]/page:[&>:last-child]:min-h-full @min-[981px]/page:[&>:last-child]:overflow-y-auto @min-[981px]/page:[&>:last-child>:not(:first-child)]:grow',
} as const;

/** Two cards side by side, one over the other on a narrow page. */
export function Columns({ shape, height = 'own', children }: { shape: keyof typeof SHAPE; height?: keyof typeof HEIGHT; children: ReactNode }) {
  return <div className={cn('grid gap-3.5 max-sm:gap-3', SHAPE[shape], HEIGHT[height])}>{children}</div>;
}

/** Cards down one side of `Columns`. */
export const Stack = ({ children }: { children: ReactNode }) => <div className="flex min-w-0 flex-col gap-3.5 max-sm:gap-3">{children}</div>;
