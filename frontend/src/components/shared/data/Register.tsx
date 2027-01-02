import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageTabs } from '@/components/layout/PageHeader';
import { Pager } from '@/components/shared/data/Pager';
import { OptionFilter } from '@/components/shared/data/OptionFilter';
import { RowTable, type RowColumn, type Sort } from '@/components/shared/data/RowTable';
import { SearchBox } from '@/components/shared/data/SearchBox';
import { SelectionStrip } from '@/components/shared/data/SelectionStrip';
import { TabBar } from '@/components/shared/data/TabBar';
import { LoadFailed, SkeletonRows } from '@/components/shared/feedback/EmptyState';
import { PAGE_SEARCH_ID } from '@/constants/ticketColumns';
import type { Load } from '@/hooks/load';
import { useAddressSearch } from '@/hooks/useAddressSearch';
import { useRecord } from '@/hooks/useRecord';
import { useUIStore } from '@/stores/uiStore';
import { withParam } from '@/utils/address';

interface RegisterTab<T> {
  key: string;
  label: string;
  keep: (row: T) => boolean;
  /** What its rows are, where they are not the page's own records. */
  noun?: string;
  many?: string;
}

interface RegisterFilter<T> {
  /** Its name in the address. */
  key: string;
  label: string;
  options: { id: number | string; name: string }[];
  keep: (row: T, id: string) => boolean;
}

interface RegisterProps<T> {
  /** One of its records, and several: "user", "campuses". */
  noun: string;
  many?: string;
  /** What the search says it looks through; the records when not given. */
  search?: string;
  /** Every record there is. */
  rows: T[];
  /** The load of the records and of the figures beside them. */
  load: Load;
  rowKey: (row: T) => number;
  tabs: RegisterTab<T>[];
  filters?: RegisterFilter<T>[];
  columns: RowColumn<T>[];
  /** What the search reads. */
  text: (row: T) => string;
  /** The page's Add button, which opens a blank record. */
  add?: string;
  /** Beside the Add button. */
  extra?: ReactNode;
  /** The panel of the open record, or of a new one when `row` is null. */
  panel?: (row: T | null, close: () => void) => ReactNode;
  /** What can be done to ticked rows. */
  bulk?: { can: (row: T) => boolean; name: (row: T) => string; actions: (rows: T[], clear: () => void) => ReactNode };
  /** A line under the table. */
  note?: string;
}

const PANEL = 'register-panel';

/**
 * A page that lists records: tabs with counts, filters, a search, and a table that sorts and pages.
 * Every record is loaded at once, so all of it happens here. What is open and what it is narrowed to are in the address.
 */
