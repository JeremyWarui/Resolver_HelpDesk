import type { ReactNode } from 'react';
import { Popup, PopupActions } from '@/components/layout/Popup';

/** Asks before something that is hard to take back. */
export function ConfirmDialog({ title, children, confirm, busy, onConfirm, onClose }: {
  title: string;
  children: ReactNode;
  confirm: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Popup shape="small" title={title} onClose={onClose} onSubmit={onConfirm} footer={<PopupActions onCancel={onClose} submit={confirm} busy={busy} danger />}>
      <p>{children}</p>
    </Popup>
  );
}
