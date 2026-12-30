import { useSearchParams } from 'react-router-dom';
import { withParam } from '@/utils/address';

/** The record open in the side form, held in the address: `?edit=<id>`, or `?edit=new` for a new one. */
export function useSetupEdit() {
  const [params, setParams] = useSearchParams();
  const edit = params.get('edit');
  return {
    editing: edit === 'new' ? 'new' as const : Number(edit) || null,
    open: (id: number | 'new') => setParams(withParam('edit', String(id))),
    close: () => setParams(withParam('edit', null)),
  };
}
