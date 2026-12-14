# Step 15 — Events

Live MCP URL: https://garagelink-step-15.garagelink.workers.dev/mcp
Health: https://garagelink-step-15.garagelink.workers.dev/health
Deployed version: 173faa39-f3f6-4fd9-874e-ccb6de0812bb

Events `order.created` and `sales.threshold_reached` (once/day at PKR 5,000,000).
`create_order` writes the order AND its outbox event in one D1 batch
(transactional outbox, D1 `garagelink-step-15-events`), then relays: publish to
Queue `garagelink-step-15-events` + signed webhook POSTs
(`x-garagelink-signature: sha256=HMAC`, subscribers in KV, `register_webhook`).
Relay also runs on a 5-minute cron; `list_recent_events` is the polling fallback.
Live proof (Dec 14): order ord_6e15709c PKR 6,000,000 -> evt_dc6c64e4
order.created + evt_f33422d9 sales.threshold_reached, both relayed (published_at set).
Vitest: 3/3 (outbox atomicity shape, threshold-once, webhook https validation, HMAC).

Honest status: the MCP "Events extension" is a beta/proposal area — mainstream
clients (Claude/ChatGPT) do not reliably consume server-pushed events today, so
this step does NOT depend on it. The durable pattern is outbox + queue +
webhooks + polling fallback, which works with every client now.

Reflection: The outbox pattern is the whole lesson: never emit an event for a write that
didn't commit, and never commit a write whose event can be lost. Queues and
webhooks are just delivery; the D1 outbox row is the source of truth.