export function Register<T>({ noun, many = `${noun}s`, search: searched = many, rows: all, load, rowKey, tabs, filters = [], columns, text, add, extra, panel, bulk, note }: RegisterProps<T>) {
  const [params, setParams] = useSearchParams();
  const { search, typed, setTyped } = useAddressSearch();
  const { record, open, close } = useRecord();
  const { pageSize } = useUIStore();
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<Sort | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());

  const tab = tabs.find((t) => t.key === params.get('show')) ?? tabs[0];
  const chosen = filters.flatMap((f) => { const id = params.get(f.key); return id ? [{ ...f, id }] : []; });
  const q = search.trim().toLowerCase();
  const found = all.filter((r) => tab.keep(r) && chosen.every((f) => f.keep(r, f.id)) && (!q || text(r).toLowerCase().includes(q)));
  const by = sort && columns.find((c) => c.header === sort.header)?.sort;
  if (sort && typeof by === 'function') {
    found.sort((a, b) => {
      const [x, y] = [by(a), by(b)];
      return (typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y)) * (sort.down ? -1 : 1);
    });
  }
  const at = Math.min(page, Math.max(0, Math.ceil(found.length / pageSize) - 1));
  const shown = found.slice(at * pageSize, (at + 1) * pageSize);

  /** Any change to what is listed starts at page 1 with nothing ticked. */
  const relist = (key: string, value: string | undefined) => { setParams(withParam(key, value ?? null), { replace: true }); setPage(0); setTicked(new Set()); };
  const clear = () => { setTyped(''); setParams(withParam('search', null, ...filters.map((f) => f.key)), { replace: true }); };

  const searchBox = <SearchBox id={PAGE_SEARCH_ID} label={`Search ${searched}`} placeholder={`Search ${searched}`} value={typed} onChange={(v) => { setTyped(v); setPage(0); setTicked(new Set()); }} />;
  const picked = all.filter((r) => ticked.has(rowKey(r)));
  const openRow = record === 'new' ? null : all.find((r) => rowKey(r) === record);

  return (
    <>
      <PageTabs beside={<>
        {!filters.length && <span className="max-sm:order-last max-sm:basis-full">{searchBox}</span>}
        {add && <Button aria-label={add} className="max-sm:w-11 max-sm:px-0" onClick={() => open('new')}><Plus /><span className="max-sm:hidden">{add}</span></Button>}
      </>}>
        <TabBar label="Show" panelId={PANEL} active={tab.key} onSelect={(key) => relist('show', key === tabs[0].key ? undefined : key)}
          tabs={tabs.map((t) => ({ key: t.key, label: t.label, count: load.loading || load.failed ? undefined : all.filter(t.keep).length }))} />
      </PageTabs>

      <div id={PANEL} role="tabpanel" aria-labelledby={`${PANEL}-tab-${tab.key}`} className="px-4 pb-7 max-sm:px-3">
        {picked.length > 0 && bulk ? (
          <div className="py-2.5"><SelectionStrip count={picked.length} onClear={() => setTicked(new Set())}>{bulk.actions(picked, () => setTicked(new Set()))}</SelectionStrip></div>
        ) : filters.length > 0 ? (
          <div className="flex min-h-15.5 flex-wrap items-center gap-2.5 py-2.5">
            {filters.map((f) => <OptionFilter key={f.key} noun={f.label} options={f.options} value={params.get(f.key) ?? undefined} onChange={(id) => relist(f.key, id)} />)}
            <span className="ml-auto max-sm:ml-0 max-sm:min-w-60 max-sm:flex-1">{searchBox}</span>
            {extra}
          </div>
        ) : <div className="h-4 max-sm:h-3" />}

        <div className="overflow-hidden rounded-sm border border-card-border bg-card">
          {load.loading ? <SkeletonRows label={`Loading ${many}…`} /> : load.failed ? <LoadFailed title={`Could not load ${many}`} retry={load.retry} /> : (
            <>
              <RowTable label={many} look="register" columns={columns} rows={shown} rowKey={rowKey} sort={sort} onSort={(s) => { setSort(s); setPage(0); }}
                onOpen={panel && ((r) => open(rowKey(r)))} current={typeof record === 'number' ? record : null}
                ticks={bulk && {
                  has: (r) => ticked.has(rowKey(r)), can: bulk.can, name: bulk.name,
                  set: (list, on) => setTicked((was) => { const next = new Set(was); for (const r of list) if (on) next.add(rowKey(r)); else next.delete(rowKey(r)); return next; }),
                }} />
              {found.length === 0 && (
                <p className="border-t border-divider px-4 py-5.5 text-center text-sm text-text-muted">
                  {q || chosen.length ? <>Nothing matches. <button type="button" className="font-semibold text-link hover:underline" onClick={clear}>Clear filters</button></> : 'Nothing here.'}
                </p>
              )}
              <Pager total={found.length} noun={tab.noun ?? noun} many={tab.noun ? tab.many : many} page={at} onPage={setPage} />
            </>
          )}
        </div>
        {note && <p className="px-1 pt-3 text-xs text-text-muted">{note}</p>}
      </div>
      {panel && (record === 'new' ? add : openRow) && <div key={String(record)} className="contents">{panel(openRow ?? null, close)}</div>}
    </>
  );
}
