// One problem being written: a table row on a computer, a card of labelled fields on a phone.

import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Camera, Copy, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SelectItem } from '@/components/ui/select';
import { BuildingField } from '@/components/shared/request/BuildingField';
import { ComboField, type ComboGroup } from '@/components/shared/request/ComboField';
import { CellSelect } from '@/components/shared/ticket/CellSelect';
import { cellId, type Field, type RequestRow } from '@/components/shared/request/draft';
import { problemLabel, search, shownAt, type Problem } from '@/components/shared/request/problems';
import { FACILITY_TILES } from '@/constants/catalogue';
import { useCatalogCounts } from '@/hooks/useCatalogue';
import { useIsPhone } from '@/hooks/useIsPhone';
import type { CatalogTrade } from '@/lib/api/catalogue';
import { cn } from '@/lib/utils';
import type { Facility } from '@/types';
import { plural } from '@/utils/format';

/** The choice that takes a section off a row whose issue is still to come. */
const ANY = 'any';

const CELL = 'h-10 w-full min-w-0 truncate rounded-lg border px-2 text-sm outline-none placeholder:text-text-muted '
  + 'focus:border-ring focus:bg-card focus:ring-3 focus:ring-ring/50 aria-invalid:border-destructive';

/** A cell, with its name beside it on a phone. */
function Cell({ name, children }: { name: string; children: ReactNode }) {
  return (
    <td className="px-0.75 align-middle first:pl-4 max-sm:contents">
      <span className="self-center text-ui text-text-muted sm:hidden">{name}</span>
      {children}
    </td>
  );
}

