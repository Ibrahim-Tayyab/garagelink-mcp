# Step 12 — Queues

Live: https://garagelink-step-12.garagelink.workers.dev/mcp (health: /health)

Queue `garagelink-step-12-order-imports` (id 712197b9b224450bb5e4f7d8e29db645)
with dead-letter queue `garagelink-step-12-order-imports-dlq`
(id 147373fd43c4490cade2a30512ab1835, max_retries 3). KV
`garagelink-step-12-imports` (id 7ff2226b0ad14f7085f9745aad22a5ba, binding
IMPORTS) holds import status, dedupe keys and recorded orders.
`bulk_import_orders` accepts up to 500 rows and enqueues batches of 50;
`get_import_status` polls progress. The consumer is idempotent: each row is
deduped by import id + SHA-256 row hash in KV before recording, so queue
redelivery cannot double-record an order.

Verified live end-to-end Dec 14, 2026: imported 3 rows (one exact duplicate)
as IMP-MXNFVH3L; ~8s later status=complete, processed=2/3, duplicates
skipped=1 — consumer + dedupe proven on the live queue. (First requests
right after deploy returned Cloudflare 1042 until the workers.dev route
propagated.)

Reflection: Batching at enqueue time keeps message count low while the
consumer stays simple. Idempotency keys in KV are what make at-least-once
delivery safe. A DLQ plus status records turns silent import failures into
something an operator can actually inspect.
