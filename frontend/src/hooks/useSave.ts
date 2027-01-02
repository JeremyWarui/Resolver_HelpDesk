import { useState } from 'react';
import { toast } from 'sonner';
import { handleDRFError } from '@/utils/handleDRFError';

/** Runs a form's save: says what happened, and answers whether it went through. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  async function save(run: () => Promise<unknown>, { done, failed }: { done: string; failed: string }): Promise<boolean> {
    setBusy(true);
    try {
      await run();
      toast.success(done);
      return true;
    } catch (error) {
      handleDRFError(error, failed);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { save, busy };
}
