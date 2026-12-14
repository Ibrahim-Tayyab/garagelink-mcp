# GarageLink multi-tenancy design (step 07)

## Tenant model
A tenant is a company/branch (`orgId`, e.g. `org-clifton`). Users belong to
companies through memberships with a role (`member` | `admin`). Each company
has a tier (`free` | `pro` | `enterprise`).

## Tenant context
`{ orgId, userId, role, tier }`, resolved per request by `resolveTenant()`:
1. Verify the Bearer JWT (HS256, identity claims only: sub/email/name).
2. Re-read the user's memberships from the tenant store — roles are NEVER
   trusted from the JWT, so removing a member or changing a role takes
   effect on the very next request with the same token (proven in tests).
3. If the tool call names an `orgId`, the user must be a member of it,
   otherwise the call is denied. Tier comes from the company record.

## Store choice: KV-only (no second D1)
Step 04 already used one D1 database; the free tier allows 10, but tenant
metadata is small, read-heavy, key-shaped data, so KV is the better fit and
keeps D1 budget for later steps. Keys:
- `org:<orgId>:meta` — name, tier
- `org:<orgId>:settings` — settings record / cache (write-through on update)
- `user:<userId>`, `email:<email>` → userId (PBKDF2 password hash, no plaintext)
- `member:<orgId>:<userId>` and `member-by-user:<userId>:<orgId>` (both directions)
- `invite:<orgId>:<email>` — pending invites, applied at registration
Trade-off: KV is eventually consistent, so a just-invited/removed member can
briefly see stale membership at the edge; acceptable for this step, and the
re-check-per-request design keeps the window small. A relational store
(step 04 style) would give strong consistency and joins for reporting.

## Database routing: shared vs dedicated
`routeDatabase(ctx)` is a pure function (unit-tested):
- `enterprise` → dedicated Neon branch/database per tenant
  (`neon-branch-<orgId>`): strongest isolation, no noisy neighbours,
  per-tenant backup/restore; cost is more databases to operate.
- `free` / `pro` → shared Neon database with Postgres RLS keyed on
  `app.org_id` (step 06 `forTenant`): cheap, one schema to migrate,
  isolation enforced by the database, not by query discipline.
The router returns the decision; wiring dedicated branches into the data
tools is the natural next step when an enterprise tenant signs up.

## Authorization rules
- Any member: list own companies, read own company settings.
- Admin only: update settings, invite members, remove members.
- Nobody: read/write another tenant's settings or members (denied in
  `resolveTenant` before the tool body runs).
- Guards: cannot remove yourself; cannot remove the last admin.
- Data layer (step 06) adds defence in depth: even if a tool forgot a
  check, RLS + composite (org_id,id) keys block cross-tenant rows.

## Tests
`test/tenancy/tenancy.test.ts` proves: router decisions per tier,
cross-tenant read/write/invite/remove denial both directions, member
admin-action denial, invite→register→join flow, settings KV caching, and
immediate denial after removal with the same JWT.
