// Every text grey in src/index.css reads at 4.5:1 or better on every light surface
// it sits on (WCAG AA for body and helper text). Run: node scripts/check-contrast.mjs
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const token = (name) => {
  const match = css.match(new RegExp(`--${name}:[ \t]*(#[0-9a-fA-F]{6})`));
  if (!match) throw new Error(`--${name} is not a hex colour in index.css`);
  return match[1];
};

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const TEXT = ['text', 'text-body', 'text-label', 'text-muted'];
const SURFACES = ['page', 'card', 'row-group', 'subtle'];
const failures = [];
for (const text of TEXT) {
  for (const surface of SURFACES) {
    const r = ratio(token(text), token(surface));
    if (r < 4.5) failures.push(`--${text} on --${surface}: ${r.toFixed(2)}:1`);
  }
}
if (failures.length) {
  console.error(`Text under 4.5:1:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`contrast check passed: ${TEXT.length} text colours on ${SURFACES.length} surfaces, all 4.5:1 or better`);
