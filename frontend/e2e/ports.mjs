// The ports one e2e stack serves on: Django, vite dev and the production
// preview. `scripts/e2e.mjs` runs stacks side by side, each with its own
// E2E_SHARD, so each gets its own set and its own database.
const shard = Number(process.env.E2E_SHARD ?? 0);

export const PORTS = {
  api: 8001 + shard * 10,
  dev: 5174 + shard * 10,
  preview: 4174 + shard * 10,
};
