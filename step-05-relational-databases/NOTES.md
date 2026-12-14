# Step 05 — Relational databases
Live MCP URL: https://garagelink-step-05.garagelink.workers.dev/mcp
Health: https://garagelink-step-05.garagelink.workers.dev/health

Neon Postgres branch `step-05` (`br-icy-math-arbsta9r`, project
still-fog-71838584). Migrations in `db/migrations/`, applied with
`scripts/apply-migrations.mjs` (pg driver, `NEON_URL` from env only):
001 creates flat staging `flat_car_sales` (24 original sample sale lines,
PKR prices, 2 branches); 002 normalizes to 3NF — `orgs`, `customers`,
`categories`, `products` (cars/parts/accessories), `orders`, `order_items`
— with composite `(org_id, id)` primary keys and composite foreign keys,
populated from the flat table with INSERT…SELECT. Counts: orgs 2,
customers 13, categories 7, products 20, orders 24, order_items 24.
Worker connects with pg + `NEON_URL` secret (pooled endpoint).

Read-only tools: `describe_schema` (tables/columns/live counts),
`answer_business_question` (fixed set of 10 documented questions:
total_revenue, revenue_by_branch, top_products_by_revenue,
top_customers_by_spend, orders_by_month, revenue_by_category,
average_order_value, best_selling_by_units, customers_by_city,
sales_rep_leaderboard — each returns its SQL + rows), `compare_designs`
(flat vs 3NF counts/redundancy/trade-offs; revenue check flat =
3NF = PKR 69,982,800). Verified: vitest 3/3 against the real branch;
live revenue_by_branch (Clifton PKR 67,531,500 / North PKR 2,451,300) and
compare_designs 200. Worker version bd9c59b9-fbb8-4a2f-87ff-97772bf598a8.

Reflection: Normalization is mostly about removing repeated facts so each
customer/product exists once, with keys that make wrong references
impossible — composite (org_id,id) keys also pre-build tenant isolation.
Snapshotting unit price on order_items keeps history correct when list
prices change. The cost is joins, which the fixed question set hides.
