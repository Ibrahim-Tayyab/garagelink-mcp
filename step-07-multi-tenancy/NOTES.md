# Step 07 — Multi-tenancy
Live MCP URL: https://garagelink-step-07.garagelink.workers.dev/mcp
Health: https://garagelink-step-07.garagelink.workers.dev/health

Full design in `TENANCY.md`. KV-only tenant store (namespace
`garagelink-step-07-tenants`, binding `TENANTS`; chosen over a second D1 —
see TENANCY.md). JWT (HS256, `AUTH_SECRET` secret) carries identity only;
tenant context `{orgId,userId,role,tier}` is re-resolved from KV on every
request, so role changes/removals apply immediately. Tools:
`list_my_companies` (with shared/dedicated DB routing per tier),
`get_company_settings` / `update_company_settings` (admin only, KV key
`org:<orgId>:settings`), `invite_member` / `remove_member` (admin only,
self/last-admin guards). Router: enterprise → dedicated Neon branch,
free/pro → shared DB with RLS (step 06).

DEMO-ONLY credentials (fictional, seeded live):
- admin@garagelink.example / AdminDemo!2026 (admin, org-clifton, pro)
- north-admin@garagelink.example / AdminDemo!2026 (admin, org-north, enterprise)
- member@garagelink.example / MemberDemo!2026 (member, org-clifton)

Verified: `test/tenancy/` vitest 2/2 (router, cross-tenant denial both
ways, admin gating, invite→join, immediate denial after removal with same
JWT); live list_my_companies, invite, member own-settings 200 and
cross-tenant `org-north` access denied. Honest note: during live seeding,
retried registrations against eventually-consistent KV briefly created
duplicate user records for the member email; repaired by re-inviting
(membership attached to the email's current user) and re-verified.
Worker version 238dec84-a229-4968-8cbc-5a1af22d2156.

Reflection: The JWT should prove who you are, not what you may do —
re-checking membership per request makes revocation instant. Tier-based
DB routing lets small tenants share cheaply while enterprise tenants get
physical isolation. KV's eventual consistency is the main trade-off.
