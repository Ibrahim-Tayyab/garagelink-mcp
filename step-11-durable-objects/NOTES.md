# Step 11 — Durable Objects

Live: https://garagelink-step-11.garagelink.workers.dev/mcp (health: /health)

`UserState` Durable Object (SQLite-backed, migration v1), one instance per
identity `org:<orgId>:user:<userId>` — showroom branch is the org. DEMO AUTH
ONLY: identity comes from `x-org-id`/`x-user-id` headers or `?org=&user=`
query params (defaults shahrah-e-faisal/demo-user); production must derive
identity from a verified token. Tools: `add_to_draft`, `view_draft`,
`clear_draft`, `submit_draft` against a small car/parts catalog (PKR).
Writes are rate-limited inside the DO to 20/user/minute (rolling timestamps
in DO storage, 429-style tool error beyond that). Every draft write (re)sets
a 24h alarm; `alarm()` deletes the expired draft.

Verified live Dec 14, 2026: health 200; add_to_draft 2× PRT-BRK-001 →
draft total PKR 29,000; view_draft in a separate request returned the same
draft (DO state persisted); submit_draft → order GL-ORD-MXNFTOT9, PKR 29,000.

Reflection: The DO is the right home for per-user mutable state because
identity, rate limit and expiry all live with the data. Alarms make TTL
cleanup serverless without a cron. Header identity is convenient for a demo
and unacceptable in production — documented as such.
