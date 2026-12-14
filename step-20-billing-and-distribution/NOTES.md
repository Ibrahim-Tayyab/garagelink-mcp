# Step 20 — Billing & distribution

Live MCP URL: https://garagelink-step-20.garagelink.workers.dev/mcp
Health: https://garagelink-step-20.garagelink.workers.dev/health
Deployed version: b9fa4610-4336-4c37-82af-aa19bf03721f

Plans free/pro/team (PKR 0 / 18,000 / 35,000 per month) in Neon schema step20
on the production branch (plans, subscriptions, usage, checkout_sessions,
processed_events). get_my_plan (+ ui://garage/plan widget), list_plans,
check_limit / record_usage with per-org Durable Object counter org:<orgId>
mirrored to Neon. Stripe TEST mode only: no key configured, so
create_checkout_session returns a clear setup error live (verified) and
refuses non-test keys. Webhook /webhooks/stripe: constructEvent-style HMAC
signature verification + timestamp tolerance, idempotent by event id,
org/plan resolved from the stored checkout-session mapping.
Live proof: get_my_plan demo-org=Free; record_usage 3 -> check_limit 3/200;
signed webhook (self-signed with the Worker's webhook secret) for a stored
test session -> "upgraded:demo-org:pro", plan then Pro 3/5000; duplicate
event -> "duplicate_ignored"; bad signature -> 400. Vitest 4/4.
DISTRIBUTION.md: listing, PKR pricing, install, Stripe test-mode setup.

Reflection: Billing correctness is idempotency plus never trusting the payload: the
session mapping decides who gets upgraded, and replayed webhooks change nothing.
