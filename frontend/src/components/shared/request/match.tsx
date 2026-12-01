// What the sheet's search fields share: the typed text marked in a name, and a problem's name with its item.

import type { ReactNode } from 'react';
import type { CatalogItem } from '@/lib/api/catalogue';

/** The name, with the part that matches what was typed marked. */
export function marked(name: string, q: string): ReactNode {
  const at = q ? name.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (at < 0) return name;
  return <>{name.slice(0, at)}<mark className="rounded-xs bg-highlight font-bold text-inherit">{name.slice(at, at + q.length)}</mark>{name.slice(at + q.length)}</>;
}

/** "Tap dripping · Hand wash basin"; an issue from before the catalogue has no item. */
export const problemLabel = (p: Pick<CatalogItem, 'name' | 'item'>) => (p.item ? `${p.name} · ${p.item}` : p.name);
