# Step 21 — Capstone: GarageLink MCP app

Live MCP URL: https://garagelink-step-21.garagelink.workers.dev/mcp
Health: https://garagelink-step-21.garagelink.workers.dev/health
Deployed version: 59074c4a-5a27-4205-bd6c-2355f0df82c8

Full product: car inventory (18 cars) + auto-parts stock (18 SKUs), customers,
orders, multi-branch tenancy (demo JWT/header branch+role claims), keyword+
filter search_inventory (pgvector path in CLIENT.md), dashboard widget
(ui://garage/dashboard), audit log. Justified extras: book_test_drive (lead
conversion) and service_reminders (repeat workshop revenue). D1
garagelink-step-21 seeded from seed.sql (36 inventory rows, PKR prices) + KV.
Tools: dashboard, list_cars, search_inventory, get_car, list_parts,
add_customer, create_order, list_orders, book_test_drive, service_reminders,
sales_summary, audit_log.
Acceptance evidence (live, Dec 14): dashboard 14 cars available / PKR
14,424,500 revenue -> after live checks 9 customers, 6 orders, 1 test drive;
search "hybrid" -> Corolla Cross Hybrid; add_customer cus_402decbc;
book_test_drive td_1f40a28b; part order ord_1bb4d4f3 PKR 2,900; sold-car
order -> "car car-005 is sold"; audit_log denied for sales, allowed manager.
Evals: 25 prompts, live 25/25 (evals/RESULTS.txt). CLIENT.md (sample client
profile pending real interview + script, proposal PKR 18,000-35,000/month,
5 acceptance tests), SECURITY.md, VIDEO-PLAN.md.

Sell the work: GarageLink turns a showroom's registers and WhatsApp threads
into an assistant the whole team can ask — stock, prices, test drives and
service due dates across every branch, in plain language, with an audit
trail. At PKR 18,000-35,000 a month it pays for itself with one recovered
sale; the demo above is live, seeded, and measured, not a slide.

Reflection: The capstone is mostly composition: outbox thinking, sealed confirmations,
tenancy, widgets, billing limits and evals from earlier steps, assembled into
one product a real showroom could trial tomorrow.
