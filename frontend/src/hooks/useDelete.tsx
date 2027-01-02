import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/shared/feedback/ConfirmDialog';
import { useSave } from '@/hooks/useSave';

/** A form's Delete button, and the question that takes the form's place once it is pressed. */
export function useDelete({ name, run, failed, after }: { name: string; run: () => Promise<unknown>; failed: string; after: () => void }) {
  const [asking, setAsking] = useState(false);
  const { save, busy } = useSave();
  const remove = async () => { if (await save(run, { done: `${name} deleted.`, failed })) after(); else setAsking(false); };
  return {
    button: <Button type="button" variant="outline" className="text-pill-critical" onClick={() => setAsking(true)}>Delete</Button>,
    confirm: asking && <ConfirmDialog title={`Delete ${name}?`} confirm="Delete" busy={busy} onConfirm={remove} onClose={() => setAsking(false)}>It is deleted for good.</ConfirmDialog>,
  };
}
