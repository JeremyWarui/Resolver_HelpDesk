/**
 * The design's tones, by name. Every colour is a token in index.css; a tile is
 * the tone at 8% behind an icon in the tone itself; ink is the icon alone.
 */
export const TONE = {
  blue:   { tile: 'bg-tone-blue/8 text-tone-blue', ink: 'text-tone-blue' },
  amber:  { tile: 'bg-tone-amber/8 text-tone-amber', ink: 'text-tone-amber' },
  violet: { tile: 'bg-tone-violet/8 text-tone-violet', ink: 'text-tone-violet' },
  red:    { tile: 'bg-tone-red/8 text-tone-red', ink: 'text-tone-red' },
  green:  { tile: 'bg-tone-green/8 text-tone-green', ink: 'text-tone-green' },
  gold:   { tile: 'bg-tone-gold/8 text-tone-gold', ink: 'text-tone-gold' },
  slate:  { tile: 'bg-tone-slate/8 text-tone-slate', ink: 'text-tone-slate' },
  pink:   { tile: 'bg-tone-pink/8 text-tone-pink', ink: 'text-tone-pink' },
  grey:   { tile: 'bg-tone-grey/8 text-tone-grey', ink: 'text-tone-grey' },
  teal:   { tile: 'bg-tone-teal/8 text-tone-teal', ink: 'text-tone-teal' },
} as const;

export type Tone = keyof typeof TONE;


/** Who someone is to the job, for the colour of their initials: the reader, its technician, its requester, or other staff. */
export type Relation = 'you' | 'technician' | 'requester' | 'staff';

/** The colours a person's initials can wear. Read them through `personColour`. */
export const PERSON = ['bg-tone-teal', 'bg-amber-ink', 'bg-tone-violet', 'bg-tone-slate', 'bg-tone-pink'] as const;

/** A person's colour, the same on every page: by their id, or by their name where no id is served. */
export function personColour(who: number | string): (typeof PERSON)[number] {
  const n = typeof who === 'number' ? who : [...who].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  return PERSON[n % PERSON.length];
}

export const AVATAR: Record<Relation, string> = {
  you: 'bg-sidebar-ink text-lime',
  technician: 'bg-tone-teal text-white',
  requester: 'bg-tone-violet text-white',
  staff: 'bg-subtle text-text-label',
};
