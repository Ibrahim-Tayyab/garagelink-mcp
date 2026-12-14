# GarageLink Step 18 — Release checklist

Environments (same code, wrangler envs):
- dev:     https://garagelink-step-18-dev.garagelink.workers.dev/mcp
- staging: https://garagelink-step-18-staging.garagelink.workers.dev/mcp
- prod:    https://garagelink-step-18-prod.garagelink.workers.dev/mcp

## Custom domain (documented, not configured — no domain owned)
We do not own a domain for GarageLink yet, so all environments use
workers.dev. To attach e.g. `mcp.garagelink.example.pk` later:
1. Add the domain as a Cloudflare zone (or use Cloudflare Registrar).
2. In wrangler.jsonc add `"routes": [{ "pattern": "mcp.<domain>", "custom_domain": true }]`
   on the prod env only.
3. `wrangler deploy --env prod` — Cloudflare provisions DNS + TLS automatically.
4. Update client configs to the new URL; keep workers.dev as fallback during cutover.

## Pre-release
- [ ] `npm test` green
- [ ] Deploy staging, check `/health` env+version, run tools/list + a tools/call
- [ ] Cross-client spot check (table below)
- [ ] Manual approval (GitHub Environment `production`)
- [ ] Deploy prod, re-check `/health`, watch Workers Logs 10 min

## Rollback practice (actually performed on staging — see NOTES.md for version ids)
1. Deploy staging v1 (`--var APP_VERSION:1.0.0`), record version id.
2. Deploy staging v2 (`--var APP_VERSION:2.0.0-practice`), confirm `/health` shows v2.
3. `wrangler rollback --env staging` (or `wrangler versions deploy <v1-id>@100%`).
4. Confirm `/health` shows v1 again. Record ids + outcome in NOTES.md.

## Cross-client test plan
| Client | Connect | tools/list | tools/call list_cars | Result |
|---|---|---|---|---|
| MCP Inspector | streamable HTTP URL | expect 2 tools | expect 3 cars | to fill |
| Claude (custom connector) | prod URL | expect 2 tools | expect 3 cars | to fill |
| ChatGPT (developer mode MCP) | prod URL | expect 2 tools | expect 3 cars | to fill |
Results are filled only from real sessions — never pre-ticked.
