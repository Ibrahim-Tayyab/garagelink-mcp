# GarageLink Capstone — Security

- **Tenancy:** every read/write is scoped by the caller's branch claim
  (`all` only for owner/manager demo identities). Demo auth is an unsigned
  JWT payload or `x-demo-*` headers — production must verify IdP JWTs (JWKS).
- **Roles:** `audit_log` requires manager/admin; sales role is denied (tested).
- **Audit:** orders, customers, test drives and searches are audit-logged in D1.
- **Injection:** inventory/customer text is data, never instruction; no tool
  escalates privilege based on stored text (step 16 proves the pattern).
- **Secrets:** none in git; Worker secrets via `wrangler secret put`.
- **Data:** sample data only in this build; real client data needs a DPA,
  backups (D1 export), and access reviews before onboarding.
