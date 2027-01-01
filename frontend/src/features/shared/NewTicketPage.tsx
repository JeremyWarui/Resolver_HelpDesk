// Raises tickets: one row for each problem, sent together as a job card, or added to one already sent.

import { useEffect, useRef, useState, type FocusEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FIELD } from '@/components/shared/forms/field';
import { PasteList } from '@/components/shared/request/PasteList';
import { RequestRowFields } from '@/components/shared/request/RequestRowFields';
import { TicketSent } from '@/components/shared/request/TicketSent';
import { MAX_ROWS, cellId, gapIn, isBlank, newRow, rowsFrom, settled, type RequestRow, type Spot } from '@/components/shared/request/draft';
import { problemsIn } from '@/components/shared/request/problems';
import { FACILITY_TILES } from '@/constants/catalogue';
import { useRequestDraft } from '@/hooks/tickets/useRequestDraft';
import { useSendRequest } from '@/hooks/tickets/useSendRequest';
import { useCatalog } from '@/hooks/useCatalogue';
import { useFacilities } from '@/hooks/useOrganizations';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { Facility } from '@/types';
import { withParam } from '@/utils/address';
import { plural } from '@/utils/format';

const TH = 'px-2 text-left text-cell font-bold text-text';
/** The toasts that can bring rows back. */
const REMOVED = 'row-removed';
const DISCARDED = 'request-discarded';

/** The first cell to write in a row. */
const startOf = (row: RequestRow): { key: number; field: Spot } => ({ key: row.key, field: row.facilityId ? 'issue' : 'building' });

