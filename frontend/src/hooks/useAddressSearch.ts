import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { withParam } from '@/utils/address';

const PAUSE_MS = 300;

/** A search kept in the address as `?search=`. `typed` is the text in the box, which goes there once the typing pauses. */
export function useAddressSearch() {
  const [params, setParams] = useSearchParams();
  const search = params.get('search') ?? '';
  const [typed, setTyped] = useState(search);

  // The address can change without the box, as the top bar's search does.
  const [followed, setFollowed] = useState(search);
  if (followed !== search) {
    setFollowed(search);
    setTyped(search);
  }

  useEffect(() => {
    if (typed === search) return;
    const timer = setTimeout(() => setParams(withParam('search', typed.trim()), { replace: true }), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed, search, setParams]);

  return { search, typed, setTyped, clear: () => setParams(withParam('search', null)) };
}
