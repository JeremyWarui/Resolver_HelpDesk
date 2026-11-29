// The ports the e2e servers listen on. Each Playwright worker has a slot of its
// own (TEST_PARALLEL_INDEX): a Django on its own database, and a preview of the
// production bundle forwarding to it, so workers never share a row. The visual
// specs share one vite dev, whose API calls are answered from fixtures.
export const WORKERS = Number(process.env.E2E_WORKERS ?? 3);

export function slotPorts(slot) {
  return { api: 8001 + slot * 10, preview: 4174 + slot * 10 };
}

export const PORTS = slotPorts(Number(process.env.TEST_PARALLEL_INDEX ?? 0));

/** The visual specs' vite dev, and the API address its bundle calls, which fixtures answer. */
export const DEV = { port: 5174, api: 8001 };
