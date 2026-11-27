import { useSyncExternalStore } from 'react';

/** Below Tailwind's `sm`: the width at which the sidebar becomes the phone menu. */
const PHONE = '(max-width: 639.98px)';

const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(PHONE);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

/** Whether the screen is a phone's, for a layout CSS alone cannot swap, such as a table drawn as a list. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches);
}