export function RequestRowFields({ row, n, last, gap, trades, problems, facilities, used, tenant, onChange, onPasteLines, onFocus, onNext, onCopy, onRemove }: {
  row: RequestRow;
  n: number;
  /** The last row's cells keep their edges, which shows where to write. */
  last: boolean;
  /** The cell that stopped the request going. */
  gap: Field | null;
  trades: CatalogTrade[];
  problems: Problem[];
  facilities: Facility[];
  /** The buildings on the form. */
  used: (number | null)[];
  /** Who a job at Staff Quarters is for until said otherwise: the requester. */
  tenant: string;
  onChange: (part: Partial<RequestRow>) => void;
  /** Several lines pasted into the issue. */
  onPasteLines: (text: string) => void;
  /** Moves the focus to another of the row's cells. */
  onFocus: (field: Field) => void;
  /** Goes on to the next row. */
  onNext: () => void;
  onCopy: () => void;
  onRemove: () => void;
}) {
  const phone = useIsPhone();
  const photos = useRef<HTMLInputElement>(null);
  const counts = useCatalogCounts(row.facilityId);
  const type = facilities.find((f) => f.id === row.facilityId)?.facility_type_code;
  const tile = type && FACILITY_TILES[type];
  const problem = problems.find((p) => p.id === row.itemId);
  const section = problem?.tradeCode ?? row.tradeCode;
  const cell = cn(CELL, phone || last ? 'border-control-border bg-card' : 'border-transparent bg-transparent group-hover/row:border-control-border group-hover/row:bg-card');
  const field = (name: Field) => ({ id: cellId(row.key, name), className: cell, invalid: gap === name });

  const pickBuilding = (f: Facility | null) => {
    const to = f?.facility_type_code;
    const quarters = to === 'residential';
    // At Staff Quarters the place is a tenant; a room carried from another building is not one, nor the other way round.
    const swaps = !!f && quarters !== (type === 'residential') && (type ? true : !row.where);
    onChange({
      facilityId: f?.id ?? null,
      ...(swaps ? { where: quarters ? tenant : '' } : {}),
      // An issue not offered at this type of building is cleared, to be picked again.
      ...(problem && !shownAt(problem, to) ? { itemId: null } : {}),
    });
    if (f) onFocus('issue');
  };

  const often = (p: Problem) => counts?.[String(p.id)] ?? 0;
  const issues = (typed: string): ComboGroup<Problem>[] => {
    // A section chosen first narrows the list; one that came with an issue does not.
    const offered = problems.filter((p) => shownAt(p, type) && (problem || !row.tradeCode || p.tradeCode === row.tradeCode));
    const others = offered.filter((p) => p.asks_description);
    if (typed) {
      const hits = search(offered, typed, often);
      return hits.length ? [{ heading: 'Matches', items: hits }] : [{ heading: 'No match. Which section should look at it?', items: others }];
    }
    const listed = offered.filter((p) => !p.asks_description);
    return [
      { heading: 'Often reported', items: listed.filter(often).sort((a, b) => often(b) - often(a)) },
      { heading: 'All issues', items: listed.filter((p) => !often(p)) },
      { heading: 'Not in the list?', items: others },
    ];
  };

  const pickIssue = (p: Problem, typed: string) => {
    const description = row.description || (p.asks_description ? typed : '');
    onChange({ itemId: p.id, tradeCode: '', typed: '', description });
    onFocus(p.asks_description && !description ? 'description' : 'where');
  };

  const picked = useRef(false);
  const pickSection = (code: string) => {
    picked.current = true;
    if (code === ANY) return onChange({ tradeCode: '' });
    const other = problem?.asks_description && problems.find((p) => p.asks_description && p.tradeCode === code);
    if (other) onChange({ itemId: other.id });
    else onChange(problem && problem.tradeCode !== code ? { tradeCode: code, itemId: null } : { tradeCode: code });
  };

  const enter = (then: () => void) => (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    then();
  };
  const icon = 'size-9 text-text-muted';

  return (
    <tr className="group/row h-13 border-t border-divider max-sm:grid max-sm:h-auto max-sm:grid-cols-[86px_minmax(0,1fr)] max-sm:gap-x-2 max-sm:gap-y-1.75 max-sm:px-3.5 max-sm:py-3">
      <Cell name="Building">
        <BuildingField {...field('building')} label={`Building, row ${n}`} facilities={facilities} here={used} value={row.facilityId}
          onPick={pickBuilding} onNext={() => onFocus('issue')} />
      </Cell>
      <Cell name="Issue">
        <ComboField {...field('issue')} label={`Issue, row ${n}`} placeholder="What is wrong?"
          value={problem ? problemLabel(problem) : ''} unmatched={row.typed} groups={issues} none="No issue matches"
          render={(p) => [problemLabel(p), p.tradeName]}
          onType={(typed) => onChange({ typed, itemId: null })} onPick={pickIssue} onNext={() => onFocus('where')}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text');
            if (!/\n./.test(text)) return;
            e.preventDefault();
            onPasteLines(text);
          }} />
      </Cell>
      <Cell name="Section">
        <CellSelect label={`Section, row ${n}`} value={section} onPick={pickSection} className={cn(cell, 'mx-0 data-[size=default]:h-10')}
          onCloseAutoFocus={(e) => {
            if (picked.current && row.itemId == null) { e.preventDefault(); onFocus('issue'); }
            picked.current = false;
          }}
          shown={<span className={cn('flex-1 truncate text-left', !section && 'text-text-muted')}>{trades.find((t) => t.code === section)?.name ?? 'Fills in'}</span>}>
          {row.tradeCode && !problem && <SelectItem value={ANY}>Any section</SelectItem>}
          {trades.map((t) => <SelectItem key={t.code} value={t.code}>{t.name}</SelectItem>)}
        </CellSelect>
      </Cell>
      <Cell name={tile?.where ?? 'Room/Area'}>
        <input id={cellId(row.key, 'where')} className={cell} aria-invalid={gap === 'where' || undefined} type="text" autoComplete="off" enterKeyHint="next" aria-label={`${tile?.where ?? 'Room/Area'}, row ${n}`} placeholder={tile?.hint}
          maxLength={200} value={row.where} onChange={(e) => onChange({ where: e.target.value })} onKeyDown={enter(onNext)} />
      </Cell>
      <Cell name="Description">
        <input id={cellId(row.key, 'description')} className={cell} aria-invalid={gap === 'description' || undefined} type="text" autoComplete="off" aria-label={`Description, row ${n}`} aria-required={problem?.asks_description || undefined}
          placeholder={problem?.asks_description ? 'Say what is wrong' : 'Optional'} value={row.description}
          onChange={(e) => onChange({ description: e.target.value })} onKeyDown={enter(() => (row.where.trim() ? onNext() : onFocus('where')))} />
      </Cell>
      <td className="pr-3 text-right align-middle whitespace-nowrap max-sm:col-span-2 max-sm:p-0">
        <Button variant="ghost" size="icon" className={cn(icon, row.files.length > 0 && 'w-auto px-1.5 text-ui font-semibold text-action')} title="Add a photo"
          aria-label={row.files.length ? `${plural(row.files.length, 'photo')} on row ${n}. Add another` : `Add a photo to row ${n}`}
          onClick={() => photos.current?.click()}><Camera className="size-4.25" />{row.files.length || null}</Button>
        <input ref={photos} type="file" accept="image/*" multiple hidden aria-label={`Photo file for row ${n}`}
          onChange={(e) => { onChange({ files: [...row.files, ...Array.from(e.target.files ?? [])] }); e.target.value = ''; }} />
        <Button variant="ghost" size="icon" className={icon} title="Copy this row" aria-label={`Copy row ${n}`} onClick={onCopy}><Copy className="size-4.25" /></Button>
        <Button variant="ghost" size="icon" className={icon} id={cellId(row.key, 'remove')} title="Remove" aria-label={`Remove row ${n}`} onClick={onRemove}><X className="size-4.25" /></Button>
      </td>
    </tr>
  );
}
