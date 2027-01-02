// Every nav item must name a section `RoleSections` renders, and every section
// must be reachable from the nav.
//
// `tsc` cannot check this: both sides are string keys in object literals, and
// a mismatch leaves a sidebar entry whose click does nothing.
//
// Run: node scripts/check-nav.mjs

import fs from 'node:fs';
import ts from 'typescript';

const ROLES = ['user', 'technician', 'hos', 'hod', 'manager', 'admin'];

/** Every top-level const in a file, by name, as its value's syntax tree. */
function consts(path, kind) {
  const file = ts.createSourceFile(path, fs.readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, kind);
  const found = {};
  file.forEachChild((node) => {
    if (ts.isVariableStatement(node)) for (const d of node.declarationList.declarations) found[d.name.text] = d.initializer;
  });
  return found;
}

const bare = (node) => (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) ? bare(node.expression) : node);
const member = (object, key) => object.properties.find((p) => p.name?.text === key)?.initializer;

const nav = consts('src/constants/roleNav.ts', ts.ScriptKind.TS);
const sections = consts('src/app/dashboard/RoleSections.tsx', ts.ScriptKind.TSX);

/** A nav item's id, following a named item, a helper that builds one, and `{ ...ITEM, id }`. */
function idOf(node) {
  node = bare(node);
  if (ts.isIdentifier(node)) return idOf(nav[node.text]);
  if (ts.isCallExpression(node)) return idOf(nav[node.expression.text].body);
  return member(node, 'id').text;
}

function navIds(role) {
  let items = member(member(nav.ROLE_NAV, role), 'items');
  if (ts.isIdentifier(items)) items = nav[items.text];
  return items.elements.map(idOf);
}

/** The keys of the object a section builder returns, following `...another(ctx)`. */
function keysOf(node) {
  node = bare(node);
  if (ts.isIdentifier(node)) return keysOf(sections[node.text]);
  if (ts.isCallExpression(node)) return keysOf(node.expression);
  if (ts.isArrowFunction(node)) return keysOf(node.body);
  return node.properties.flatMap((p) => (ts.isSpreadAssignment(p) ? keysOf(p.expression) : [p.name.text]));
}

const problems = [];
for (const role of ROLES) {
  const ids = navIds(role);
  const keys = keysOf(member(sections.SECTIONS, role));
  for (const id of ids) if (!keys.includes(id)) problems.push(`${role}: nav item '${id}' has no section; the click does nothing`);
  for (const key of keys) if (!ids.includes(key)) problems.push(`${role}: section '${key}' is not in ROLE_NAV; nothing links to it`);
  console.log(`${role.padEnd(11)} ${ids.length} nav items, ${keys.length} sections`);
}

if (problems.length) {
  console.error(`\nnav check FAILED:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log('\nnav check passed');
