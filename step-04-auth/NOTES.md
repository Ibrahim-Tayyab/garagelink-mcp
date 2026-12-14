# Step 04 — Auth
Live MCP URL: https://garagelink-step-04.garagelink.workers.dev/mcp
Health: https://garagelink-step-04.garagelink.workers.dev/health

D1 database `garagelink-step-04-auth` (binding `DB`) with `orgs`
(showroom branches), `users`, `memberships` (role member/admin) — see
`db/schema.sql` + `db/seed.sql`, applied with `wrangler d1 execute --remote`.
Endpoints: `POST /auth/register` {email,password,name,orgId?} and
`POST /auth/login` {email,password} returning an HS256 JWT (WebCrypto HMAC,
secret `AUTH_SECRET` set via `wrangler secret put`, 24h expiry, claims:
sub/email/name/orgs+roles). Passwords are PBKDF2-HMAC-SHA256, 100,000
iterations, per-user random salt — never plaintext. Login errors are
identical for unknown email vs wrong password. `/mcp` requires
`Authorization: Bearer <JWT>` (401 + WWW-Authenticate otherwise). Tools:
`whoami`, `list_company_members` (admin sees all branches, member only
their own; cross-branch request denied).

DEMO-ONLY credentials (fictional seed users, change/remove before real use):
- admin@garagelink.example / AdminDemo!2026 (admin, org-clifton)
- member@garagelink.example / MemberDemo!2026 (member, org-north)
- sara@garagelink.example / SaraDemo!2026 (member, org-clifton)
Branches: org-clifton = GarageLink Clifton Showroom,
org-north = GarageLink North Nazimabad Parts.

Verified: vitest 1/1 (register/login/401/role scoping); live health 200,
whoami without token 401, admin login + whoami + members count 3, member
members count 1 (own branch), wrong password 401. Worker version
21b29b47-2474-431b-a640-3eb5526d3cf0 (secret uploaded after deploy).

Reflection: Auth belongs in front of the MCP transport, not inside each
tool — verify the JWT once, then build the server with trusted claims.
Role scoping must be enforced server-side from those claims, never from
client-supplied org ids alone. PBKDF2 via WebCrypto avoids native deps.