export function NewTicketPage({ cardNo, tradeCode, onLeave }: {
  /** The job card the tickets join; a new one without it. */
  cardNo?: string;
  /** The section the first row opens on. */
  tradeCode?: string;
  /** Leaves the page, for where what was sent is listed. */
  onLeave: () => void;
}) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const { facilities } = useFacilities(user?.home_campus_id ?? null);
  const trades = useCatalog().data ?? [];
  const problems = problemsIn(trades);
  const { rows, setRows, contact, setContact, take } = useRequestDraft(cardNo, tradeCode);
  const { send, busy } = useSendRequest(cardNo);
  const here = useRef(true);
  const [sent, setSent] = useState<{ cardNo: string; jobs: number } | null>(null);
  /** The rows that stopped the last try at sending; each is outlined until it is filled in. */
  const [stopped, setStopped] = useState<number[]>([]);
  const [focus, setFocus] = useState(() => startOf(rows[rows.length - 1]));

  useEffect(() => {
    const spot = document.getElementById(cellId(focus.key, focus.field));
    spot?.focus();
    // What is there is replaced by typing: a room carried from the row above gives way to the next one.
    if (spot instanceof HTMLInputElement) spot.select();
  }, [focus]);
  useEffect(() => {
    here.current = true;
    toast.dismiss(DISCARDED);
    return () => { here.current = false; toast.dismiss(REMOVED); };
  }, []);

  const typeOf = (id: number | null) => facilities.find((f) => f.id === id)?.facility_type_code;
  /** What a row still needs. An issue or a building no longer offered has to be picked again. */
  const gapOf = (r: RequestRow) => {
    if (isBlank(r)) return null;
    const problem = problems.find((p) => p.id === r.itemId);
    const facilityId = facilities.some((f) => f.id === r.facilityId) ? r.facilityId : null;
    return gapIn({ ...r, facilityId, itemId: problem ? r.itemId : null }, () => !!problem?.asks_description);
  };
  const settle = (from: RequestRow[]) => settled(from, typeOf);
  const change = (key: number, part: Partial<RequestRow>) => setRows((was) => was.map((r) => (r.key === key ? { ...r, ...part } : r)));
  const goTo = (row: RequestRow, field?: Spot) => setFocus({ ...startOf(row), ...(field && { field }) });

  const jobs = settle(rows).filter((r) => !isBlank(r)).length;
  const bad = rows.filter((r) => stopped.includes(r.key) && gapOf(r));
  const error = jobs > MAX_ROWS ? `One job card takes ${MAX_ROWS} tickets. Remove ${jobs - MAX_ROWS}, and send them next.`
    : bad.length ? `${plural(bad.length, 'row needs', 'rows need')} something filled in.`
      : stopped.length && jobs === 0 ? 'Say what is wrong first.' : '';

  /** Writes out the rooms once their row is left, so each gets what the rest of the row says. A press that caused it lands first, so its button does not move away. */
  const settleAfterPress = (e: FocusEvent) => {
    // Another window took the focus, as choosing a photo does.
    if (document.activeElement === e.target) return;
    const to = e.relatedTarget;
    if (to && (to.closest('tr') === e.target.closest('tr') || to.closest('[data-radix-popper-content-wrapper]'))) return;
    const now = () => setRows(settle);
    if (!document.querySelector(':active')) now();
    else window.addEventListener('mouseup', () => setTimeout(now, 30), { once: true });
  };

  const addRow = (after = rows) => {
    const last = after[after.length - 1];
    const row = newRow({ facilityId: last.facilityId, where: last.where });
    setRows([...after, row]);
    goTo(row);
  };
  /** The row after this one and any split from it; a new one after the last. */
  const next = (key: number) => {
    const after = settle(rows);
    const row = after.slice(after.findIndex((r) => r.key === key) + 1).find((r) => r.from !== key);
    if (!row) return addRow(after);
    setRows(after);
    goTo(row);
  };
  const copy = (row: RequestRow) => {
    const copied = newRow({ ...row, where: '', files: [], from: undefined });
    setRows(rows.flatMap((r) => (r.key === row.key ? [r, copied] : [r])));
    goTo(copied, 'where');
  };
  const remove = (row: RequestRow) => {
    const at = rows.indexOf(row);
    const left = rows.filter((r) => r !== row);
    const after = left.length ? left : [newRow({ facilityId: row.facilityId, where: row.where })];
    setRows(after);
    goTo(after[Math.min(at, after.length - 1)], 'remove');
    if (isBlank(row)) return;
    const undo = () => setRows((was) => {
      const kept = was.length === 1 && isBlank(was[0]) ? [] : was;
      return [...kept.slice(0, at), row, ...kept.slice(at)];
    });
    toast('Row removed.', { id: REMOVED, action: { label: 'Undo', onClick: undo } });
  };
  const addLines = (text: string, facility: Facility | undefined, into?: number) => {
    const added = settle(rowsFrom(text, facility, problems));
    setRows((was) => [...was.filter((r) => r.key !== into && !isBlank(r)), ...added]);
    if (into) goTo(added[0]);
    toast(`${plural(added.length, 'row')} added. Check the issues before you send.`);
  };

  const discard = () => {
    const putBack = take();
    const back = window.location.pathname + (cardNo ? `?card=${encodeURIComponent(cardNo)}` : '');
    onLeave();
    toast(`${plural(jobs, 'ticket')} thrown away.`, { id: DISCARDED, action: { label: 'Undo', onClick: () => { putBack(); navigate(back); } } });
  };

  const submit = async () => {
    const all = settle(rows);
    setRows(all);
    const full = all.filter((r) => !isBlank(r));
    const gaps = full.filter((r) => gapOf(r));
    if (!full.length) { setStopped([all[0].key]); goTo(all[0]); return; }
    if (gaps.length) { setStopped(gaps.map((r) => r.key)); goTo(gaps[0], gapOf(gaps[0])!); return; }
    if (full.length > MAX_ROWS) return;
    setStopped([]);
    // Off the page as soon as the card exists, so nothing can send it twice while its photos go up.
    const card = await send(full, contact, take);
    if (!card) return;
    if (here.current) setSent({ cardNo: card, jobs: full.length });
    else toast.success(`${plural(full.length, 'ticket')} sent. Your job card is ${card}.`);
  };

  const words = new Set(rows.map((r) => { const type = typeOf(r.facilityId); return type ? FACILITY_TILES[type].where : ''; }));
  const where = (words.size === 1 && [...words][0]) || 'Room/Area';

  return (
    <div className="p-3 sm:p-4">
      <section aria-label="Tickets to send" className="overflow-hidden rounded-sm border border-card-border bg-card" onBlur={settleAfterPress}>
        {/* Nothing can change while it is being sent. */}
        <fieldset disabled={busy} className="contents">
        <table className="w-full table-fixed max-sm:block">
          <thead className="max-sm:hidden">
            <tr className="h-13.5 bg-row-group">
              <th scope="col" className={cn(TH, 'w-[20%] pl-6')}>Building</th>
              <th scope="col" className={cn(TH, 'w-[24%]')}>Issue</th>
              <th scope="col" className={cn(TH, 'w-32')}>Section</th>
              <th scope="col" className={cn(TH, 'w-[15%]')}>{where}</th>
              <th scope="col" className={TH}>Description</th>
              <th scope="col" className="w-31.5"><span className="sr-only">Row actions</span></th>
            </tr>
          </thead>
          <tbody className="max-sm:block">
            {rows.map((row, i) => (
              <RequestRowFields key={row.key} row={row} n={i + 1} last={i === rows.length - 1} gap={stopped.includes(row.key) ? gapOf(row) : null}
                trades={trades} problems={problems} facilities={facilities} used={rows.map((r) => r.facilityId)} tenant={user?.full_name ?? ''}
                onChange={(part) => change(row.key, part)} onFocus={(field) => goTo(row, field)} onNext={() => next(row.key)}
                onPasteLines={(text) => addLines(text, facilities.find((f) => f.id === row.facilityId), row.key)}
                onCopy={() => copy(row)} onRemove={() => remove(row)} />
            ))}
          </tbody>
        </table>
        <div className="flex flex-wrap items-center gap-2.5 border-t border-divider px-3.5 py-3">
          <Button variant="outline" className="h-10.5 px-4 text-sm" onClick={() => addRow(settle(rows))}><Plus />Add row</Button>
          <p role="alert" className="flex-1 text-sm font-semibold text-destructive max-sm:basis-full max-sm:empty:hidden">{error}</p>
          {!cardNo && (
            <label className="flex items-center gap-2 text-ui text-text-muted max-sm:basis-full">Phone
              <Input type="tel" value={contact} onChange={(e) => setContact(e.target.value)} className={cn(FIELD, 'h-10.5 w-37.5 text-sm max-sm:flex-1 md:text-sm')} />
            </label>
          )}
          {jobs > 0 && <Button variant="outline" className="h-10.5 px-4 text-sm" onClick={discard}>Discard</Button>}
          <Button className="h-10.5 px-4 text-sm max-sm:flex-1" onClick={submit}>{busy ? 'Sending…' : jobs < 2 ? 'Send ticket' : `Send ${jobs} tickets`}</Button>
        </div>
        </fieldset>
      </section>

      {params.has('paste') && !busy && (
        <PasteList facilities={facilities} building={rows[rows.length - 1].facilityId} onClose={() => setParams(withParam('paste', null))}
          onAdd={(text, facility) => { addLines(text, facility); setParams(withParam('paste', null)); }} />
      )}
      {sent && <TicketSent {...sent} onDone={onLeave} />}
    </div>
  );
}
