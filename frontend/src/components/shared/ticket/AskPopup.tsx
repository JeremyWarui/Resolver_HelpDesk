import { useId, useState } from 'react';
import { Popup, PopupActions } from '@/components/layout/Popup';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useTicketFilterOptions } from '@/hooks/tickets/useTickets';

/** What a move on a job asks before it is made. */
export interface Ask {
  title: string;
  /** The heading over the words. */
  label: string;
  placeholder?: string;
  submit: string;
  /** Who reads the words. */
  seenBy?: string;
  /** Also asks what the job waits for, and then the words may be left out. */
  hold?: boolean;
  /** The words may be left out. */
  optional?: boolean;
  danger?: boolean;
}

/** A small dialog that asks for a few words, and for a hold its reason. `onSend` answers whether it went through. */
export function AskPopup({ ask, sub, onSend, onClose }: {
  ask: Ask;
  /** The job or jobs it is about. */
  sub: string;
  onSend: (words: string, reason: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [words, setWords] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const { pendingReasons } = useTicketFilterOptions(!!ask.hold);
  const id = useId();
  const ready = ask.hold ? reason !== '' : ask.optional || words.trim().length >= 3;

  const send = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const sent = await onSend(words.trim(), reason);
    setBusy(false);
    if (sent) onClose();
  };

  return (
    <Popup shape="small" title={ask.title} sub={sub} onClose={onClose} onSubmit={send}
      footer={<PopupActions onCancel={onClose} submit={ask.submit} busy={busy} disabled={!ready} danger={ask.danger} />}>
      {ask.hold && (
        <div>
          <Label htmlFor={`${id}-reason`}>What is it waiting for?</Label>
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger id={`${id}-reason`} className="w-full"><SelectValue placeholder="Choose" /></SelectTrigger>
            <SelectContent>{pendingReasons.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      )}
      <div>
        <Label htmlFor={`${id}-words`}>{ask.label}</Label>
        <Textarea id={`${id}-words`} rows={3} value={words} placeholder={ask.placeholder} onChange={(e) => setWords(e.target.value)} />
        {ask.seenBy && <p className="mt-1.5 text-sm text-text-muted">{ask.seenBy}</p>}
      </div>
    </Popup>
  );
}
