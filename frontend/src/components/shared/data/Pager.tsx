import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PAGE_SIZES, useUIStore } from '@/stores/uiStore';
import { plural } from '@/utils/format';

/** A table's foot: how many rows there are, how many a page holds, and the way through the pages. `page` counts from 0. */
export function Pager({ total, noun, many, page, onPage }: { total: number; noun: string; many?: string; page: number; onPage: (page: number) => void }) {
  const { pageSize, setPageSize } = useUIStore();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2 border-t border-card-border py-2 pr-4 pl-5 text-ui text-text-muted">
      <span className="flex-1 tabular-nums max-sm:basis-full">{plural(total, noun, many)}</span>
      {total > PAGE_SIZES[0] && (
        <>
          <label className="flex items-center gap-2 max-sm:hidden">Per page
            <Select value={String(pageSize)} onValueChange={(next) => { setPageSize(Number(next)); onPage(0); }}>
              <SelectTrigger size="sm" aria-label="Per page" className="text-ui font-semibold text-text"><SelectValue /></SelectTrigger>
              <SelectContent>{PAGE_SIZES.map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
            </Select>
          </label>
          <span className="flex items-center gap-2.5">
            <Button variant="outline" size="sm" onClick={() => onPage(page - 1)} disabled={page === 0}>Previous</Button>
            <span className="font-semibold text-text">Page {page + 1} of {pages}</span>
            <Button variant="outline" size="sm" onClick={() => onPage(page + 1)} disabled={page + 1 >= pages}>Next</Button>
          </span>
        </>
      )}
    </div>
  );
}
