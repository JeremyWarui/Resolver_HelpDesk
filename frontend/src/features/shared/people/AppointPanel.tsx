import { useState } from 'react';
import { Popup, PopupActions } from '@/components/layout/Popup';
import { FormError, PickField } from '@/components/shared/forms/Field';
import { ROLE_SHORT } from '@/constants/roles';
import { useSave } from '@/hooks/useSave';
import { accountOf, useAccounts, useUsers } from '@/hooks/useUsers';

/** Puts someone at a campus into its empty post. */
export function AppointPanel({ role, campus, onClose }: { role: 'hos' | 'hod'; campus: { id: number; name: string }; onClose: () => void }) {
  const people = (useUsers().data ?? []).filter((u) => u.is_active && u.home_campus_id === campus.id && (u.role === 'user' || u.role === 'technician'));
  const { write } = useAccounts();
  const { save, busy } = useSave();
  const [id, setId] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function submit() {
    const person = people.find((u) => String(u.id) === id);
    if (!person) return setError('Choose a person.');
    if (await save(() => write(person, { ...accountOf(person), role }), { done: `${person.full_name} is now the ${ROLE_SHORT[role]} at ${campus.name}.`, failed: 'The post was not filled.' })) onClose();
  }

  return (
    <Popup title={`Appoint the ${ROLE_SHORT[role]}`} sub={campus.name} onClose={onClose} onSubmit={submit} footer={<PopupActions onCancel={onClose} submit="Appoint" busy={busy} />}>
      <PickField label="Person" value={id} onChange={(v) => { setId(v); setError(''); }}
        options={people.map((u) => ({ id: u.id, name: `${u.full_name}, ${ROLE_SHORT[u.role].toLowerCase()}` }))} />
      <FormError>{error}</FormError>
    </Popup>
  );
}
