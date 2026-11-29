import { FIELD } from '@/components/shared/forms/field';
import { cn } from '@/lib/utils';

/** A signed-out form's input, a size taller than a form's elsewhere; its label; and its full-width button. */
export const AUTH_FIELD = cn(FIELD, 'h-10.5');
export const AUTH_LABEL = 'text-detail font-semibold text-text';
export const AUTH_BUTTON = 'h-11 w-full text-sm';
