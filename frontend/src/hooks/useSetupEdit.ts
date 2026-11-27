import { useSearchParams } from 'react-router-dom';

/**
 * The record open in the side form, held in the address: `?edit=<id>`, or
 * `?edit=new` for a new one, with `&kind=` on a page that adds more than one
 * kind of record.
 */
export function useSetupEdit() {
  const [params, setParams] = useSearchParams();
  const edit = params.get('edit');
  const set = (value: string | null, kind?: string) => setParams((p) => {
    p.delete('kind');
    if (value == null) p.delete('edit');
    else p.set('edit', value);
    if (kind) p.set('kind', kind);
    return p;
  });
  return {
    editing: edit === 'new' ? 'new' as const : Number(edit) || null,
    /** What a new record is, on a page that adds more than one kind. */
    kind: params.get('kind'),
    open: (id: number | 'new', kind?: string) => set(String(id), kind),
    close: () => set(null),
  };
}
