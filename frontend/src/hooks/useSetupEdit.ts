import { useSearchParams } from 'react-router-dom';

/** The record open in the side form, held in the address: `?edit=<id>`, or `?edit=new` for a new one. */
export function useSetupEdit() {
  const [params, setParams] = useSearchParams();
  const edit = params.get('edit');
  const set = (value: string | null) => setParams((p) => {
    if (value == null) p.delete('edit');
    else p.set('edit', value);
    return p;
  });
  return {
    editing: edit === 'new' ? 'new' as const : Number(edit) || null,
    open: (id: number | 'new') => set(String(id)),
    close: () => set(null),
  };
}
