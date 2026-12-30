import { toast } from 'sonner';

/** Every message in a DRF error body, in order; empty when the body has none. */
export function drfMessages(error: unknown): string[] {
  const data = (error as { response?: { data?: Record<string, unknown> } })?.response?.data;
  if (!data || typeof data !== 'object') return [];
  return Object.values(data)
    .map((val) => (Array.isArray(val) ? val.join(' ') : String(val)))
    .filter(Boolean);
}

/** Shows the server's error messages in one toast, or `fallback` when it sent none. */
export function handleDRFError(error: unknown, fallback: string): void {
  toast.error(drfMessages(error).join(' ') || fallback);
}
