import { useSearchParams } from 'react-router-dom';
import { withParam } from '@/utils/address';

/** The record open beside a register, held in the address: `?open=<id>`, or `?open=new` for a new one. */
export function useRecord() {
  const [params, setParams] = useSearchParams();
  const record = params.get('open');
  return {
    record: record === 'new' ? 'new' as const : Number(record) || null,
    open: (id: number | 'new') => setParams(withParam('open', String(id))),
    close: () => setParams(withParam('open', null)),
  };
}
