# Step 06 — Neon in production
Live MCP URL: https://garagelink-step-06.garagelink.workers.dev/mcp
Health: https://garagelink-step-06.garagelink.workers.dev/health

Neon branch `step-06` (`br-silent-moon-ar9hg2fd`): step-05 migrations
(flat → 3NF) plus `003_production_rls.sql` (indexes, connector role, RLS).
Cloudflare Hyperdrive config `garagelink-step-06`
(`84d8bea4c8cc459684b63a39c9e7a749`, binding `HYPERDRIVE`) created with
`--caching-disabled` — tenant-scoped RLS queries must never be served from
a shared cache. `NEON_URL` secret (pooled) is also set as a local/test
fallback; the Worker prefers Hyperdrive.

Tenant isolation: RLS ENABLED + FORCED on orgs/customers/categories/
products/orders/order_items, policy
`org_id = current_setting('app.org_id', true)` (USING + WITH CHECK).
`forTenant(ctx, fn)` opens a transaction, sets `app.org_id`
(transaction-local), and `SET LOCAL ROLE garagelink_connector`
(NOBYPASSRLS, SELECT/INSERT/UPDATE only, no DELETE). Tools:
`list_orders` (cursor pagination on (order_date,id)), `get_sales_summary`,
`create_order` (single transaction: FOR UPDATE stock check + decrement,
price snapshot, full rollback on failure).

Connector-role honesty: `garagelink_connector` is a NOLOGIN role the app
drops into per transaction; the Hyperdrive connection itself still uses
the Neon owner credentials. FORCE RLS means even the owner sees zero rows
without `app.org_id` set, but a compromised Worker could set any org —
a dedicated LOGIN role with its own password in Hyperdrive would be the
stronger production step. Verified: data-matrix vitest 3/3 against the
real branch (cross-org WHERE returns 0 rows both ways, cross-org INSERT
rejected by RLS, pagination walks all orders, stock decrement + rollback);
each test run creates one small real order in org-north. Live via
Hyperdrive: summary Clifton 12 orders / PKR 67,531,500, list_orders
org-north with cursor. Worker version 951e2bff-6145-45be-a4c2-c1c7153be9c7.

Reflection: RLS moves tenant isolation from "every query must remember
WHERE org_id" to a database guarantee — the data-matrix test proves it
even against deliberately cross-org SQL. Hyperdrive pooling matters
because Workers open many short-lived connections. Disabling its cache
is the right default when results depend on session tenant context.
