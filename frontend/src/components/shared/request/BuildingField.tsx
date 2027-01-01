import { ComboField } from '@/components/shared/request/ComboField';
import type { Facility } from '@/types';

/** Picks a building by typing its name. The ones the requester used before come first. */
export function BuildingField({ id, label, facilities, here = [], value, invalid, className, onPick, onNext }: {
  id: string;
  label: string;
  /** Every building at the requester's campus. */
  facilities: Facility[];
  /** Those already on the form, which count as used. */
  here?: (number | null)[];
  value: number | null;
  invalid?: boolean;
  className: string;
  /** The building picked, or null when the field is emptied. */
  onPick: (facility: Facility | null) => void;
  onNext?: () => void;
}) {
  const recent = (f: Facility) => (here.includes(f.id) ? '~' : f.last_used_at ?? '');
  const groups = (typed: string) => {
    const q = typed.toLowerCase();
    if (q) return [{ heading: 'Matches', items: facilities.filter((f) => f.name.toLowerCase().includes(q)) }];
    const used = facilities.filter(recent).sort((a, b) => recent(b).localeCompare(recent(a)));
    return [{ heading: 'Used before', items: used }, { heading: 'All buildings', items: facilities.filter((f) => !recent(f)) }];
  };
  return (
    <ComboField id={id} label={label} invalid={invalid} className={className} placeholder="Choose a building"
      value={facilities.find((f) => f.id === value)?.name ?? ''} groups={groups} none={facilities.length ? 'No building by that name' : 'Loading the buildings…'}
      render={(f) => [f.name, f.facility_type_name]} onType={(text) => { if (!text) onPick(null); }} onPick={onPick} onNext={onNext} />
  );
}
