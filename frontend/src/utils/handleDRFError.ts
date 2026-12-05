import { toast } from 'sonner';

/** Every message in a DRF error body, in order; empty when the body has none. */
export function drfMessages(error: unknown): string[] {
  const data = (error as { response?: { data?: Record<string, unknown> } })?.response?.data;
  if (!data || typeof data !== 'object') return [];
  return Object.values(data)
    .map((val) => (Array.isArray(val) ? val.join(' ') : String(val)))
    .filter(Boolean);
}

/** Toasts every message in a DRF error body, or fallback when it has none. */
export function handleDRFError(error: unknown, fallback: string): void {
  const messages = drfMessages(error);
  if (messages.length === 0) toast.error(fallback);
  else messages.forEach((message) => toast.error(message));
}
