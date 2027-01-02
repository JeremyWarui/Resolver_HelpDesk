import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Camera } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popup, PopupActions } from '@/components/layout/Popup';
import { ChipField, Fields, TextBox } from '@/components/shared/forms/Field';
import { FEEDBACK_KINDS, FEEDBACK_MESSAGE_MAX, FEEDBACK_MESSAGE_MIN } from '@/constants/systemFeedback';
import { useIsPhone } from '@/hooks/useIsPhone';
import { useSave } from '@/hooks/useSave';
import { useSendSystemFeedback } from '@/hooks/useSystemFeedback';
import type { SystemFeedbackCategory } from '@/types';

/** Tells the system admin something about Resolver itself, with the page it came from and a screenshot if one is added. */
export function SendFeedback({ onClose }: { onClose: () => void }) {
  const { pathname } = useLocation();
  const phone = useIsPhone();
  const { mutateAsync } = useSendSystemFeedback();
  const { save, busy } = useSave();
  const [category, setCategory] = useState<SystemFeedbackCategory>('idea');
  const [message, setMessage] = useState('');
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);

  const send = async () => {
    const sent = await save(() => mutateAsync({ category, message: message.trim(), page: pathname, device: phone ? 'phone' : 'computer', screenshot: shot?.file ?? null }), {
      done: 'Thank you. Your feedback was sent.', failed: 'Your feedback was not sent.',
    });
    if (sent) onClose();
  };

  return (
    <Popup title="Send feedback" sub="About Resolver itself. The system admin reads it." onClose={onClose} onSubmit={send}
      footer={<PopupActions onCancel={onClose} submit="Send" busy={busy} disabled={message.trim().length < FEEDBACK_MESSAGE_MIN} />}>
      <Fields>
        <ChipField label="What is it?" one options={FEEDBACK_KINDS} chosen={[category]} onChange={([kind]) => setCategory(kind)} />
        <TextBox label="Message" wide rows={5} maxLength={FEEDBACK_MESSAGE_MAX} value={message} onChange={setMessage} />
      </Fields>
      <div className="flex items-center gap-3">
        {shot && <img src={shot.url} alt="Your screenshot" className="h-14 w-21 rounded-md border border-control-border object-cover" />}
        <Button asChild variant="outline">
          <label className="cursor-pointer">
            <Camera aria-hidden />{shot ? 'Change the screenshot' : 'Add a screenshot'}
            <input type="file" accept="image/png,image/jpeg" className="sr-only"
              onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) setShot({ file, url: URL.createObjectURL(file) }); }} />
          </label>
        </Button>
        {shot && <Button type="button" variant="ghost" onClick={() => setShot(null)}>Remove</Button>}
      </div>
    </Popup>
  );
}
