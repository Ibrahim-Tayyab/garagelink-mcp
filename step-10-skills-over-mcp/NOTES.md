# Step 10 — Skills over MCP

Live: https://garagelink-step-10.garagelink.workers.dev/mcp (health: /health)

Exactly what was used: no standalone skills-extension package — skills are
implemented with core MCP primitives. The shared `monthly-sales-review`
skill is an MCP prompt plus a `skill://garagelink/monthly-sales-review`
resource. Each branch's `company-playbook` skill is a
`skill://garagelink/company-playbook/<branch>` resource backed by KV
namespace `garagelink-step-10-playbooks` (id 3fb6bc6176c14c1480efd8c035cc1aaf,
binding PLAYBOOKS), marked `_meta.cacheScope: "private"` on the resource and
its content. Playbook text is always rendered as quoted data between
`<<<BEGIN QUOTED DATA>>>` markers with an explicit instruction-hierarchy
frame, so branch-supplied text cannot act as system instructions.
Tools: `list_skills`, `get_skill`, `run_monthly_review` (computes from
sample branch sales data), `update_company_playbook` (admin, x-admin-token
header vs ADMIN_TOKEN secret).

Verified live Dec 14, 2026: health 200, initialize 200 (prompts+resources+
tools capabilities, 4/4 via curl), prompts/list shows monthly-sales-review,
run_monthly_review shahrah-e-faisal 2026-11 → 13 cars, PKR 91,400,000,
+16.9% MoM; get_skill company-playbook returns quoted-data framing.
(Note: the operator mcp_check helper intermittently saw 500s on
initialize/tools-list while curl and tools/call succeeded — not reproduced
via direct curl.)

Reflection: Prompts + resources already give skills a discoverable,
versionable home without new protocol surface. Quoting tenant text as data
is the load-bearing safety property. KV makes playbooks editable without a
redeploy, which is the point of serving skills over MCP.
