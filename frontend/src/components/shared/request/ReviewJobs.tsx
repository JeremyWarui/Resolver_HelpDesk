import { problemLabel } from '@/components/shared/request/match';
import { Camera, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TradeBadge } from '@/components/shared/ticket/TradeBadge';
import { placesIn, type TradeDraft } from '@/components/shared/request/draft';
import { FACILITY_TILES } from '@/constants/catalogue';
import type { CatalogTrade } from '@/lib/api/catalogue';
import type { Facility } from '@/types';
import { plural } from '@/utils/format';

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const count = (n: number) => WORDS[n] ?? String(n);
const list = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** One job as it will be sent: its number on the card, its issue, where, what was written and its photos. */
interface ReviewRow { n: number; issue: string; facility: string; where: string; description: string; photos: number }

/**
 * Step 2 of a request (N1): every job it makes, a card per kind of work with
 * the section it goes to, and a note for each issue a comma split into rooms.
 */
export function ReviewJobs({ trades, catalog, facilities, campus, onEdit }: {
  trades: TradeDraft[];
  catalog: CatalogTrade[];
  facilities: Facility[];
  /** The requester's campus, whose sections take the jobs. */
  campus: string;
  onEdit: () => void;
}) {
  let n = 0;
  const splits: string[] = [];
  const sections = trades.map((t) => {
    const trade = catalog.find((c) => c.id === t.tradeId);
    const rows: ReviewRow[] = t.facilities.flatMap((f) => {
      const facility = facilities.find((x) => x.id === f.facilityId)?.name ?? '';
      return f.issues.flatMap((issue) => {
        const label = f.typeCode ? FACILITY_TILES[f.typeCode].where : '';
        // A bare number is named by what the facility's places are called: "12" in a hostel is Room 12.
        const places = placesIn(issue, f.typeCode).map((p) => (label && /^\d/.test(p) ? `${label} ${p}` : p));
        if (places.length > 1) splits.push(`${list(places)} became ${count(places.length)} jobs, so each room is tracked on its own.`);
        const found = trade?.items.find((i) => i.id === issue.itemId);
        const item = found ? problemLabel(found) : '';
        return places.map((place) => ({
          n: ++n, issue: item, facility, description: issue.description.trim(), photos: issue.files.length,
          where: f.typeCode === 'residential' ? `Tenant: ${place}` : place,
        }));
      });
    });
    return { trade, rows };
  });

  return (
    <>
      {sections.map(({ trade, rows }) => trade && (
        <section key={trade.id} aria-label={trade.name} className="overflow-hidden rounded-lg border border-card-border bg-card">
          <div className="flex items-center gap-2.5 px-4 py-3">
            <TradeBadge code={trade.code} />
            <h3 className="text-sm font-bold">{trade.name}</h3>
            <span className="truncate text-detail text-text-muted">
              {plural(rows.length, 'job')} · goes to the {trade.name} section{campus && `, ${campus}`}
            </span>
            <span className="flex-1" />
            <Button variant="ghost" className="h-7 text-link" onClick={onEdit} aria-label={`Edit ${trade.name}`}>Edit</Button>
          </div>
          {rows.map((r) => (
            <div key={r.n} className="flex flex-col gap-0.5 border-t border-divider px-4 py-2.5 text-ui sm:box-content sm:grid sm:min-h-10 sm:grid-cols-[24px_minmax(0,1.3fr)_minmax(0,1.4fr)_minmax(0,1.3fr)_40px] sm:items-center sm:gap-2.5 sm:py-0">
              <span className="text-xs tabular-nums text-text-muted sm:text-center">{r.n}</span>
              <span className="font-semibold">{r.issue}</span>
              <span className="truncate">{r.facility} <span className="text-text-muted">· {r.where}</span></span>
              <span className="truncate text-text-muted">{r.description || '—'}</span>
              <span className="inline-flex items-center justify-end gap-1 text-xs text-text-muted">
                {r.photos > 0 && <><Camera className="size-3.5" aria-label="Photos" />{r.photos}</>}
              </span>
            </div>
          ))}
        </section>
      ))}
      {splits.map((text) => (
        <p key={text} className="flex items-center gap-3 rounded-lg border border-card-border bg-card px-4 py-3.5 text-ui">
          <Info className="size-4 shrink-0 text-text-muted" aria-hidden />{text}
        </p>
      ))}
    </>
  );
}
