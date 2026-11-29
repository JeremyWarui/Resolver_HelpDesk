import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { Camera, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { FilterPills } from '@/components/shared/data/FilterPills';
import { DialogActions } from '@/components/shared/forms/DialogActions';
import { useSendSystemFeedback } from '@/hooks/useSystemFeedback';
import { useIsPhone } from '@/hooks/useIsPhone';
import { handleDRFError } from '@/utils/handleDRFError';
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_MESSAGE_MAX as MESSAGE_MAX,
  FEEDBACK_MESSAGE_MIN as MESSAGE_MIN,
} from '@/constants/systemFeedback';
import type { SystemFeedbackCategory } from '@/types';

/** Feedback about Resolver itself (N7), sent to the admin with the page it came from, what it was sent on, and a screenshot if one is added. */
export function SendFeedbackDialog({ open, onOpenChange }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { pathname } = useLocation();
  const phone = useIsPhone();
  const send = useSendSystemFeedback();
  const [category, setCategory] = useState<SystemFeedbackCategory>('idea');
  const [message, setMessage] = useState('');
  const [screenshot, setScreenshotFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const setScreenshot = (file: File | null) => {
    if (preview) URL.revokeObjectURL(preview);
    setPreview(file ? URL.createObjectURL(file) : null);
    setScreenshotFile(file);
  };
  const trimmed = message.trim();

  const close = () => {
    onOpenChange(false);
    setMessage('');
    setCategory('idea');
    setScreenshot(null);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    send.mutate(
      { category, message: trimmed, page: pathname, device: phone ? 'phone' : 'computer', screenshot },
      {
        onSuccess: () => {
          toast.success('Thank you. Your feedback was sent.');
          close();
        },
        onError: (error) => handleDRFError(error, { fallbackMessage: 'Could not send your feedback' }),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent showCloseButton={false} className="gap-0 overflow-hidden border-0 p-0 shadow-dialog sm:max-w-130 sm:rounded-panel">
        <div className="flex items-center gap-3 border-b border-divider px-6 py-4.5">
          <div className="flex flex-1 flex-col gap-1">
            <DialogTitle className="text-xl leading-natural font-extrabold tracking-[-0.02em]">Send feedback</DialogTitle>
            <DialogDescription className="text-ui text-text-muted">About Resolver itself. To report a fault, use New request.</DialogDescription>
          </div>
          <Button variant="ghost" size="icon" className="size-8" aria-label="Close" onClick={close}><X className="size-4.5" /></Button>
        </div>

        <form onSubmit={submit}>
          <div className="flex flex-col gap-3.5 px-6 py-4.5">
            <div className="flex flex-col gap-2">
              <span className="text-detail font-semibold">What is it?</span>
              <FilterPills
                className="[&>button]:h-9"
                active={category}
                onChange={(key) => setCategory(key as SystemFeedbackCategory)}
                pills={FEEDBACK_CATEGORIES.map(({ key, label }) => ({ key, label }))}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="feedback-message" className="text-detail font-semibold">Tell us</label>
              <Textarea id="feedback-message" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={MESSAGE_MAX} rows={5}
                className="min-h-30 resize-none rounded-lg border-control-border px-3 py-2.5 text-ui leading-normal shadow-none md:text-ui" />
            </div>
            <div className="flex items-center gap-2.5">
              <label className="relative box-content inline-flex h-14 w-21 shrink-0 cursor-pointer flex-col items-center justify-center gap-0.5 overflow-hidden rounded-md border border-dashed border-control-border text-micro font-semibold text-text-muted hover:bg-subtle">
                {preview ? (
                  <img src={preview} alt="Your screenshot" className="absolute inset-0 size-full object-cover" />
                ) : (
                  <><Camera className="size-4" aria-hidden />Screenshot</>
                )}
                <input type="file" accept="image/png,image/jpeg" hidden aria-label="Screenshot"
                  onChange={(e) => { setScreenshot(e.target.files?.[0] ?? null); e.target.value = ''; }} />
              </label>
              {screenshot ? (
                <Button type="button" variant="ghost" className="h-7.5 text-text-muted" onClick={() => setScreenshot(null)}>Remove the screenshot</Button>
              ) : (
                <span className="text-xs text-text-muted">Optional. The page you were on is attached for you.</span>
              )}
            </div>
          </div>
          <div className="border-t border-divider px-6 py-3.5">
            <DialogActions onCancel={close} pending={send.isPending} pendingLabel="Sending…" submitLabel="Send" disabled={trimmed.length < MESSAGE_MIN} />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
