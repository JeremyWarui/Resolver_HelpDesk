/**
 * The design's tones, by name. Every colour is a token in index.css; a tile is
 * the tone at 8% behind an icon in the tone itself.
 */
export const TONE = {
  blue:   { tile: 'bg-tone-blue/8 text-tone-blue' },
  amber:  { tile: 'bg-tone-amber/8 text-tone-amber' },
  violet: { tile: 'bg-tone-violet/8 text-tone-violet' },
  red:    { tile: 'bg-tone-red/8 text-tone-red' },
  green:  { tile: 'bg-tone-green/8 text-tone-green' },
  gold:   { tile: 'bg-tone-gold/8 text-tone-gold' },
  slate:  { tile: 'bg-tone-slate/8 text-tone-slate' },
  pink:   { tile: 'bg-tone-pink/8 text-tone-pink' },
  grey:   { tile: 'bg-tone-grey/8 text-tone-grey' },
  teal:   { tile: 'bg-tone-teal/8 text-tone-teal' },
} as const;

export type Tone = keyof typeof TONE;


/** Who someone is to the job, for the colour of their initials: the reader, its technician, its requester, or other staff. */
export type Relation = 'you' | 'technician' | 'requester' | 'staff';

/** A person's initials in a list of people, a colour each by their place in it. */
export const PERSON = ['bg-tone-teal', 'bg-amber-ink', 'bg-tone-violet', 'bg-tone-slate', 'bg-tone-pink'] as const;

export const AVATAR: Record<Relation, string> = {
  you: 'bg-sidebar-ink text-lime',
  technician: 'bg-tone-teal text-white',
  requester: 'bg-tone-violet text-white',
  staff: 'bg-subtle text-text-label',
};
