// One e2e worker's Django: a migrated, seeded SQLite file of its own, served
// on the API port of the slot in E2E_SLOT. The developer's database is never
// touched.
//
// Migrating and seeding takes a while, so the seeded file is kept as a
// template and copied for each run while the migrations, the seed command,
// the password and the Kenyan date are all unchanged. The seed dates its
// tickets from today, so a template from yesterday is never reused.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { slotPorts } from './ports.mjs';

const password = process.env.E2E_PASSWORD;
if (!password) {
  console.error('E2E_PASSWORD is not set: the seeded accounts need it as their password.');
  process.exit(1);
}

const PORTS = slotPorts(Number(process.env.E2E_SLOT ?? 0));
const backend = resolve(import.meta.dirname, '../../backend');
const python = resolve(backend, process.platform === 'win32' ? '../venv/Scripts/python.exe' : '../venv/bin/python');
const file = join(tmpdir(), `resolver-e2e-${PORTS.api}.sqlite3`);
// Each email is written here as a file; helpers.ts reads the same folder.
const MAIL_DIR = join(tmpdir(), `resolver-e2e-mail-${PORTS.api}`);
const origins = [PORTS.preview].flatMap((p) => [`http://localhost:${p}`, `http://127.0.0.1:${p}`]).join(',');

const env = {
  ...process.env,
  DATABASE_URL: `sqlite:///${file.replaceAll('\\', '/')}`,
  SEED_DEFAULT_PASSWORD: password,
  CORS_ALLOWED_ORIGINS: origins,
  CSRF_TRUSTED_ORIGINS: origins,
  EMAIL_BACKEND: 'django.core.mail.backends.filebased.EmailBackend',
  EMAIL_FILE_PATH: MAIL_DIR,
  FRONTEND_URL: `http://localhost:${PORTS.preview}`,
};

/** Everything the seeded file depends on, as one short hash. */
function seedKey() {
  const hash = createHash('sha256');
  const apps = join(backend, 'apps');
  const sources = readdirSync(apps, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(apps, d.name, 'migrations')))
    .flatMap((d) => readdirSync(join(apps, d.name, 'migrations')).filter((f) => f.endsWith('.py')).map((f) => join(apps, d.name, 'migrations', f)))
    .concat(join(apps, 'common', 'management', 'commands', 'seed.py'))
    // The seed imports the issue catalogue.
    .concat(join(apps, 'org', 'catalogue.py'), join(apps, 'org', 'data', 'issue_catalogue.csv'))
    .sort();
  for (const source of sources) hash.update(source).update(readFileSync(source));
  hash.update(password).update(new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' }));
  return hash.digest('hex').slice(0, 16);
}

function manage(...args) {
  const run = spawnSync(python, ['manage.py', ...args], { cwd: backend, env, stdio: 'inherit' });
  if (run.status !== 0) process.exit(run.status ?? 1);
}

rmSync(MAIL_DIR, { recursive: true, force: true });
rmSync(file, { force: true });
const template = join(tmpdir(), `resolver-e2e-seed-${seedKey()}.sqlite3`);
if (existsSync(template)) {
  copyFileSync(template, file);
} else {
  manage('migrate', '--no-input');
  manage('seed');
  // Written aside and renamed, so a slot starting alongside never copies half a file.
  const partial = `${template}.${process.pid}`;
  copyFileSync(file, partial);
  renameSync(partial, template);
  for (const old of readdirSync(tmpdir()).filter((f) => /^resolver-e2e-seed-.*\.sqlite3$/.test(f))) {
    if (join(tmpdir(), old) !== template) rmSync(join(tmpdir(), old), { force: true });
  }
}

const server = spawn(python, ['manage.py', 'runserver', String(PORTS.api), '--noreload'], { cwd: backend, env, stdio: 'inherit' });
server.on('exit', (code) => process.exit(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
