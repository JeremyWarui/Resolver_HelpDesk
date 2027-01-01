// Finding an issue from what someone types or pastes.

import type { FacilityTypeValue } from '@/constants/catalogue';
import type { CatalogItem, CatalogTrade } from '@/lib/api/catalogue';

/** An issue the form can offer, with the section it goes to. */
export type Problem = CatalogItem & { tradeName: string; tradeCode: string };

/** Every issue of every section. */
export const problemsIn = (catalog: CatalogTrade[]): Problem[] =>
  catalog.flatMap((t) => t.items.map((item) => ({ ...item, tradeName: t.name, tradeCode: t.code })));

/** "Tap dripping · Hand wash basin". One that only asks for a description is something else. */
export const problemLabel = (p: Problem) => (p.asks_description ? 'Something else' : p.item ? `${p.name} · ${p.item}` : p.name);

/** Whether an issue is offered at a type of facility. */
export const shownAt = (p: Problem, type: FacilityTypeValue | undefined) => !type || !p.shown_in || p.shown_in.includes(type);

/** Words people use for the same thing, by how each starts. */
const SAME = [['leak', 'drip', 'burst'], ['block', 'clog'], ['blown', 'burn'], ['bulb', 'light', 'tube'], ['overflow', 'flood'],
  ['power', 'electric', 'outage'], ['sink', 'basin'], ['socket', 'plug'], ['wifi', 'internet'], ['paint', 'repaint'], ['toilet', 'loo']];
/** Words that say something is wrong, but not what. */
const VAGUE = 'not wont cant cannot out working broken faulty dead'.split(' ');
/** Words that do not say what the thing is. */
const FILLER = new Set(['a', 'an', 'the', 'my', 'our', 'is', 'are', 'in', 'on', 'of', 'has', 'there', 'it', 'and', 'room', ...VAGUE]);

const wordsOf = (text: string) => text.toLowerCase().replace(/['’-]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
/** A word less its ending. */
const stem = (word: string) => word.replace(/(?<=.{3})(ing|es|ed|s)$/, '');

/** How much of what was typed an issue says: 1 or more when every telling word is there, each matched from its start. A word matched as written adds a little. */
function score(p: Problem, typed: string): number {
  const text = wordsOf(`${p.name} ${p.item ?? ''}`);
  const all = wordsOf(typed);
  const telling = all.filter((w) => !FILLER.has(w));
  const words = telling.length ? telling : all;
  if (!words.length) return 0;
  const said = (starts: string[]) => text.some((t) => starts.some((s) => t.startsWith(s)));
  const hits = words.filter((w) => said(SAME.find((group) => group.some((s) => w.startsWith(s))) ?? [stem(w)])).length;
  return hits / words.length + all.filter((w) => said([stem(w)])).length / 100;
}

/** The issues that say everything typed, the closest first, then the most often reported. */
export function search(problems: Problem[], typed: string, often: (p: Problem) => number): Problem[] {
  return problems
    .filter((p) => !p.asks_description)
    .map((p) => ({ p, score: score(p, typed) }))
    .filter((hit) => hit.score >= 1)
    .sort((a, b) => b.score - a.score || often(b.p) - often(a.p) || a.p.name.localeCompare(b.p.name))
    .map((hit) => hit.p);
}

/** The closest issue to a line of a pasted list. It is `sure` when it says everything in the line, the line says what is wrong, and no other issue fits as well. Null when less than half is there. */
export function bestMatch(problems: Problem[], said: string, type: FacilityTypeValue | undefined): { problem: Problem; sure: boolean } | null {
  let best: { problem: Problem; score: number; alone: boolean } | null = null;
  for (const problem of problems) {
    if (problem.asks_description || !shownAt(problem, type)) continue;
    const mark = score(problem, said);
    if (mark < 0.5) continue;
    if (mark > (best?.score ?? 0)) best = { problem, score: mark, alone: true };
    else if (best && mark === best.score) best.alone = false;
  }
  return best && { problem: best.problem, sure: best.score >= 1 && best.alone && !wordsOf(said).some((w) => VAGUE.includes(w)) };
}
