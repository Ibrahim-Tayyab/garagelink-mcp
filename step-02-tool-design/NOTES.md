# Step 02 — Tool design
Live MCP URL: https://garagelink-step-02.garagelink.workers.dev/mcp
Health: https://garagelink-step-02.garagelink.workers.dev/health

Sales follow-up notes for GarageLink Motors, stored in Cloudflare KV
(namespace `garagelink-step-02-notes`, binding `NOTES`, key `note:<id>`).
Tools: `list_notes` (priority/search filter, limit), `get_note`,
`create_note`, `delete_note`. Every tool carries annotations
(readOnlyHint/destructiveHint/idempotentHint/openWorldHint; delete is
destructiveHint=true) and zod input validation (slug ids, length caps,
priority enum). Errors return `isError` with a helpful message instead of
throwing. Verified: vitest 2/2, live health/initialize/tools/list/list_notes
200 with one seeded note (`seed-ahmed-corolla`). Worker version
5021cf60-91dd-4c84-ba0f-1a613ee2a3d1.

Reflection: Good tool design is mostly about the contract — clear names,
validated inputs, honest annotations so clients can warn before destructive
calls. KV fits notes well: simple key/value, no schema, eventually consistent.
The trade-off is no querying; filtering happens in the Worker after listing.
