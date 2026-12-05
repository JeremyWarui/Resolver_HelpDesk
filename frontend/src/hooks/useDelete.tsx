import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/shared/feedback/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { handleDRFError } from '@/utils/handleDRFError';

/** A setup form's Delete button and its confirm: runs `run`, says so, then `after`; a refusal toasts `failed`. */
export function useDelete({ name, description, failed, run, after }: {
  name: string;
  description: string;
  failed: string;
  run: () => Promise<unknown>;
  after: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const button = <Button type="button" variant="ghost" className="text-tone-red" onClick={() => setConfirming(true)}>Delete</Button>;
  const dialog = (
    <ConfirmDialog open={confirming} onOpenChange={setConfirming} title={`Delete ${name}?`}
      description={description} confirmLabel="Delete" variant="destructive" loading={busy}
      onConfirm={async () => {
        setBusy(true);
        try {
          await run();
          toast.success(`${name} deleted`);
          after();
        } catch (error) {
          handleDRFError(error, failed);
        } finally {
          setBusy(false);
          setConfirming(false);
        }
      }} />
  );
  return { button, dialog };
}
