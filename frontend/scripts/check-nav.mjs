// Every nav item must name a section `RoleSections` renders, and every section
// must be reachable from the nav.
//
// `tsc` cannot check this: both sides are string keys in object literals, and
// a mismatch leaves a sidebar entry whose click does nothing.
//
// Run: node scripts/check-nav.mjs

import fs from 'node:fs';

const NAV = 'src/constants/roleNav.ts';
const SECTIONS = 'src/app/dashboard/RoleSections.tsx';
const ROLES = ['user', 'technician', 'hos', 'hod', 'manager', 'admin'];

const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const nav = read(NAV);
const sections = read(SECTIONS);

/** The text from `\n  <role>: ` to the next role's key at the same depth, in `src` after `from`. */
function roleChunk(src, from, role) {
  const body = src.slice(src.indexOf(from));
  const at = body.indexOf(`\n  ${role}: `);
  if (at === -1) return null;
  const next = ROLES.map((r) => body.indexOf(`\n  ${r}: `)).filter((i) => i > at).sort((a, b) => a - b)[0];
  return body.slice(at, next ?? body.indexOf('\n};', at));
}

/** The declaration of a top-level const in `src`, up to its closing line. */
function declaration(src, name) {
  const start = src.indexOf(`const ${name}`);
  return start === -1 ? '' : src.slice(start, src.indexOf(';\n', start));
}

/** Nav item ids per role, following `items: SOME_LIST`, item constants such as `MY_REQUESTS` and helpers such as `card(…)`. */
function navIds(role) {
  let chunk = roleChunk(nav, 'export const ROLE_NAV', role);
  if (chunk === null) return null;
  const list = chunk.match(/\bitems:\s*([A-Z_]+)\b/);
  if (list) chunk = declaration(nav, list[1]);
  for (const [, name] of chunk.matchAll(/^\s+([A-Z_]{3,}),$/gm)) chunk += declaration(nav, name);
  // An item a helper builds, such as `card('myRequests')`: its id is in the helper's declaration.
  for (const [, name] of chunk.matchAll(/^\s+([a-z]\w*)\(/gm)) chunk += declaration(nav, name);
  return [...chunk.matchAll(/\bid:\s*'([^']+)'/g)].map((m) => m[1]);
}

/** Section keys per role: a JSX value, bare or in parentheses, a `{ page: … }` with its own header, or a call that builds one, such as `reportsPage(…)`. */
function sectionKeys(role) {
  let chunk = roleChunk(sections, 'const SECTIONS', role);
  if (chunk === null) return null;
  if (/=>\s*supervisor\(/.test(chunk)) chunk = sections.slice(sections.indexOf('function supervisor('));
  chunk = chunk.slice(0, chunk.indexOf('\n  };') === -1 ? undefined : chunk.indexOf('\n  };'));
  // A key at the literal's shallowest indent is a section; a deeper one belongs to a value.
  const keys = [...chunk.matchAll(/^([ \t]+)'?([A-Za-z][\w-]*)'?:\s*(?:\(\s*$|\(?<|\{\s*page:|[a-z]\w*\()/gm)]
    .map((m) => ({ indent: m[1].length, key: m[2] }));
  const top = Math.min(...keys.map((k) => k.indent));
  // A development-only section sits inside a spread, deeper, and is a section all the same.
  const devOnly = [...chunk.matchAll(/'?([A-Za-z][\w-]*)'?:\s*\{\s*page:/g)].map((m) => m[1]);
  return [...new Set([...keys.filter((k) => k.indent === top).map((k) => k.key), ...devOnly])];
}

const sheetIds = [...nav.matchAll(/id:\s*'([^']+)'[^\n]*opensSheet/g)].map((m) => m[1]);
const problems = [];

for (const role of ROLES) {
  const ids = navIds(role);
  const keys = sectionKeys(role);
  if (!ids) { problems.push(`${role}: no ROLE_NAV entry`); continue; }
  if (!keys) { problems.push(`${role}: could not read its sections from ${SECTIONS}`); continue; }

  // A nav item that opens the request sheet is an action, not a section.
  const routed = ids.filter((id) => !sheetIds.includes(id));
  for (const id of routed) {
    if (!keys.includes(id)) problems.push(`${role}: nav item '${id}' has no section; the click does nothing`);
  }
  for (const key of keys) {
    if (!ids.includes(key)) problems.push(`${role}: section '${key}' is not in ROLE_NAV; nothing links to it`);
  }
  console.log(`${role.padEnd(11)} ${routed.length} nav sections, all rendered`);
}

if (problems.length) {
  console.error('\nnav check FAILED:');
  for (const p of problems) console.error('  ' + p);
  process.exit(1);
}
console.log('\nnav check passed');
