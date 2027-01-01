import { toast } from 'sonner';

/** The messages in part of a DRF error body, however deep: a field's list, or an error object per row. */
const messagesIn = (part: unknown): string[] =>
  (part && typeof part === 'object' ? Object.values(part).flatMap(messagesIn) : part == null || part === '' ? [] : [String(part)]);

/** Every message in a DRF error body, in order; empty when the body has none. */
export function drfMessages(error: unknown): string[] {
  const data = (error as { response?: { data?: unknown } })?.response?.data;
  return data && typeof data === 'object' ? messagesIn(data) : [];
}

/** Shows the server's error messages in one toast, or `fallback` when it sent none. */
export function handleDRFError(error: unknown, fallback: string): void {
  toast.error(drfMessages(error).join(' ') || fallback);
}
