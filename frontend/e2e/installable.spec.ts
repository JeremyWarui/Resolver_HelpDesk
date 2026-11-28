import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { test, expect } from '@playwright/test';
import { USERS, API, authHeaders } from './helpers';
import { PORTS } from './ports.mjs';

// The production build is an installable app: Chrome reports no installability
// errors, the service worker takes control, and the installed app starts at `/`.
// Runs against `vite preview`, which serves the built bundle. Only this spec
// needs the build, so it builds and serves it itself.

const PREVIEW = `http://localhost:${PORTS.preview}`;
let preview: ChildProcess | undefined;

test.beforeAll(async () => {
  test.setTimeout(240_000);
  const built = spawnSync('npm run build', { shell: true, stdio: 'inherit' });
  expect(built.status, 'the production build must succeed').toBe(0);
  preview = spawn(`npm run preview -- --port ${PORTS.preview} --strictPort`, {
    shell: true,
    stdio: 'inherit',
    env: { ...process.env, PREVIEW_API: `http://localhost:${PORTS.api}`, PREVIEW_ORIGIN: PREVIEW },
  });
  await expect.poll(() => fetch(PREVIEW).then((r) => r.ok, () => false), { timeout: 60_000 }).toBe(true);
});

test.afterAll(() => {
  if (!preview?.pid) return;
  // The shell's child is the server; on Windows only taskkill takes the tree.
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(preview.pid), '/T', '/F']);
  else preview.kill();
});
test('the built app is installable', async ({ page }) => {
  await page.goto(`${PREVIEW}/login`);
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, {
    timeout: 30_000,
  });

  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  expect(installabilityErrors).toEqual([]);

  const manifest = await (await page.request.get(`${PREVIEW}/manifest.webmanifest`)).json();
  expect(manifest.start_url).toBe('/');
  expect(manifest.display).toBe('standalone');
  const sizes = manifest.icons.map((i: { sizes: string; type: string }) => `${i.sizes} ${i.type}`);
  expect(sizes).toContain('192x192 image/png');
  expect(sizes).toContain('512x512 image/png');
});

/** The URL of one seeded ticket attachment, read as the admin. */
async function anAttachmentUrl(request: import('@playwright/test').APIRequestContext) {
  const headers = await authHeaders(request, USERS.admin);
  for (let id = 1; id <= 60; id++) {
    const r = await request.get(`${API}/tickets/${id}/attachments/`, { headers });
    if (!r.ok()) continue;
    const rows = await r.json();
    const image = rows.find((a: { mime_type: string }) => a.mime_type.startsWith('image/'));
    if (image) return { url: image.url as string, headers };
  }
  throw new Error('the seed attached no image to tickets 1–60');
}

test('the service worker never caches an API response or an uploaded file', async ({ page }) => {
  const { url } = await anAttachmentUrl(page.request);
  const path = new URL(url).pathname;

  await page.goto(`${PREVIEW}/login`);
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, {
    timeout: 30_000,
  });

  // Through the page, so the requests pass the service worker: an API call,
  // and the attachment as an <img> twice — from this origin via the preview
  // proxy, and from the backend's own origin as the API hands it out.
  await page.evaluate(async ([sameOrigin, crossOrigin]) => {
    await fetch('/api/v1/auth/campuses/');
    const load = (src: string) =>
      new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = img.onerror = () => resolve();
        img.src = src;
      });
    await load(sameOrigin);
    await load(crossOrigin);
  }, [path, url]);
  await page.waitForTimeout(1000);

  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys()) urls.push(req.url);
    }
    return urls;
  });
  const leaked = cached.filter((u) => /\/(api|media)\//.test(new URL(u).pathname));
  expect(leaked).toEqual([]);
});
