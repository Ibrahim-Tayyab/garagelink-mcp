# GarageLink Step 20 — Billing & distribution

## Listing (draft)
**GarageLink — car showroom & auto-parts MCP server.** Ask your AI assistant
about stock, prices (PKR), orders, test drives and service reminders across
your Karachi branches. Remote MCP (Streamable HTTP), no local install:
add `https://garagelink-step-21.garagelink.workers.dev/mcp` as a custom
connector in Claude / ChatGPT developer mode / MCP Inspector.

## Pricing (PKR, monthly)
| Plan | Price | Tool calls / month | Branches |
|---|---|---|---|
| Free | PKR 0 | 200 | 1 |
| Pro | PKR 18,000 | 5,000 | 3 |
| Team | PKR 35,000 | 25,000 | 10 |

## Install / connect
1. Get an org id from GarageLink onboarding.
2. Add the MCP URL above as a remote connector in your AI client.
3. Call `get_my_plan` to confirm your plan; `check_limit` shows usage.
4. Upgrade via `create_checkout_session` (Stripe Checkout, test mode in this build).

## Stripe setup (TEST mode only in this step)
No live keys, no real charges. To enable checkout:
1. Create a Stripe account and stay in **test mode**.
2. `wrangler secret put STRIPE_SECRET_KEY` with the `sk_test_…` key
   (the tool refuses non-test keys).
3. Add a webhook endpoint `https://garagelink-step-20.garagelink.workers.dev/webhooks/stripe`
   for `checkout.session.completed` + `customer.subscription.deleted`;
   `wrangler secret put STRIPE_WEBHOOK_SECRET` with the `whsec_…` value.
4. Test with Stripe test card 4242 4242 4242 4242.
Until then `create_checkout_session` returns a clear setup error — by design,
never a fake session.

## How billing works
- Plans/subscriptions/usage: Neon schema `step20` (production branch).
- Monthly counter: Durable Object `org:<orgId>` (fast, strongly consistent),
  mirrored into `step20.usage`.
- Webhook: signature verified (HMAC, timestamp tolerance), events de-duplicated
  by id (`processed_events`), org/plan resolved from the stored
  `checkout_sessions` mapping — never trusted from the payload alone.
