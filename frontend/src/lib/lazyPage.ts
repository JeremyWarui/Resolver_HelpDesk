import { lazy, useSyncExternalStore, type ComponentType } from 'react';

// A page's code loading when a route asks for it, counted so the top bar can
// show it. Fetched ahead with `preload`, the same code is never waited on.

let loading = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function counted<T>(promise: Promise<T>): Promise<T> {
  loading += 1;
  emit();
  return promise.finally(() => { loading -= 1; emit(); });
}

/** `React.lazy` for a page, with `preload()` to fetch its code before anyone opens it. */
export function lazyPage<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  return Object.assign(lazy(() => counted(load())), { preload: load });
}

/** How many pages' code a route is waiting on now. */
export function usePagesLoading(): number {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => loading);
}
