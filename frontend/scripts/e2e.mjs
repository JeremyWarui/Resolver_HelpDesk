// Runs the Playwright suite as several stacks side by side, each a shard of
// the tests on its own Django, database, vite and browser (see e2e/ports.mjs).
//
//   E2E_PASSWORD=... node scripts/e2e.mjs [playwright args]
//
// E2E_SHARDS sets how many (1 unless set). Each stack's output is prefixed
// with its number, and the run fails if any stack fails.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

// Each stack is a Django and a Vite; two can run a laptop out of memory.
const shards = Number(process.env.E2E_SHARDS ?? 1);
const args = process.argv.slice(2);
const started = Date.now();

function stack(index) {
  return new Promise((done) => {
    const child = spawn('npx', ['playwright', 'test', `--shard=${index + 1}/${shards}`, ...args], {
      shell: true,
      env: { ...process.env, E2E_SHARD: String(index) },
    });
    for (const stream of [child.stdout, child.stderr]) {
      createInterface({ input: stream }).on('line', (line) => {
        // The servers' own request logs are noise beside the test lines.
        if (!line.includes('[WebServer]')) console.log(`[${index + 1}] ${line}`);
      });
    }
    child.on('exit', (code) => done(code ?? 1));
  });
}

const codes = await Promise.all(Array.from({ length: shards }, (_, i) => stack(i)));
const minutes = ((Date.now() - started) / 60_000).toFixed(1);
const failed = codes.filter((code) => code !== 0).length;
console.log(failed ? `${failed} of ${shards} stacks failed, in ${minutes} min` : `every stack passed, in ${minutes} min`);
process.exit(failed ? 1 : 0);
