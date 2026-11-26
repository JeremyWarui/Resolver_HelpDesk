/**
 * The design's tones, by name. Every colour is a token in index.css; a tile is
 * the tone at 8% behind an icon in the tone itself.
 */
export const TONE = {
  blue:   { tile: 'bg-tone-blue/8 text-tone-blue',     colour: 'var(--tone-blue)' },
  amber:  { tile: 'bg-tone-amber/8 text-tone-amber',   colour: 'var(--tone-amber)' },
  violet: { tile: 'bg-tone-violet/8 text-tone-violet', colour: 'var(--tone-violet)' },
  red:    { tile: 'bg-tone-red/8 text-tone-red',       colour: 'var(--tone-red)' },
  green:  { tile: 'bg-tone-green/8 text-tone-green',   colour: 'var(--tone-green)' },
  gold:   { tile: 'bg-tone-gold/8 text-tone-gold',     colour: 'var(--tone-gold)' },
  slate:  { tile: 'bg-tone-slate/8 text-tone-slate',   colour: 'var(--tone-slate)' },
  pink:   { tile: 'bg-tone-pink/8 text-tone-pink',     colour: 'var(--tone-pink)' },
  grey:   { tile: 'bg-tone-grey/8 text-tone-grey',     colour: 'var(--tone-grey)' },
} as const;

export type Tone = keyof typeof TONE;

/** The chart palette, cycled with `CHART_COLORS[i % CHART_COLORS.length]`. */
export const CHART_COLORS = (['blue', 'green', 'amber', 'red', 'violet', 'pink'] as const).map((t) => TONE[t].colour);
