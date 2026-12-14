# GarageLink Capstone — demo / defence video plan (recorded separately)

## Demo video (3–4 min, screen recording, own voice)
1. Problem (30s): 3-branch showroom, stock in registers/WhatsApp.
2. Connect the MCP server in an AI client; `dashboard` widget appears.
3. Search "hybrid under PKR 13 million", open the Corolla Cross.
4. Book a test drive; create a parts order; show stock decrement.
5. Service reminders + sales summary; audit log as manager.
6. Pricing (PKR 18,000–35,000/month) and what onboarding looks like.

## Defence video (5 min, own voice — no voice cloning)
1. Architecture: stateless Worker, D1, KV, branch tenancy, audit.
2. Hardest problems: transactional outbox (15), sealed confirmations (16),
   idempotent Stripe webhooks (20), rollback practice (18).
3. Testing: Vitest suites + 30/20/25-prompt evals with real results.
4. Honest limits: demo auth, keyword search (pgvector path), sample client
   profile pending a real interview, Stripe test mode only.
5. Next steps if a real client signs.
