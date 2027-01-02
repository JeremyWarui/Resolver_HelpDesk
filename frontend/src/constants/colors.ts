/** The colours an icon can take. `tile` is a pale square with the icon on it. */
export const TONE = {
  blue: { tile: 'bg-tile-blue-bg text-tile-blue' },
  amber: { tile: 'bg-tile-amber-bg text-tile-amber' },
  violet: { tile: 'bg-tile-violet-bg text-tile-violet' },
  red: { tile: 'bg-tile-red-bg text-tile-red' },
  green: { tile: 'bg-tile-green-bg text-tile-green' },
  gold: { tile: 'bg-tile-gold-bg text-tile-gold' },
  slate:  { tile: 'bg-tone-slate/8 text-tone-slate' },
  pink:   { tile: 'bg-tone-pink/8 text-tone-pink' },
  grey: { tile: 'bg-tile-grey-bg text-tile-grey' },
  teal: { tile: 'bg-tile-teal-bg text-tile-teal' },
} as const;

export type Tone = keyof typeof TONE;
